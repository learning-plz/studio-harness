#!/usr/bin/env node
/**
 * WCAG 对比度计算器，无第三方依赖。
 *
 * 用法：
 *   node 03-工具/01-对比度检查.mjs "#1F1F1C" "#F2EBDD"
 *   node 03-工具/01-对比度检查.mjs "#1F1F1C" "#F2EBDD" --large
 *   node 03-工具/01-对比度检查.mjs --file tokens/contrast.json
 *   node 03-工具/01-对比度检查.mjs --file tokens/contrast.json --json
 *
 * JSON 格式：数组，或 { "pairs": [...] }。
 * 每一项：{ "name": "...", "fg": "#...", "bg": "#...", "large": false }
 * large=true 使用大号文字阈值（AA 3:1 / AAA 4.5:1）。
 *
 * 输出仅为计算证据，不代替在真实渲染中检查渐变、图片、透明叠层和字体实际大小。
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const NAMED = {
  black: '#000000',
  white: '#ffffff',
};

export function parseColor(input) {
  if (typeof input !== 'string') throw new Error('颜色必须是字符串');
  let value = input.trim().toLowerCase();
  if (!value) throw new Error('颜色为空');
  value = NAMED[value] ?? value;

  if (value.startsWith('#')) {
    let hex = value.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) throw new Error(`颜色格式无效：${input}`);
    if (hex.length === 3 || hex.length === 4) {
      hex = [...hex].map((c) => c + c).join('');
    }
    if (hex.length === 6) hex += 'ff';
    if (hex.length !== 8) throw new Error(`颜色格式无效：${input}`);
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: parseInt(hex.slice(6, 8), 16) / 255,
    };
  }

  const match = value.match(/^rgba?\(([^)]+)\)$/);
  if (match) {
    const parts = match[1].trim().split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3 || parts.length > 4) throw new Error(`颜色格式无效：${input}`);
    const parseChannel = (part) => {
      if (part.endsWith('%')) return Math.round((parseFloat(part) / 100) * 255);
      return Math.round(parseFloat(part));
    };
    const [r, g, b] = parts.slice(0, 3).map(parseChannel);
    let a = 1;
    if (parts[3] !== undefined) {
      a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    }
    if ([r, g, b].some((v) => !Number.isFinite(v)) || !Number.isFinite(a)) {
      throw new Error(`颜色格式无效：${input}`);
    }
    return {
      r: Math.min(255, Math.max(0, r)),
      g: Math.min(255, Math.max(0, g)),
      b: Math.min(255, Math.max(0, b)),
      a: Math.min(1, Math.max(0, a)),
    };
  }

  throw new Error(`颜色格式无效：${input}（支持 #rgb/#rrggbb/#rgba、rgb()/rgba()）`);
}

function composite(fg, bg) {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function linearize(channel) {
  const c = channel / 255;
  // WCAG 2.x 的公式用 0.03928（sRGB 规范为 0.04045，两者只影响极暗通道且差异 < 0.001）
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(color) {
  const { r, g, b } = color;
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** 返回 WCAG 对比度；半透明前景会先合成到背景，半透明背景按白色底估算。 */
export function contrastRatio(fgInput, bgInput) {
  const fg = typeof fgInput === 'string' ? parseColor(fgInput) : fgInput;
  const bg = typeof bgInput === 'string' ? parseColor(bgInput) : bgInput;
  const opaqueBg = bg.a < 1 ? composite(bg, { r: 255, g: 255, b: 255, a: 1 }) : bg;
  const opaqueFg = fg.a < 1 ? composite(fg, opaqueBg) : fg;
  const l1 = relativeLuminance(opaqueFg);
  const l2 = relativeLuminance(opaqueBg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function evaluatePair(fgInput, bgInput, { large = false } = {}) {
  const ratio = contrastRatio(fgInput, bgInput);
  const aaThreshold = large ? 3 : 4.5;
  const aaaThreshold = large ? 4.5 : 7;
  return {
    ratio,
    large,
    aa: ratio >= aaThreshold,
    aaa: ratio >= aaaThreshold,
    aaThreshold,
    aaaThreshold,
  };
}

function usage() {
  return `用法：
  node 03-工具/01-对比度检查.mjs <fg> <bg> [--large] [--json]
  node 03-工具/01-对比度检查.mjs --file <pairs.json> [--json]

示例：
  node 03-工具/01-对比度检查.mjs "#1F1F1C" "#F2EBDD"
  node 03-工具/01-对比度检查.mjs --file tokens/contrast.json

阈值（WCAG）：
  普通文字 AA 4.5:1 / AAA 7:1；大号文字 AA 3:1 / AAA 4.5:1。
`;
}

function readPairsFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw);
  const pairs = Array.isArray(parsed) ? parsed : parsed.pairs;
  if (!Array.isArray(pairs)) throw new Error('JSON 需要是数组或包含 pairs 数组');
  return pairs.map((pair, index) => {
    if (!pair || typeof pair.fg !== 'string' || typeof pair.bg !== 'string') {
      throw new Error(`pairs[${index}] 缺少 fg 或 bg`);
    }
    return {
      name: typeof pair.name === 'string' && pair.name ? pair.name : `pair ${index + 1}`,
      fg: pair.fg,
      bg: pair.bg,
      large: Boolean(pair.large),
    };
  });
}

function printTable(results) {
  const nameWidth = Math.max(4, ...results.map((r) => [...r.name].length));
  console.log(`${'结果'.padEnd(6)} ${'AA'.padEnd(4)} ${'AAA'.padEnd(4)} ${'对比度'.padEnd(8)} ${'名称'.padEnd(nameWidth)}  fg / bg`);
  for (const result of results) {
    const status = result.aa ? 'OK' : 'FAIL';
    const aa = result.aa ? 'PASS' : 'FAIL';
    const aaa = result.aaa ? 'PASS' : 'FAIL';
    console.log(
      `${status.padEnd(6)} ${aa.padEnd(4)} ${aaa.padEnd(4)} ${result.ratio.toFixed(2).padEnd(8)} ${result.name.padEnd(nameWidth)}  ${result.fg} / ${result.bg}${result.large ? '  [large]' : ''}`,
    );
  }
}

function main(argv) {
  const args = [...argv];
  let json = false;
  let large = false;
  let file = null;
  const positional = [];

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') json = true;
    else if (arg === '--large') large = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(usage());
      return 0;
    } else if (arg === '--file') {
      file = args[i + 1];
      i += 1;
      if (!file) throw new Error('--file 需要一个 JSON 路径');
    } else if (arg.startsWith('--')) {
      throw new Error(`未知选项：${arg}`);
    } else {
      positional.push(arg);
    }
  }

  let results;
  if (file) {
    if (positional.length) throw new Error('--file 和位置参数只能二选一');
    const pairs = readPairsFile(file);
    results = pairs.map((pair) => {
      const result = evaluatePair(pair.fg, pair.bg, { large: pair.large });
      return { ...pair, ...result };
    });
  } else {
    if (positional.length !== 2) throw new Error(usage());
    const [fg, bg] = positional;
    const result = evaluatePair(fg, bg, { large });
    results = [{ name: 'pair', fg, bg, ...result }];
  }

  if (json) {
    console.log(JSON.stringify({ results, allPassAA: results.every((r) => r.aa) }, null, 2));
  } else {
    printTable(results);
    const failedText = results.filter((r) => !r.aa);
    if (failedText.length) {
      console.log(`\n${failedText.length} 组未达到 AA。请调整颜色或在评审中记录为 P0/P1 问题。`);
    }
  }

  return results.every((r) => r.aa) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`contrast: ${error.message}`);
    process.exitCode = 2;
  }
}

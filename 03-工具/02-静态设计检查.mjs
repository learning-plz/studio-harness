#!/usr/bin/env node
/**
 * 轻量设计静态检查：只做可读、可解释的启发式检查，不替代真实渲染与人工评审。
 *
 * 用法：
 *   node 03-工具/02-静态设计检查.mjs build/
 *   node 03-工具/02-静态设计检查.mjs src/index.html src/styles.css --json
 *   node 03-工具/02-静态设计检查.mjs build/ --strict
 *
 * 退出码：0 完成（默认）；1 在 --strict 下发现 P1；2 用法/读取错误。
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SCAN_EXTS = new Set(['.html', '.htm', '.css', '.jsx', '.tsx', '.vue', '.svelte']);
const DEFAULT_EXCLUDES = new Set(['node_modules', '.git', '.next', 'dist', 'coverage', '.cache']);
const SEVERITY_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 };
const MAX_FINDINGS_PER_RULE = 5;
const MAX_FILE_BYTES = 1024 * 1024;

function makeLineIndex(content) {
  const starts = [0];
  for (let i = 0; i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return (index) => {
    let low = 0;
    let high = starts.length - 1;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      if (starts[mid] <= index) low = mid + 1;
      else high = mid - 1;
    }
    return high + 1;
  };
}

function createAdder(file, lineAt) {
  const findings = [];
  const counts = new Map();
  return {
    findings,
    add(rule, severity, index, message) {
      const count = counts.get(rule) ?? 0;
      if (count >= MAX_FINDINGS_PER_RULE) return;
      counts.set(rule, count + 1);
      findings.push({ rule, severity, file, line: lineAt(index), message });
    },
  };
}

function extractPrimaryFont(value) {
  const first = value
    .split(',')[0]
    .replace(/!important/gi, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (!first || /^var\(/i.test(first)) return null;
  return first;
}

function stripComments(content) {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

export function lintContent(file, content, explicitExt, options = {}) {
  const ext = (explicitExt || path.extname(file)).toLowerCase();
  const isHtml = ext === '.html' || ext === '.htm';
  const isMarkup = isHtml || ['.jsx', '.tsx', '.vue', '.svelte'].includes(ext);
  const lineAt = makeLineIndex(content);
  const { findings, add } = createAdder(file, lineAt);

  // 去掉注释、脚本、样式和 template，只留下尽量干净的标记内容（保留换行以定位）。
  const cleaned = content
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, (m) => m.replace(/[^\n]/g, ' '));
  const stripped = stripComments(content);

  // 占位文本
  const placeholderRe = /lorem ipsum|待填写|待补充|此处填写|your text here/gi;
  for (const match of stripped.matchAll(placeholderRe)) {
    add(
      'placeholder-text',
      'P1',
      match.index,
      `发现占位文本「${match[0]}」。最终交付前替换；如果是示例内容，明确标注不要让它进入成品。`,
    );
  }
  for (const match of content.matchAll(/\b(?:todo|fixme)\b/gi)) {
    add('placeholder-text', 'P2', match.index, `发现待办标记「${match[0]}」。确认交付前已处理，或它只存在于代码注释里。`);
  }

  // 外部资源：网络字体/图片/CSS（与「无外部依赖」这类约束对齐）
  const externalMatches = [];
  if (isMarkup) {
    for (const match of cleaned.matchAll(/<(?:link|img|script|source)\b[^>]*>/gi)) {
      if (/\b(?:href|src)\s*=\s*["'](?:https?:)?\/\/[^"']+["']/i.test(match[0])) {
        externalMatches.push(match);
      }
    }
  }
  if (ext === '.css' || isMarkup) {
    for (const match of stripped.matchAll(/url\(\s*["']?(?:https?:)?\/\/[^)"']+["']?\s*\)/gi)) {
      externalMatches.push(match);
    }
  }
  if (externalMatches.length) {
    add(
      'external-assets',
      'P2',
      externalMatches[0].index,
      `检测到 ${externalMatches.length} 处外部资源（网络字体/图片/CSS）。若 brief 要求离线/无外部依赖，替换为本地资源；有理由的例外写 waiver。`,
    );
  }

  // 术语/文案规范：禁用口语与不规范用词（需要 --terms 提供清单）
  const terms = options.terms ?? [];
  if (terms.length && isMarkup) {
    const visible = cleaned.replace(/<[^>]+>/g, (m) => m.replace(/[^\n]/g, ' '));
    for (const { term, suggestion } of terms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(escaped, 'gi');
      for (const match of visible.matchAll(re)) {
        add(
          'banned-term',
          'P2',
          match.index,
          suggestion
            ? `文案出现禁用词「${term}」（术语规范建议：${suggestion}）。`
            : `文案出现禁用词「${term}」。请按项目术语与文案规范替换。`,
        );
      }
    }
  }

  // 图片替代文本
  if (isMarkup) {
    for (const match of cleaned.matchAll(/<img\b[^>]*>/gi)) {
      if (!/\balt\s*=/i.test(match[0])) {
        add('img-missing-alt', 'P1', match.index, '图片缺少 alt 属性。内容图写描述；纯装饰图用 alt=""。');
      }
    }
  }

  // 标题层级（仅完整 HTML）
  if (isHtml) {
    const headings = [...cleaned.matchAll(/<h([1-6])\b[^>]*>/gi)].map((m) => ({
      level: Number(m[1]),
      index: m.index,
      tag: m[0],
    }));
    let previous = null;
    let h1Count = 0;
    for (const heading of headings) {
      if (heading.level === 1) h1Count += 1;
      if (previous !== null && heading.level > previous + 1) {
        add(
          'heading-skip',
          'P2',
          heading.index,
          `标题从 h${previous} 跳到 h${heading.level}。按语义层级使用标题，样式用 CSS 控制。`,
        );
      }
      if (heading.level === 1 && h1Count === 2) {
        add('multiple-h1', 'P3', heading.index, '页面出现多个 h1。确认哪个是页面主标题，其余降级。');
      }
      previous = heading.level;
    }

    const fullDoc = /<html\b/i.test(cleaned);
    if (fullDoc) {
      const htmlTag = cleaned.match(/<html\b[^>]*>/i);
      if (htmlTag && !/\blang\s*=/i.test(htmlTag[0])) {
        add('html-lang', 'P3', htmlTag.index, 'html 元素缺少 lang 属性。写上页面语言。');
      }
      const title = cleaned.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
      if (!title || !title[1].trim()) {
        add('html-title', 'P2', title?.index ?? 0, '页面缺少有效 title。为页面写一个描述当前内容的标题。');
      }
      const metaTags = [...cleaned.matchAll(/<meta\b[^>]*>/gi)];
      const viewport = metaTags.find((m) => /\bname\s*=\s*["']?viewport["']?/i.test(m[0]));
      if (!viewport) {
        add('viewport-missing', 'P2', htmlTag?.index ?? 0, '缺少 viewport meta，移动端可能按 980px 左右的宽度缩放。');
      } else {
        const contentMatch = viewport[0].match(/\bcontent\s*=\s*["']([^"']*)["']/i);
        const viewportContent = contentMatch?.[1] ?? '';
        if (/user-scalable\s*=\s*(no|0)/i.test(viewportContent) || /maximum-scale\s*=\s*1(\.0)?\b/i.test(viewportContent)) {
          add(
            'zoom-disabled',
            'P2',
            viewport.index,
            'viewport 禁止或限制缩放，影响低视力用户。不要使用 user-scalable=no / maximum-scale=1。',
          );
        }
      }
    }
  }

  // 渐变与全大写标签是反模板线索，不是判决
  const gradients = [...stripped.matchAll(/(?:linear|radial|conic)-gradient\(/gi)];
  if (gradients.length > 2) {
    add(
      'gradient-count',
      'P3',
      gradients[2].index,
      `检测到 ${gradients.length} 处渐变。如果只是装饰洗色/光晕，检查它是否服务内容；有理由的例外请写 waiver。`,
    );
  }
  const uppercase = [...stripped.matchAll(/text-transform\s*:\s*uppercase/gi)];
  if (uppercase.length > 2) {
    add(
      'uppercase-label',
      'P3',
      uppercase[2].index,
      `检测到 ${uppercase.length} 处全大写 text-transform。如果只是模板化的 eyebrow 标签，考虑移除或给出题材理由。`,
    );
  }

  // 小于 10px 的文字
  let smallest = null;
  for (const match of stripped.matchAll(/font-size\s*:\s*([0-9]*\.?[0-9]+)px/gi)) {
    const value = Number(match[1]);
    if (!Number.isFinite(value)) continue;
    if (value === 0) continue; // font-size:0 常用于图标容器/隐藏文本，不报 tiny-font
    if (!smallest || value < smallest.value) smallest = { value, index: match.index };
  }
  if (smallest && smallest.value < 10) {
    add(
      'tiny-font',
      'P2',
      smallest.index,
      `发现 ${smallest.value}px 的固定字号，可能难以阅读。确认它是否是装饰/不可替代场景；正文/标签避免过小。`,
    );
  }

  return findings;
}

function collectFiles(targets, { excludes, maxFiles, notes }) {
  const files = [];
  const seen = new Set();

  const walk = (target, fromDirectory) => {
    if (files.length >= maxFiles) return;
    let stat;
    try {
      stat = fromDirectory ? fs.lstatSync(target) : fs.statSync(target);
    } catch (error) {
      throw new Error(`无法读取路径 ${target}: ${error.message}`);
    }
    if (fromDirectory && stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
        if (files.length >= maxFiles) break;
        if (excludes.has(entry.name)) continue;
        walk(path.join(target, entry.name), true);
      }
      return;
    }
    if (!stat.isFile()) return;
    if (!SCAN_EXTS.has(path.extname(target).toLowerCase())) return;
    const resolved = path.resolve(target);
    if (seen.has(resolved)) return;
    seen.add(resolved);
    if (stat.size > MAX_FILE_BYTES) {
      notes.push(`跳过超过 1MB 的文件：${target}`);
      return;
    }
    files.push(resolved);
  };

  for (const target of targets) walk(target, false);
  if (files.length >= maxFiles) notes.push(`已达到 maxFiles=${maxFiles} 上限，可能还有未扫描文件。`);
  return files;
}

export function lintPaths(targets, { excludes = [], maxFiles = 400, terms = [] } = {}) {
  if (!targets.length) throw new Error('至少需要一个文件或目录路径');
  const notes = [];
  const excludeSet = new Set([...DEFAULT_EXCLUDES, ...excludes]);
  const files = collectFiles(targets, { excludes: excludeSet, maxFiles, notes });
  if (!files.length) throw new Error('没有找到可扫描的 .html/.css/.jsx/.tsx/.vue/.svelte 文件');

  const findings = [];
  const colors = new Map(); // color -> { file, line }
  const fonts = new Map(); // primary font -> { name, file, line, count }
  const colorSetsByFile = new Map();
  const fontSetsByFile = new Map();
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const lineAt = makeLineIndex(content);
    const stripped = stripComments(content);
    findings.push(...lintContent(file, content, path.extname(file), { terms }));

    const colorSet = new Set();
    for (const match of stripped.matchAll(/#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g)) {
      let hex = match[0].slice(1).toLowerCase();
      if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join('');
      const normalized = `#${hex}`;
      if (!colors.has(normalized)) {
        colors.set(normalized, { file, line: lineAt(match.index) });
      }
      colorSet.add(normalized);
    }
    colorSetsByFile.set(file, colorSet);

    const fontSet = new Set();
    for (const match of stripped.matchAll(/font-family\s*:\s*([^;}{]+)/gi)) {
      const name = extractPrimaryFont(match[1]);
      if (!name) continue;
      const key = name.toLowerCase();
      if (!fonts.has(key)) {
        fonts.set(key, { name, file, line: lineAt(match.index), count: 0 });
      }
      fonts.get(key).count += 1;
      fontSet.add(key);
    }
    fontSetsByFile.set(file, fontSet);
  }

  const anchorAtLargest = (setsByFile) => {
    let best = null;
    for (const [file, set] of setsByFile) {
      if (!best || set.size > best.size) best = { file, size: set.size };
    }
    return best ?? { file: files[0], size: 0 };
  };
  const firstLineInFile = (map, file) => {
    let min = Infinity;
    for (const value of map.values()) {
      if (value.file === file && value.line < min) min = value.line;
    }
    return Number.isFinite(min) ? min : 1;
  };

  if (colors.size > 12) {
    const anchor = anchorAtLargest(colorSetsByFile);
    findings.push({
      rule: 'color-count',
      severity: 'P2',
      file: anchor.file,
      line: firstLineInFile(colors, anchor.file),
      message: `扫描范围内共出现 ${colors.size} 个不同的十六进制颜色（颜色最多的文件是 ${anchor.file}，共 ${anchor.size} 个）。检查是否应纳入 DESIGN.md 的语义 tokens；多主题/品牌例外请记录理由。`,
    });
  }

  if (fonts.size > 3) {
    const anchor = anchorAtLargest(fontSetsByFile);
    const names = [...fonts.values()].map((f) => f.name).join('、');
    findings.push({
      rule: 'font-count',
      severity: 'P2',
      file: anchor.file,
      line: firstLineInFile(fonts, anchor.file),
      message: `检测到 ${fonts.size} 个主字体族：${names}。确认是否都有明确角色；通常标题/正文之外再加一个等宽字体就够了。`,
    });
  }

  const overused = new Set(['inter', 'arial', 'roboto', 'helvetica', 'helvetica neue']);
  for (const [key, font] of fonts) {
    if (overused.has(key)) {
      findings.push({
        rule: 'overused-font',
        severity: 'P3',
        file: font.file,
        line: font.line,
        message: `主字体使用了常见默认字体「${font.name}」。如果 brief/品牌没有明确要求，考虑为题材做更具体的选择；有理由请写 waiver。`,
      });
    }
  }

  findings.sort((a, b) => {
    return (
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.rule.localeCompare(b.rule)
    );
  });

  const summary = { P0: 0, P1: 0, P2: 0, P3: 0 };
  for (const finding of findings) summary[finding.severity] += 1;

  return { files, findings, summary, notes };
}

function usage() {
  return `Studio design-lint — 轻量静态设计检查

用法：
  node 03-工具/02-静态设计检查.mjs <file-or-dir> [...] [--json] [--strict]

  选项：
  --json         输出机器可读 JSON
  --strict       发现 P1 时退出码为 1
  --exclude      额外排除的目录名（可重复）
  --max-files    最多扫描文件数（默认 400）
  --terms <json> 禁用口语/不规范用词清单（见 02-文档模板/13-禁用口语清单.json）
  --help

  检查项：
  placeholder-text / img-missing-alt / heading-skip / multiple-h1 /
  html-lang / html-title / viewport-missing / zoom-disabled /
  external-assets / banned-term / gradient-count / uppercase-label / tiny-font /
  color-count / font-count / overused-font

注意：这是启发式静态检查，不是判决。必须结合真实截图、人工评审和具体 brief 判断；
合理例外请写进评审的 waiver，而不是静默忽略。
`;
}

function parseArgs(argv) {
  let json = false;
  let strict = false;
  let maxFiles = 400;
  let termsFile = null;
  const excludes = [];
  const targets = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') json = true;
    else if (arg === '--strict') strict = true;
    else if (arg === '--terms') {
      const value = argv[i + 1];
      if (!value) throw new Error('--terms 需要一个 JSON 文件路径');
      termsFile = value;
      i += 1;
    }
    else if (arg === '--help' || arg === '-h') return { help: true };
    else if (arg === '--exclude') {
      const value = argv[i + 1];
      if (!value) throw new Error('--exclude 需要一个值');
      excludes.push(value);
      i += 1;
    } else if (arg === '--max-files') {
      const value = Number(argv[i + 1]);
      if (!Number.isInteger(value) || value <= 0) throw new Error('--max-files 需要正整数');
      maxFiles = value;
      i += 1;
    } else if (arg.startsWith('--')) throw new Error(`未知选项：${arg}`);
    else targets.push(arg);
  }
  return { json, strict, maxFiles, excludes, targets, termsFile };
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(usage());
    return 0;
  }
  if (!args.targets.length) throw new Error(usage());
  let terms = [];
  if (args.termsFile) {
    const raw = JSON.parse(fs.readFileSync(args.termsFile, 'utf8'));
    const banned = raw.banned ?? [];
    const suggestions = raw.suggestions ?? {};
    terms = banned.map((term) => ({
      term: String(term),
      suggestion: suggestions[term] ? String(suggestions[term]) : null,
    }));
  }
  const result = lintPaths(args.targets, { excludes: args.excludes, maxFiles: args.maxFiles, terms });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Studio design-lint · 扫描 ${result.files.length} 个文件`);
    for (const finding of result.findings) {
      console.log(`${finding.severity}  ${finding.rule}  ${finding.file}:${finding.line}\n    ${finding.message}`);
    }
    console.log(
      `\n汇总：P1 ${result.summary.P1} · P2 ${result.summary.P2} · P3 ${result.summary.P3}（共 ${result.findings.length} 条启发式发现）`,
    );
    if (result.notes.length) console.log(`\n备注：\n- ${result.notes.join('\n- ')}`);
    console.log('\n这些是启发式线索，不是最终结论。请用真实截图/渲染和 design-critique 复核；有理由的例外写进 waiver。');
  }
  return args.strict && result.summary.P1 > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`design-lint: ${error.message}`);
    process.exitCode = 2;
  }
}

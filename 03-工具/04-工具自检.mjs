#!/usr/bin/env node
/**
 * 工具自检：验证对比度公式与静态检查器的基本行为。
 * 运行：node 03-工具/04-工具自检.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contrastRatio, evaluatePair } from './01-对比度检查.mjs';
import { lintContent, lintPaths } from './02-静态设计检查.mjs';

let assertions = 0;
const check = (condition, message) => {
  assertions += 1;
  assert.ok(condition, message);
};

// WCAG 对比度
check(Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 0.01, '黑白对比度应为 21');
check(contrastRatio('#777777', '#ffffff') < 4.5, '#777 白底应低于 4.5');
check(evaluatePair('#777777', '#ffffff').aa === false, '#777 白底 AA 应为失败');
check(evaluatePair('#777777', '#ffffff', { large: true }).aa === true, '#777 白底大号文字 AA 应为通过');
check(evaluatePair('#1b1b18', '#f6f3ec').aa === true, '正文色对纸面应通过 AA');
check(evaluatePair('#f6f3ec', '#f6f3ec').aa === false, '同色对比应失败');

// 静态检查：一个故意有问题的完整 HTML
const badHtml = `<!doctype html>
<html>
<head><title></title></head>
<body>
  <img src="hero.png">
  <h1>标题</h1>
  <h3>跳级</h3>
  <p>lorem ipsum dolor sit amet</p>
  <p style="font-size: 9px">tiny</p>
</body>
</html>`;
const badFindings = lintContent('bad.html', badHtml, '.html');
const badRules = new Set(badFindings.map((f) => f.rule));
for (const rule of [
  'placeholder-text',
  'img-missing-alt',
  'heading-skip',
  'html-lang',
  'html-title',
  'viewport-missing',
  'tiny-font',
]) {
  check(badRules.has(rule), `应发现 ${rule}`);
}

// 静态检查：一个干净的基础文档不应触发这些规则
const goodHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <title>测试页</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body>
  <h1>标题</h1>
  <h2>小节</h2>
  <img src="hero.png" alt="示例">
  <p>真实文案。</p>
</body>
</html>`;
const goodRules = new Set(lintContent('good.html', goodHtml, '.html').map((f) => f.rule));
for (const rule of ['img-missing-alt', 'heading-skip', 'html-lang', 'html-title', 'viewport-missing']) {
  check(!goodRules.has(rule), `干净文档不应触发 ${rule}`);
}

// 禁止缩放
const zoomHtml = `<!doctype html><html lang="zh"><head><title>x</title>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
</head><body><h1>x</h1></body></html>`;
check(
  new Set(lintContent('zoom.html', zoomHtml, '.html').map((f) => f.rule)).has('zoom-disabled'),
  '应发现 zoom-disabled',
);

// 注释里的内容不应参与占位/渐变/小字号等启发式计数；font-size:0 不报 tiny-font
const commentedCss =
  '/* lorem ipsum */\n/* a:linear-gradient(red,blue) b:linear-gradient(red,blue) c:linear-gradient(red,blue) */\n.icon{font-size:0}.label{text-transform:uppercase}';
const commentedRules = new Set(lintContent('commented.css', commentedCss, '.css').map((f) => f.rule));
for (const rule of ['placeholder-text', 'gradient-count', 'tiny-font']) {
  check(!commentedRules.has(rule), `注释内容不应触发 ${rule}`);
}

// 外部资源
const externalHtml = `<!doctype html><html lang="zh"><head><title>x</title>
<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet">
</head><body><h1>x</h1></body></html>`;
check(
  new Set(lintContent('external.html', externalHtml, '.html').map((f) => f.rule)).has('external-assets'),
  '应发现 external-assets',
);

// 术语/文案规范（--terms）
const bannedHtml = '<!doctype html><html lang="zh"><head><title>x</title></head><body><p>这个按钮帮你搞定报名</p></body></html>';
check(
  lintContent('terms.html', bannedHtml, '.html', { terms: [{ term: '搞定', suggestion: '完成' }] }).some((f) => f.rule === 'banned-term'),
  '应发现 banned-term',
);

// 注释里的颜色不应计入；聚合计数锚定到颜色最多的文件
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-lint-test-'));
try {
  const aCss = '/* #111111 #222222 #333333 #444444 */\n.a{color:#aaaaaa}.b{color:#bbbbbb}.c{color:#cccccc}.d{color:#dddddd}';
  const bCss = '.x{color:#101010}.y{color:#202020}.z{color:#303030}';
  fs.writeFileSync(path.join(tmpDir, 'a.css'), aCss);
  fs.writeFileSync(path.join(tmpDir, 'b.css'), bCss);
  const result = lintPaths([tmpDir]);
  const colorFinding = result.findings.find((f) => f.rule === 'color-count');
  check(!colorFinding, '注释外共 7 个颜色，不应触发 color-count（阈值 12）');
  const manyA = '/* no colors here */\n' + Array.from({ length: 11 }, (_, i) => `.a${i}{color:#a${String(i).padStart(2, '0')}a${String(i).padStart(2, '0')}}`).join('\n');
  const manyB = '.z1{color:#b1b1b1}.z2{color:#b2b2b2}';
  fs.writeFileSync(path.join(tmpDir, 'a.css'), manyA);
  fs.writeFileSync(path.join(tmpDir, 'b.css'), manyB);
  const result2 = lintPaths([tmpDir]);
  const colorFinding2 = result2.findings.find((f) => f.rule === 'color-count');
  check(colorFinding2, '共 13 个颜色，应触发 color-count');
  check(colorFinding2.file.endsWith(path.join('a.css')), 'color-count 应锚定到颜色最多的 a.css');
  check(colorFinding2.message.includes('13'), 'color-count 消息应报告总颜色数');
  check(colorFinding2.message.includes('11'), 'color-count 消息应报告锚定文件的数量');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`selftest OK · ${assertions} assertions`);

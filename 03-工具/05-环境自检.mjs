#!/usr/bin/env node
/**
 * Studio Harness 环境自检（doctor）：
 * Node 版本、7 个技能与 frontmatter、模板完整性、工具自检、Chrome 与对比度公式。
 * 运行：node 03-工具/05-环境自检.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { contrastRatio } from './01-对比度检查.mjs';
import { findChrome } from './03-视口截图.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const problems = [];
  const warnings = [];
  let passes = 0;
  const pass = (label) => {
    passes += 1;
    console.log(`✓ ${label}`);
  };
  const warn = (label) => {
    warnings.push(label);
    console.log(`⚠ ${label}`);
  };
  const fail = (label) => {
    problems.push(label);
    console.log(`✗ ${label}`);
  };

  // 1. Node 版本
  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 22) pass(`Node v${process.versions.node}（对比度 / 静态检查 / 截图均可用）`);
  else if (major >= 18) warn(`Node v${process.versions.node}：对比度/静态检查可用，但 03-视口截图.mjs 需要 Node ≥ 22`);
  else fail(`Node v${process.versions.node}：至少需要 ≥ 18，03-视口截图.mjs 需要 ≥ 22`);

  // 2. 技能目录与 frontmatter
  const REQUIRED_SKILLS = [
    'studio-harness',
    'design-brief',
    'direction-explorer',
    'design-system',
    'visual-verify',
    'design-critique',
    'portfolio-case-study',
  ];
  let skillCount = 0;
  for (const name of REQUIRED_SKILLS) {
    const file = path.join(root, '.dsh/skills', name, 'SKILL.md');
    if (!fs.existsSync(file)) {
      fail(`缺少技能 ${name}（${file}）`);
      continue;
    }
    const text = fs.readFileSync(file, 'utf8');
    const frontmatter = text.match(/^---\n([\s\S]*?)\n---/);
    const fm = frontmatter ? frontmatter[1] : '';
    const fmName = (fm.match(/^name:\s*(.+)$/m) ?? [])[1]?.trim() ?? '';
    const fmDesc = (fm.match(/^description:\s*(.+)$/m) ?? [])[1]?.trim() ?? '';
    if (fmName !== name) fail(`技能 ${name} 的 frontmatter name 不匹配：${fmName || '缺失'}`);
    if (!fmDesc) fail(`技能 ${name} 缺少 description`);
    else if ([...fmDesc].length > 500) fail(`技能 ${name} 的 description 超过 500 字符（${[...fmDesc].length}）`);
    if (!/^whenToUse:\s*.+$/m.test(fm)) warn(`技能 ${name} 建议补充 whenToUse`);
    skillCount += 1;
  }
  if (skillCount === REQUIRED_SKILLS.length) pass(`技能目录：${skillCount} 个技能齐全且 frontmatter 合法`);

  // 3. 模板完整性
  const REQUIRED_TEMPLATES = [
    '00-模板说明.md',
    '01-产品真相.md',
    '02-方向卡.md',
    '03-设计系统.md',
    '04-本轮契约.md',
    '05-验证记录.md',
    '06-评审报告.md',
    '07-工作日志.md',
    '08-交接说明.md',
    '09-作品集案例.md',
    '10-样式变量起点.css',
    '11-对比度检查清单.json',
    '12-术语与文案规范.md',
    '13-禁用口语清单.json',
  ];
  const missingTemplates = REQUIRED_TEMPLATES.filter((t) => !fs.existsSync(path.join(root, '02-文档模板', t)));
  if (missingTemplates.length) fail(`缺少模板：${missingTemplates.join('、')}`);
  else pass(`模板：${REQUIRED_TEMPLATES.length} 个文件齐全`);

  // 4. 工具自检
  const selftest = spawnSync(process.execPath, [path.join(root, '03-工具', '04-工具自检.mjs')], {
    cwd: root,
    encoding: 'utf8',
  });
  if (selftest.status === 0) pass('工具自检通过（selftest）');
  else fail(`工具自检失败：${(selftest.stderr || selftest.stdout || '').trim().split('\n').slice(-3).join(' | ')}`);

  // 5. 对比度公式
  if (Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 0.01) pass('对比度公式正常');
  else fail('对比度公式异常');

  // 6. Chrome
  try {
    const chrome = await findChrome();
    pass(`Chrome/Chromium：${chrome}`);
  } catch (error) {
    warn(`未找到 Chrome：${error.message}。03-视口截图.mjs 将不可用；可设置 CHROME_PATH 或安装 Chrome/Chromium。`);
  }

  // 7. DSH 环境
  if (process.env.DSH_PROFILE || process.env.DSH_INSTALL_DIR || process.env.DSH_SESSION_ID) {
    pass('检测到 DSH 环境：03-视口截图.mjs 会自动使用 --no-sandbox');
  } else {
    console.log('· 非 DSH 环境：若截图失败，手动给 03-视口截图.mjs 加 --no-sandbox');
  }

  console.log('');
  console.log(
    `doctor 完成：${passes} 项通过${warnings.length ? `，${warnings.length} 项警告` : ''}${problems.length ? `，${problems.length} 项失败` : ''}`,
  );
  if (warnings.length) console.log(`警告：\n- ${warnings.join('\n- ')}`);
  if (problems.length) console.log(`失败：\n- ${problems.join('\n- ')}`);
  return problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(`doctor: ${error.message}`);
    process.exitCode = 2;
  }
}

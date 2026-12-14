#!/usr/bin/env node
/**
 * 用本机 Chrome/Chromium 截取桌面/手机视口（可选整页）。无第三方依赖。
 * 通过 Chrome DevTools Protocol 设置视口，避免 headless 窗口最小宽度把 390px 撑成 500px。
 *
 * 用法：
 *   node 03-工具/03-视口截图.mjs --url http://localhost:5173 --out verify/round-01 --prefix home
 *   node 03-工具/03-视口截图.mjs --url build/index.html --widths 1440,390,320
 *   node 03-工具/03-视口截图.mjs --url http://localhost:5173 --full-page
 *
 * 注意：小于等于 480 的宽度启用移动端视口模拟（尊重 meta viewport）；
 * 这不是真机（没有真实触摸、浏览器 UI 和字体放大差异），关键结论仍需真实设备复查。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const startedAt = Date.now();
const debug = (...args) => {
  if (process.env.SHOOT_DEBUG) console.error(`[shoot +${Date.now() - startedAt}ms]`, ...args);
};

function usage() {
  return `studio shoot — 视口/整页截图（Chrome DevTools Protocol）

用法：
  node 03-工具/03-视口截图.mjs --url <url|file> [options]

选项：
  --url <地址/文件>   必填；http(s)://、file:// 或本地文件路径
  --out <目录>        输出目录（默认 verify/shots）
  --prefix <前缀>     文件名前缀（默认 page）
  --widths <列表>     逗号分隔的宽度（默认 1440,390）
  --height <像素>     强制所有视口使用同一高度
  --full-page         截整页（默认只截视口，文件名带 -full）
  --wait <毫秒>       页面加载后再等待的毫秒数（默认 3000）
  --chrome <路径>     指定 Chrome/Chromium 可执行文件
  --no-sandbox        直接带 --no-sandbox 运行
  --help

视口高度默认：宽 ≤480 → 844；≤768 → 1024；其余 → 900。
宽度 ≤480 时启用移动端视口模拟（尊重 meta viewport）。
非法的 --widths 值会被忽略并打印警告。

说明：
- 视口截图适合检查首屏/折叠线；整页截图便于看下方内容和间距节奏。
- 这是本地/开发工具，不是完整浏览器自动化；交互状态仍需浏览器工具或 Playwright。
`;
}

function parseArgs(argv) {
  const options = {
    url: null,
    out: 'verify/shots',
    prefix: 'page',
    widths: [1440, 390],
    height: null,
    fullPage: false,
    wait: 3000,
    chrome: null,
    noSandbox: false,
    invalidWidths: [],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--no-sandbox') options.noSandbox = true;
    else if (arg === '--full-page') options.fullPage = true;
    else if (arg === '--url') options.url = argv[++i];
    else if (arg === '--out') options.out = argv[++i];
    else if (arg === '--prefix') options.prefix = argv[++i];
    else if (arg === '--chrome') options.chrome = argv[++i];
    else if (arg === '--height') options.height = Number(argv[++i]);
    else if (arg === '--wait') options.wait = Number(argv[++i]);
    else if (arg === '--widths') {
      const parts = String(argv[++i] || '').split(',');
      options.widths = parts
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isInteger(value) && value > 0);
      options.invalidWidths = parts.map((value) => value.trim()).filter((value) => !(Number.isInteger(Number(value)) && Number(value) > 0));
    } else if (arg.startsWith('--')) {
      throw new Error(`未知选项：${arg}`);
    } else {
      throw new Error(`无法理解的参数：${arg}`);
    }
  }
  if (!options.url) throw new Error('缺少 --url');
  if (!options.widths.length) throw new Error('--widths 至少需要一个正整数');
  if (!Number.isFinite(options.wait) || options.wait < 0) throw new Error('--wait 需要非负毫秒数');
  if (options.height !== null && (!Number.isFinite(options.height) || options.height <= 0)) {
    throw new Error('--height 需要正数');
  }
  return options;
}

function resolveTarget(input) {
  const lower = input.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('file://')) {
    return input;
  }
  const absolute = path.resolve(input);
  if (!fs.existsSync(absolute)) {
    throw new Error(`找不到本地文件：${input}`);
  }
  return pathToFileURL(absolute).href;
}

function executableExists(candidate) {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function commandExists(command) {
  return new Promise((resolve) => {
    try {
      const child = spawn(command, ['--version'], { stdio: 'ignore' });
      child.once('error', () => resolve(false));
      child.once('exit', (code) => resolve(code === 0));
    } catch {
      resolve(false);
    }
  });
}

export async function findChrome(explicit) {
  if (explicit) {
    if (executableExists(explicit)) return explicit;
    if (await commandExists(explicit)) return explicit;
    throw new Error(`找不到指定的 Chrome：${explicit}`);
  }
  if (process.env.CHROME_PATH) {
    if (executableExists(process.env.CHROME_PATH) || (await commandExists(process.env.CHROME_PATH))) {
      return process.env.CHROME_PATH;
    }
  }

  const candidates = [];
  if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
      path.join(os.homedir(), 'Applications/Chromium.app/Contents/MacOS/Chromium'),
    );
  } else if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) {
      candidates.push(
        path.join(root, 'Google/Chrome/Application/chrome.exe'),
        path.join(root, 'Microsoft/Edge/Application/msedge.exe'),
        path.join(root, 'Chromium/Application/chrome.exe'),
      );
    }
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
      '/snap/bin/chromium',
    );
  }

  for (const candidate of candidates) {
    if (executableExists(candidate)) return candidate;
  }
  const commands = process.platform === 'win32'
    ? ['chrome', 'msedge']
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  for (const command of commands) {
    if (await commandExists(command)) return command;
  }
  throw new Error('找不到 Chrome/Chromium。请用 --chrome 或设置 CHROME_PATH。');
}

function defaultHeight(width) {
  if (width <= 480) return 844;
  if (width <= 768) return 1024;
  return 900;
}

async function launchChrome(chrome, noSandbox) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-shoot-'));
  const args = [
    ...(noSandbox ? ['--no-sandbox'] : []),
    '--headless=new',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-crash-reporter',
    '--disable-breakpad',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--password-store=basic',
    '--use-mock-keychain',
    '--remote-debugging-port=0',
    '--remote-allow-origins=*',
    '--window-size=1440,900',
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ];
  const child = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderrTail = '';
  child.stderr?.on('data', (chunk) => {
    stderrTail = `${stderrTail}${chunk.toString()}`.slice(-3000);
  });
  child.once('error', () => {});

  const portFile = path.join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Chrome 启动失败（exit ${child.exitCode}）：${stderrTail.trim().split('\n').slice(-3).join(' | ')}`);
    }
    if (fs.existsSync(portFile)) {
      const lines = fs.readFileSync(portFile, 'utf8').trim().split('\n');
      const port = Number(lines[0]);
      if (Number.isInteger(port) && port > 0) return { child, profileDir, port };
    }
    await sleep(100);
  }
  child.kill('SIGKILL');
  throw new Error(`等待 Chrome DevTools 超时：${stderrTail.trim().split('\n').slice(-3).join(' | ')}`);
}

class CdpClient {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
    this.events = new Map();
    this.ws = null;
    this.crashed = false;
  }

  async open() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('无法连接 Chrome DevTools WebSocket'));
      };
      const cleanup = () => {
        this.ws.removeEventListener('open', onOpen);
        this.ws.removeEventListener('error', onError);
      };
      this.ws.addEventListener('open', onOpen);
      this.ws.addEventListener('error', onError);
    });

    this.ws.addEventListener('message', (event) => {
      let message;
      try {
        const text = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8');
        message = JSON.parse(text);
        debug('message', message.id ?? message.method, message.error?.message ?? '');
      } catch {
        debug('message parse failed', typeof event.data);
        return;
      }
      if (message.id !== undefined) {
        const entry = this.pending.get(message.id);
        if (!entry) return;
        this.pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
        else entry.resolve(message.result ?? {});
        return;
      }
      if (message.method) {
        if (message.method === 'Inspector.targetCrashed') {
          this.crashed = true;
          for (const entry of this.pending.values()) {
            clearTimeout(entry.timer);
            entry.reject(new Error('Chrome 页面 target 崩溃（可尝试 --no-sandbox 或检查渲染环境）'));
          }
          this.pending.clear();
        }
        const waiters = this.events.get(message.method);
        if (!waiters?.size) return;
        this.events.delete(message.method);
        for (const waiter of waiters) {
          clearTimeout(waiter.timer);
          waiter.resolve(message.params ?? {});
        }
      }
    });
    this.ws.addEventListener('close', () => {
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('Chrome DevTools 连接已关闭'));
      }
      this.pending.clear();
      for (const waiters of this.events.values()) {
        for (const waiter of waiters) {
          clearTimeout(waiter.timer);
          waiter.reject(new Error('Chrome DevTools 连接已关闭'));
        }
      }
      this.events.clear();
    });
  }

  send(method, params = {}, timeoutMs = 30_000) {
    return new Promise((resolve, reject) => {
      const id = (this.id += 1);
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`DevTools 命令超时：${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, method, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method, timeoutMs = 30_000) {
    return new Promise((resolve, reject) => {
      const entry = {
        resolve,
        reject,
        timer: null,
      };
      entry.timer = setTimeout(() => {
        this.events.get(method)?.delete(entry);
        reject(new Error(`等待事件超时：${method}`));
      }, timeoutMs);
      if (!this.events.has(method)) this.events.set(method, new Set());
      this.events.get(method).add(entry);
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
  }
}

async function openPageTarget(port) {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      let target = targets.find((entry) => entry.type === 'page');
      if (!target) {
        const created = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
        target = created;
      }
      if (target?.webSocketDebuggerUrl) return target;
      throw new Error('DevTools 未返回 page target');
    } catch (error) {
      lastError = error;
      if (attempt < 3) await sleep(300 * attempt);
    }
  }
  throw new Error(`无法连接 Chrome DevTools：${lastError?.message ?? '未知错误'}`);
}

async function captureViewport(client, targetUrl, { width, height, wait, fullPage }) {
  debug('capture start', width, height);
  await client.send('Page.enable').catch(() => {});
  debug('page enabled');
  await client.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width <= 480,
  });
  debug('metrics set');
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: width <= 480 }).catch(() => {});
  const load = client.waitForEvent('Page.loadEventFired', 30_000);
  debug('navigating');
  const navigation = await client.send('Page.navigate', { url: targetUrl });
  debug('navigate returned', navigation.errorText ?? 'ok');
  if (navigation.errorText) throw new Error(`页面打开失败：${navigation.errorText}`);
  await load;
  debug('load event');
  debug('fonts wait start');
  await client
    .send('Runtime.evaluate', {
      expression: 'document.fonts ? document.fonts.ready.then(() => true) : true',
      awaitPromise: true,
      returnByValue: true,
    })
    .catch(() => {});
  debug('fonts wait done');
  if (wait > 0) await sleep(wait);
  debug('wait done');
  const layoutEval = await client
    .send('Runtime.evaluate', {
      expression:
        'JSON.stringify({innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight})',
      returnByValue: true,
    })
    .then((result) => {
      try {
        return JSON.parse(result.result?.value ?? 'null');
      } catch {
        return null;
      }
    })
    .catch(() => null);
  const shot = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    ...(fullPage
      ? {
          captureBeyondViewport: true,
          clip: await client.send('Page.getLayoutMetrics').then((metrics) => {
            const size = metrics.cssContentSize ?? metrics.contentSize;
            return { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
          }),
        }
      : {}),
  });
  return { shot, layout: layoutEval };
}

async function stopChrome(child, profileDir) {
  try {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      const deadline = Date.now() + 3000;
      while (child.exitCode === null && Date.now() < deadline) await sleep(50);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  } finally {
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

async function run(options) {
  const targetUrl = resolveTarget(options.url);
  const chrome = await findChrome(options.chrome);
  debug('chrome', chrome);
  const outDir = path.resolve(options.out);
  fs.mkdirSync(outDir, { recursive: true });
  if (options.invalidWidths?.length) {
    console.error(`⚠ 忽略非法宽度：${options.invalidWidths.join('、')}`);
  }
  const failures = [];
  let launched = null;
  let client = null;
  const sandboxedHarness = Boolean(
    process.env.DSH_PROFILE || process.env.DSH_INSTALL_DIR || process.env.DSH_SESSION_ID,
  );
  const preferNoSandbox = options.noSandbox || sandboxedHarness;

  const cleanupAttempt = async () => {
    client?.close();
    client = null;
    if (launched) {
      await stopChrome(launched.child, launched.profileDir);
      launched = null;
    }
  };

  const captureAll = async (useNoSandbox) => {
    launched = await launchChrome(chrome, useNoSandbox);
    debug(useNoSandbox ? 'launched (no-sandbox)' : 'launched', launched.port);
    const target = await openPageTarget(launched.port);
    debug('target', target.webSocketDebuggerUrl);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.open();
    debug('connected');

    for (const width of options.widths) {
      const height = options.height ?? defaultHeight(width);
      const suffix = options.fullPage ? '-full' : '';
      const outFile = path.join(outDir, `${options.prefix}-${width}${suffix}.png`);
      try {
        const { shot, layout } = await captureViewport(client, targetUrl, {
          width,
          height,
          wait: options.wait,
          fullPage: options.fullPage,
        });
        debug('captured', width, shot.data?.length, layout);
        fs.writeFileSync(outFile, Buffer.from(shot.data, 'base64'));
        const shown = path.relative(process.cwd(), outFile) || outFile;
        const warnings = [];
        if (layout && layout.scrollWidth > layout.innerWidth + 1) {
          warnings.push(`横向溢出 ${layout.scrollWidth - layout.innerWidth}px`);
        }
        if (layout && layout.innerWidth !== width) {
          warnings.push(`布局视口宽 ${layout.innerWidth}px（请求 ${width}px，检查 viewport meta）`);
        }
        const note = warnings.length ? `  ⚠ ${warnings.join('；')}` : '';
        console.log(`✓ ${shown}  (${width}×${height}${options.fullPage ? ' full-page' : ''})${note}`);
      } catch (error) {
        failures.push(`${width}×${height}: ${error.message}`);
        console.error(`✗ ${width}×${height} 截图失败：${error.message}`);
        if (client.crashed) break;
      }
    }
  };

  try {
    try {
      await captureAll(preferNoSandbox);
    } catch (firstError) {
      debug('first attempt failed', firstError.message);
      if (preferNoSandbox) throw firstError;
      await cleanupAttempt();
      await captureAll(true);
    }
    if (client?.crashed && !preferNoSandbox) {
      console.error('⚠ 检测到 Chrome 页面 target 崩溃（常见于受限沙盒），用 --no-sandbox 重试一次。');
      await cleanupAttempt();
      failures.length = 0;
      await captureAll(true);
    }
  } finally {
    await cleanupAttempt();
  }

  if (failures.length) {
    console.error(`\n${failures.length} 个视口失败：\n- ${failures.join('\n- ')}`);
    console.error('可尝试 --no-sandbox，或使用宿主提供的浏览器/截图工具。');
    return 1;
  }
  console.log('\n提示：视口截图看首屏；整页截图看下方内容。交互与键盘状态仍需额外验证。');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  (async () => {
    // 某些 Node 版本下，等待中的 DevTools WebSocket 不会单独撑住事件循环。
    // 用 keepalive 保证异步流程完整跑完。
    const keepAlive = setInterval(() => {}, 60_000);
    try {
      const options = parseArgs(process.argv.slice(2));
      if (options.help) {
        console.log(usage());
        process.exitCode = 0;
        return;
      }
      process.exitCode = await run(options);
    } catch (error) {
      console.error(`shoot: ${error.message}`);
      process.exitCode = 2;
    } finally {
      clearInterval(keepAlive);
    }
  })();
}

'use strict';
/** 用真实 Chrome 截首页各屏，便于肉眼检查版式 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const OUT = path.join(__dirname, '..', 'shots');
const URL0 = process.env.SHOT_URL || 'http://127.0.0.1:4173/#/';
const W = Number(process.env.SHOT_W || 1440);
const H = Number(process.env.SHOT_H || 960);
const TAG = process.env.SHOT_TAG || 'home';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = path.join(os.tmpdir(), 'ql-shot-' + Date.now());
  const chrome = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    '--disable-gpu',
    '--hide-scrollbars',
    ...(process.env.SHOT_PROXY ? [`--proxy-server=${process.env.SHOT_PROXY}`] : []),
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profile}`,
    `--window-size=${W},${H}`,
    'about:blank',
  ], { stdio: 'ignore' });

  let list = null;
  for (let i = 0; i < 40; i++) {
    try {
      list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      if (list.some((t) => t.type === 'page')) break;
    } catch (e) {}
    await sleep(300);
  }
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  };
  await new Promise((r) => (ws.onopen = r));
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < 600 });
  await send('Page.navigate', { url: URL0 });
  await sleep(3200);

  const evaluate = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.subtype === 'error') throw new Error(result.description);
    return result.value;
  };

  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, `${TAG}-${name}.png`), Buffer.from(data, 'base64'));
    console.log('saved', `${TAG}-${name}.png`);
  };

  // 1. 首屏
  await shot('1-hero');

  // 2. 逐屏滚动
  const height = await evaluate('document.documentElement.scrollHeight');
  const vh = await evaluate('window.innerHeight');
  let n = 2;
  for (let y = vh - 40; y < height; y += vh - 120) {
    await evaluate(`window.scrollTo(0, ${y})`);
    await sleep(1100);
    await shot(`${n++}-scroll`);
    if (n > 8) break;
  }

  // 3. 整页长图
  await evaluate('window.scrollTo(0, 0)');
  await sleep(600);
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: Math.min(5200, Math.max(height, H)), deviceScaleFactor: 1, mobile: W < 600 });
  await sleep(900);
  await shot('0-full');

  const info = await evaluate(`JSON.stringify({
    height: document.documentElement.scrollHeight,
    bodyClass: document.body.className,
    title: (document.querySelector('.hm-title')||{}).innerText,
    cards: document.querySelectorAll('.hm-entry').length,
    kb: document.querySelectorAll('.hm-kb').length,
    overflowX: document.documentElement.scrollWidth > window.innerWidth + 2
  })`);
  console.log(info);

  ws.close();
  chrome.kill();
  process.exit(0);
})().catch((e) => {
  console.error('SHOT FAILED', e.message);
  process.exit(1);
});

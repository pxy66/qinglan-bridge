'use strict';
/** 首页改版回归：真实 Chrome，检查动效、路由、身份门禁 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9335;
const BASE = process.env.TEST_BASE || 'http://127.0.0.1:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => results.push({ name, ok, extra });

(async () => {
  const profile = path.join(os.tmpdir(), 'ql-ui-' + Date.now());
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`, '--window-size=1440,960', 'about:blank'], { stdio: 'ignore' });
  let list = null;
  for (let i = 0; i < 40; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (list.some((t) => t.type === 'page')) break; } catch (e) {}
    await sleep(300);
  }
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => { const mid = ++id; pending.set(mid, { res, rej }); ws.send(JSON.stringify({ id: mid, method, params })); });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
  await new Promise((r) => (ws.onopen = r));
  await send('Page.enable'); await send('Runtime.enable');
  await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });

  const evaluate = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.subtype === 'error') throw new Error(result.description);
    return result.value;
  };
  const go = async (hash, wait = 1600) => {
    await send('Page.navigate', { url: BASE + hash });
    await sleep(wait);
  };
  /* 带 token 的场景必须整页重载，否则页面仍在旧的登录态 */
  const goFresh = async (hash, wait = 2400) => {
    await send('Page.navigate', { url: BASE + '?r=' + Date.now() + hash });
    await sleep(wait);
  };

  /* 1. 首页 */
  await go('', 2400);
  await evaluate('localStorage.clear(); sessionStorage.clear();');
  await go('?t=' + Date.now(), 2600);
  await go('#/', 2600);

  check('首页浅色主题生效', (await evaluate("document.body.classList.contains('is-home')")) === true);
  check('首屏大字标题为青蓝桥', /青蓝桥/.test(await evaluate("(document.querySelector('.hm-title')||{}).innerText || ''")));
  check('两个主要按钮', (await evaluate("document.querySelectorAll('.hm-cta a').length")) >= 2);
  check('主按钮文字可见', (await evaluate("(document.querySelector('.hm-btn-solid')||{}).innerText || ''")).includes('发起议题'));
  check('主按钮为深底白字', (await evaluate("(() => { const s = getComputedStyle(document.querySelector('.hm-btn-solid')); return s.color + '|' + s.backgroundColor; })()")) === 'rgb(255, 255, 255)|rgb(20, 24, 29)');
  check('首屏为居中版式', (await evaluate("!!document.querySelector('.hm-hero-center .hm-hero-stack')")) === true);
  check('标题保持常规字体（非书法体）', !/QLB HuaTi/.test(await evaluate("getComputedStyle(document.querySelector('.hm-title-center')).fontFamily")));
  check('标题为渐变文字', /linear-gradient/.test(await evaluate("getComputedStyle(document.querySelector('.hm-title-center')).backgroundImage")) && (await evaluate("getComputedStyle(document.querySelector('.hm-title-center')).webkitTextFillColor")) === 'rgba(0, 0, 0, 0)');
  check('副标题含教研理念文案', /以辩求真/.test(await evaluate("(document.querySelector('.hm-subtitle')||{}).innerText || ''")));
  check('三个入口卡', (await evaluate("document.querySelectorAll('.hm-entry').length")) === 3);
  check('知识图谱卡 3 张', (await evaluate("document.querySelectorAll('.hm-kb').length")) === 3);
  check('跑马灯存在', (await evaluate("!!document.querySelector('#marquee .hm-marquee-track')")) === true);
  check('页面背景为白色', (await evaluate("getComputedStyle(document.body).backgroundColor")) === 'rgb(255, 255, 255)');

  /* 数字滚动 */
  await evaluate("document.querySelector('.hm-analytics').scrollIntoView({block:'center'})");
  await sleep(2200);
  const cntTarget = await evaluate("document.querySelector('[data-count]').dataset.count");
  check('数字滚动到真实值', (await evaluate("document.querySelector('[data-count]').textContent")) === cntTarget, 'target=' + cntTarget);
  check('看板四格数据', (await evaluate("document.querySelectorAll('.hm-stat').length")) === 4);

  /* 图表揭示 */
  await evaluate("document.querySelector('.hm-chart').scrollIntoView({block:'center'})");
  await sleep(2000);
  const clipW = await evaluate("Number(document.querySelector('#chartReveal rect').getAttribute('width'))");
  check('图表 clip 揭示完成', clipW >= 300, 'width=' + clipW);

  /* 问答轮播 */
  const qa0 = await evaluate("document.querySelector('.qa-slide.on').dataset.i");
  await sleep(4400);
  const qa1 = await evaluate("document.querySelector('.qa-slide.on').dataset.i");
  check('问答每 4 秒轮换', qa0 !== qa1, `${qa0} → ${qa1}`);

  /* 跑马灯滚动中 */
  await evaluate("window.scrollTo(0,0)");
  await sleep(600);
  const mq = await evaluate("getComputedStyle(document.querySelector('.hm-marquee-track')).animationName");
  check('跑马灯在滚动', mq === 'hm-marquee', mq);

  /* 2. 首页按钮跳转 */
  await evaluate("window.scrollTo(0,0)");
  await evaluate("document.querySelector('.hm-cta a[href=\"#/student\"]').click()");
  await sleep(1800);
  check('点击进入发起议题', (await evaluate('location.hash')) === '#/student');
  check('离开首页后恢复浅色', (await evaluate("document.body.classList.contains('is-home')")) === false);
  check('学生页有身份门禁', /师范生|登录/.test(await evaluate("document.querySelector('#app').innerText.slice(0,200)")));

  /* 3. 登录学生 */
  await evaluate(`(async () => {
    const r = await fetch('/api/login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({name:'苏晓', password:'123456'})});
    const d = await r.json();
    localStorage.setItem('ql_token', d.token);
  })()`);
  await goFresh('#/student', 2400);
  const stuPage = await evaluate("document.querySelector('#app').innerText.slice(0,300)");
  check('学生可进入发起议题页', /发起议题|提出你的问题|草稿/.test(stuPage), stuPage.replace(/\s+/g, ' ').slice(0, 90));

  /* 4. 教师门禁 + 教师页 */
  await go('#/teacher', 1800);
  const teaGate = await evaluate("document.querySelector('#app').innerText.slice(0,160)");
  check('学生进教师页被拦', /教师/.test(teaGate));

  await evaluate(`(async () => {
    const r = await fetch('/api/login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({name:'林晚照', password:'123456'})});
    const d = await r.json();
    localStorage.setItem('ql_token', d.token);
  })()`);
  await goFresh('#/teacher', 2600);
  check('教师可进入工作台', /名师解惑|工作台|待精答/.test(await evaluate("document.querySelector('#app').innerText.slice(0,300)")));

  /* 5. 广场 / 知识库 */
  await go('#/square', 2200);
  check('教研广场有内容', (await evaluate("document.querySelectorAll('#app a[href^=\"#/q/\"]').length")) > 0);
  await go('#/knowledge', 2200);
  check('知识图谱有内容', (await evaluate("document.querySelectorAll('#app a[href^=\"#/q/\"]').length")) > 0);
  check('知识图谱页不是暗色', (await evaluate("document.body.classList.contains('is-home')")) === false);

  /* 6. 横向溢出检查 */
  for (const w of [1440, 1024, 390]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 600 });
    await go('#/', 2000);
    const overflow = await evaluate('document.documentElement.scrollWidth > window.innerWidth + 2');
    check(`首页 @${w}px 无横向溢出`, overflow === false);
  }

  const bad = results.filter((r) => !r.ok);
  results.forEach((r) => console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.extra ? '  · ' + r.extra : ''}`));
  console.log(`\n${results.length - bad.length}/${results.length} passed`);

  ws.close(); chrome.kill();
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error('TEST CRASH', e.message); process.exit(2); });

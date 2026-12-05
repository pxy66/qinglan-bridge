/* 端到端点击测试 第二轮：注册 → 提问 → 个人页 → 退出 → 知识库筛选 → 介绍页 */
const PORT = 9222;
const BASE = 'http://127.0.0.1:4173/';

async function newTab(url) {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  return r.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.addEventListener('open', () => resolve({ send, events, close: () => ws.close() }));
    ws.addEventListener('error', reject);
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      } else if (msg.method) events.push(msg);
    });
    function send(method, params = {}) {
      return new Promise((res, rej) => {
        const mid = ++id;
        pending.set(mid, { res, rej });
        ws.send(JSON.stringify({ id: mid, method, params }));
      });
    }
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => {
  if (ok) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.log(`  ❌ ${name} ${extra}`); }
};

(async () => {
  const tab = await newTab(BASE + '#/');
  const c = await connect(tab.webSocketDebuggerUrl);
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await sleep(2200);
  const js = async (expression) => {
    const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  console.log('— 注册（表单 UI）');
  await js(`document.querySelector('[data-act="register"]').click()`);
  await sleep(400);
  check('注册弹窗有角色选择', (await js(`!!document.getElementById('roleStudent') && !!document.getElementById('roleTeacher')`)) === true);
  await js(`(() => {
    document.getElementById('authName').value = '测试同学' + String(Date.now()).slice(-4);
    document.getElementById('authPass').value = '123456';
    document.getElementById('authSchool').value = '华东师范大学';
    document.getElementById('authForm').dispatchEvent(new Event('submit', {bubbles:true, cancelable:true}));
  })()`);
  await sleep(1500);
  check('注册后顶栏出现退出按钮', (await js(`!!document.querySelector('[data-act="logout"]')`)) === true);
  check('注册后弹窗关闭', (await js(`document.getElementById('modal').hidden`)) === true);

  console.log('— 提问并让 AI 先答');
  await js(`[...document.querySelectorAll('.nav a')].find(a => a.textContent.includes('问答广场')).click()`);
  await sleep(900);
  await js(`(document.querySelector('.hero-actions a[href="#/ask"]') || document.querySelector('a[href="#/ask"]')).click()`);
  await sleep(1100);
  check('从首页进入提问页', (await js(`location.hash`)) === '#/ask' && (await js(`!!document.getElementById('askTitle')`)));
  const before = await js(`(async()=>{const r=await fetch('/api/stats');return (await r.json()).questions})()`);
  await js(`(() => {
    document.getElementById('askTitle').value = '实习讲课声音发抖，怎么在两周内稳住';
    document.getElementById('askBody').value = '上次试讲站上去声音一直抖，学生笑了一下我更紧张，第二次上台前整晚睡不着。想知道有没有具体可练的办法。';
    document.getElementById('askBody').dispatchEvent(new Event('input', {bubbles:true}));
    document.getElementById('submitAsk').click();
  })()`);
  await sleep(2500);
  const afterHash = await js(`location.hash`);
  check('提交后跳到详情页', /^#\/q\//.test(afterHash), afterHash);
  check('新问题有 AI 初答卡片', (await js(`!!document.querySelector('.ai-card .md')`)) === true);
  const afterCount = await js(`(async()=>{const r=await fetch('/api/stats');return (await r.json()).questions})()`);
  check('问题数 +1', afterCount === before + 1, `${before} → ${afterCount}`);
  check('新问题对所有人可见（首页列表可搜到）', await js(`(async () => {
    location.hash = '#/';
    await new Promise(r => setTimeout(r, 900));
    const i = document.getElementById('searchInput');
    i.value = '声音发抖';
    i.dispatchEvent(new Event('input', {bubbles:true}));
    await new Promise(r => setTimeout(r, 1200));
    return document.body.textContent.includes('实习讲课声音发抖');
  })()`) === true);

  console.log('— 个人页');
  await js(`document.querySelector('.user-chip').click()`);
  await sleep(1000);
  check('点右上角头像进入个人页', (await js(`location.hash`)) === '#/me' && (await js(`document.querySelector('#app').textContent.includes('测试同学')`)) === true);

  console.log('— 退出登录');
  await js(`document.querySelector('[data-act="logout"]').click()`);
  await sleep(1200);
  check('退出后回到未登录态', (await js(`!!document.querySelector('[data-act="login"]') && !document.querySelector('[data-act="logout"]')`)) === true);

  console.log('— 知识库筛选');
  await js(`[...document.querySelectorAll('.nav a')].find(a => a.textContent.includes('知识库')).click()`);
  await sleep(1200);
  check('知识库页面有内容', (await js(`document.querySelector('#app').textContent.includes('教师')`)) === true);
  const selOk = await js(`(() => {
    const s = document.querySelector('[data-act="kbsubject"]');
    if (!s || s.options.length < 2) return false;
    s.value = s.options[1].text;
    s.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  })()`);
  await sleep(1000);
  check('知识库学科筛选可切换', selOk && (await js(`!!document.querySelector('[data-act="kbsubject"]')`)));

  console.log('— 介绍页');
  await js(`[...document.querySelectorAll('.nav a')].find(a => a.textContent.includes('它怎么学')).click()`);
  await sleep(1000);
  check('「它怎么学」页面打开', (await js(`location.hash`)) === '#/about' && (await js(`document.querySelector('#app').textContent.length`)) > 300);
  const cta = await js(`(() => { const a = document.querySelector('#app a[href="#/ask"]'); if (!a) return false; a.click(); return true; })()`);
  await sleep(1100);
  check('介绍页 CTA 可跳转', cta && (await js(`location.hash`)) === '#/ask');

  const errors = c.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => JSON.stringify(e.params).slice(0, 300));
  check('无 JS 运行时报错', errors.length === 0, errors.join(' | '));

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  c.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('E2E2 FAIL', e.message);
  process.exit(1);
});

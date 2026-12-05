/* 第三轮：完整闭环 —— 学生提问 → 教师作答 → 学生采纳 */
const PORT = 9222;
const BASE = 'http://127.0.0.1:4173/';
const NAME = '验收同学' + String(Date.now()).slice(-4);
const PASS = 'qa' + String(Date.now()).slice(-6);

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
  await sleep(2200);
  const js = async (expression) => {
    const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const openAuthAndFill = async (mode, name, pw) => {
    await js(`document.querySelector('[data-act="${mode}"]').click()`);
    await sleep(400);
    await js(`(() => {
      document.getElementById('authName').value = ${JSON.stringify(name)};
      document.getElementById('authPass').value = ${JSON.stringify(pw)};
      document.getElementById('authForm').dispatchEvent(new Event('submit', {bubbles:true, cancelable:true}));
    })()`);
    await sleep(1300);
  };

  console.log('— 学生注册 + 提问');
  await openAuthAndFill('register', NAME, PASS);
  check('注册成功', (await js(`!!document.querySelector('[data-act="logout"]')`)) === true);
  await js(`location.hash = '#/ask'`);
  await sleep(1100);
  await js(`(() => {
    document.getElementById('askTitle').value = '板书总是写到一半就没地方了怎么排';
    document.getElementById('askBody').value = '每次写板书前想好布局，讲着讲着就乱，重点和例题挤在一起，学生抄笔记也跟不上。想要一个能用的排版套路。';
    document.getElementById('askBody').dispatchEvent(new Event('input', {bubbles:true}));
    document.getElementById('submitAsk').click();
  })()`);
  await sleep(2600);
  const hash = await js(`location.hash`);
  check('提问后进入详情页', /^#\/q\//.test(hash), hash);
  const qid = hash.split('/')[2];

  console.log('— 换教师身份作答');
  await js(`document.querySelector('[data-act="logout"]').click()`);
  await sleep(1200);
  await js(`document.querySelector('[data-act="login"]').click()`);
  await sleep(400);
  await js(`document.querySelector('[data-act="demo-teacher"]').click()`);
  await sleep(1600);
  check('教师一键登录', (await js(`document.querySelector('#topbarRight').textContent.includes('教师')`)) === true);
  await js(`location.hash = '#/q/${qid}'`);
  await sleep(1300);
  check('教师看到作答框', (await js(`!!document.getElementById('answerBody')`)) === true);
  await js(`(() => {
    document.getElementById('answerBody').value = '先说结论：把黑板切成三块固定区域，左边永久写本课主线，中间写例题，右边只写临时演算。每写完一块先停两秒，让学生抄。这样讲再久也不会乱。';
    document.getElementById('submitAnswer').click();
  })()`);
  await sleep(2200);
  check('回答已出现在页面', (await js(`document.querySelectorAll('.answer').length`)) > 0);

  console.log('— 换回学生采纳');
  await js(`document.querySelector('[data-act="logout"]').click()`);
  await sleep(1200);
  await openAuthAndFill('login', NAME, PASS);
  await js(`location.hash = '#/q/${qid}'`);
  await sleep(1300);
  const canAccept = await js(`!!document.querySelector('[data-act="accept"]')`);
  check('作者能看到「采纳」按钮', canAccept);
  if (canAccept) {
    await js(`document.querySelector('[data-act="accept"]').click()`);
    await sleep(1800);
    check('采纳后显示已采纳标记', (await js(`!!document.querySelector('.answer.accepted')`)) === true);
    check('列表出现「已解决」', (await js(`document.querySelector('#app').textContent.includes('已解决') || document.querySelector('#app').textContent.includes('提问者采纳')`)) === true);
  }

  const errors = c.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => JSON.stringify(e.params).slice(0, 300));
  check('无 JS 运行时报错', errors.length === 0, errors.join(' | '));
  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  c.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('E2E3 FAIL', e.message);
  process.exit(1);
});

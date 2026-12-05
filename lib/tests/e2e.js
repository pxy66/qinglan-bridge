/* 端到端点击测试：验证导航、卡片、弹窗、搜索、提问预览 */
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

  console.log('— 导航链接');
  await js(`[...document.querySelectorAll('.nav a')].find(a => a.textContent.includes('知识库')).click()`);
  await sleep(900);
  check('点「AI 知识库」能换页', (await js(`location.hash`)) === '#/knowledge' && (await js(`document.querySelector('#app h1, #app h2')?.textContent || ''`)).length > 0);

  await js(`[...document.querySelectorAll('.nav a')].find(a => a.textContent.includes('工作台')).click()`);
  await sleep(900);
  check('点「教师工作台」能换页', (await js(`location.hash`)) === '#/workbench' && (await js(`document.querySelector('#app')?.textContent.includes('工作台需要登录')`)) === true);

  await js(`[...document.querySelectorAll('.nav a')].find(a => a.textContent.includes('问答广场')).click()`);
  await sleep(1000);
  check('回到问答广场有列表', (await js(`document.querySelectorAll('.qitem').length`)) > 0);

  console.log('— 问题卡片 / 详情页');
  await js(`document.querySelector('.qitem').click()`);
  await sleep(1000);
  const hash = await js(`location.hash`);
  check('点问题卡片进入详情', /^#\/q\//.test(hash), hash);
  check('详情页有 AI 初答', (await js(`document.querySelectorAll('.ai-card').length`)) === 1);

  console.log('— 未登录点投票');
  await js(`document.querySelector('[data-act="vote-q"]').click()`);
  await sleep(500);
  check('未登录投票弹出登录框', (await js(`document.getElementById('modal').hidden`)) === false);
  await js(`document.querySelector('#modal').click()`);
  await sleep(300);
  check('点遮罩能关掉登录框', (await js(`document.getElementById('modal').hidden`)) === true);

  console.log('— 教师演示账号登录');
  await js(`document.querySelector('[data-act="login"]').click()`);
  await sleep(400);
  const hasDemo = await js(`!!document.querySelector('[data-act="demo-teacher"]')`);
  check('登录框有一键教师账号', hasDemo);
  if (hasDemo) {
    await js(`document.querySelector('[data-act="demo-teacher"]').click()`);
    await sleep(1400);
    check('一键登录成功并显示用户名', (await js(`!!document.querySelector('[data-act="logout"]')`)) === true);
  }

  console.log('— 教师作答');
  await js(`document.querySelector('[data-act="relearn"]') ? 1 : 1`);
  const hasEditor = await js(`!!document.getElementById('answerBody')`);
  check('教师能看到作答框', hasEditor);
  if (hasEditor) {
    await js(`document.getElementById('answerBody').value = '先说结论：把这个动作拆成三步走，第一周只练第一步，第二周加第二步，第三周再合起来。学生每次只盯一个动作，反馈用一句话说清楚。'`);
    await js(`document.getElementById('submitAnswer').click()`);
    await sleep(1800);
    check('提交回答后出现在列表', (await js(`document.querySelectorAll('.answer').length`)) > 0);
    check('提交后 AI 有版本/学习记录', (await js(`document.querySelector('#app').textContent.includes('已学习本题教师回答') || document.querySelector('#app').textContent.includes('本题已沉淀')`)) === true);
  }

  console.log('— 提问页 AI 实时试答');
  await js(`[...document.querySelectorAll('.nav a')].find(a => a.textContent.includes('问答广场')).click()`);
  await sleep(900);
  await js(`location.hash = '#/ask'`);
  await sleep(1200);
  check('提问页能打开', (await js(`!!document.getElementById('askTitle')`)) === true);
  await js(`(() => { const t = document.getElementById('askTitle'); t.value = '班里学生上课总爱插话怎么办'; t.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await sleep(1600);
  check('写标题后 AI 试答出现内容', (await js(`document.querySelector('#previewBody').textContent.trim().length`)) > 40);

  console.log('— 搜索框连续输入');
  await js(`location.hash = '#/'`);
  await sleep(1200);
  await js(`(() => { const i = document.getElementById('searchInput'); i.focus(); i.value = '家长'; i.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await sleep(1200);
  const focusAfter = await js(`document.activeElement && document.activeElement.id`);
  check('搜索重渲染后焦点仍在输入框', focusAfter === 'searchInput', 'active=' + focusAfter);
  check('搜索词保留', (await js(`document.getElementById('searchInput')?.value`)) === '家长');

  const errors = c.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => JSON.stringify(e.params).slice(0, 300));
  check('无 JS 运行时报错', errors.length === 0, errors.join(' | '));

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  c.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('E2E FAIL', e.message);
  process.exit(1);
});

// 新版导航与权限回归测试（真实点击，不依赖账号密码字面量）
const fs = require('fs');

const ST = process.env.STUDENT_TOKEN || '';
const TE = process.env.TEACHER_TOKEN || '';
const BASE = 'http://127.0.0.1:4173/';

const results = [];
function check(name, ok, extra = '') {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  · ' + extra : ''}`);
}

(async () => {
  const list = await (await fetch('http://127.0.0.1:9223/json')).json();
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const mid = ++id;
      pending.set(mid, { res, rej });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  };
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  const go = async (url, wait = 1800) => {
    await send('Page.navigate', { url });
    await new Promise((r) => setTimeout(r, wait));
  };
  const evaluate = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.subtype === 'error') throw new Error(result.description);
    return result.value;
  };
  const click = async (selector) => {
    const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
    await new Promise((r) => setTimeout(r, 1400));
    return ok;
  };
  const hash = () => evaluate('location.hash');
  const text = (sel) => evaluate(`(document.querySelector(${JSON.stringify(sel)})||{}).innerText || ''`);

  /* 0. 清掉上一轮残留的登录态 */
  await go(BASE, 1200);
  await evaluate('localStorage.clear(); sessionStorage.clear();');
  await go(BASE + '?reset=' + Date.now(), 1600);

  /* 1. 首页匿名访问 */
  await go(BASE + '#/');
  check('首页渲染大标题', (await text('.hero-word')) === '青蓝桥');
  check('首页有两个使用按钮', (await evaluate("document.querySelectorAll('.hero-cta a').length")) === 2);
  check('首页展示实例截图卡', (await evaluate("document.querySelectorAll('.shot').length")) === 3);
  check('首页展示知识库预览', (await evaluate("document.querySelectorAll('.kb-card').length")) === 3);
  const entries = await evaluate("[...document.querySelectorAll('.entry-card')].map(a=>a.getAttribute('href'))");
  check('三个入口指向正确', JSON.stringify(entries) === JSON.stringify(['#/student', '#/teacher', '#/square']), entries.join(','));

  /* 2. 首页按钮跳转 */
  await click('.hero-cta a[href="#/student"]');
  check('点「学生提问」进入学生区', (await hash()) === '#/student');
  check('未登录显示门禁', (await evaluate("!!document.querySelector('.gate-card')")));
  check('门禁文案提到师范生', (await text('.gate-card h2')).includes('师范生'));

  await go(BASE + '#/teacher');
  check('未登录进入教师区被拦', (await text('.gate-card h2')).includes('一线教师'));

  /* 3. 登录弹窗 */
  await click('.gate-card [data-act="login"]');
  check('点登录弹出模态框', (await evaluate("!document.getElementById('modal').hidden")));
  check('模态能切注册', (await click('.modal-tabs [data-act="authtab"][data-v="register"]')), '');
  check('注册表单出现角色选择', (await evaluate("!!document.getElementById('roleTeacher')")));
  await evaluate("document.querySelector('#modal').hidden = true");

  /* 4. 广场 → 详情 → 返回 */
  await go(BASE + '#/square');
  check('广场列出问题', (await evaluate("document.querySelectorAll('.qitem').length")) >= 3);
  await click('.qlist .qitem');
  check('点问题卡片进详情', (await hash()).startsWith('#/q/'));
  check('详情页有 AI 初答', (await evaluate("!!document.querySelector('.ai-card')")));
  await click('.nav a[data-nav="square"]');
  check('导航回广场', (await hash()) === '#/square');

  /* 5. 学生身份 */
  if (ST) {
    await go(BASE + '?token=' + ST + '#/student', 2200);
    check('学生可进入提问区', !(await evaluate("!!document.querySelector('.gate-card')")));
    check('提问表单存在', (await evaluate("!!document.getElementById('askTitle')")));
    await evaluate(`(() => {
      const t = document.getElementById('askTitle');
      t.value = '第一节课怎么让学生记住我的名字';
      t.dispatchEvent(new Event('input', { bubbles: true }));
      const b = document.getElementById('askBody');
      b.value = '下周开始实习，班里 42 个人，我想在第一节课就把名字和脸对上，有什么实际可行的办法？';
      b.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 1600));
    check('AI 实时试答有内容', (await text('#previewBody')).length > 30);
    await click('#submitAsk');
    await new Promise((r) => setTimeout(r, 2000));
    check('提交后跳到问题详情', (await hash()).startsWith('#/q/'), await hash());
    check('新问题带 AI 初答', (await evaluate("!!document.querySelector('.ai-card .md')")));

    await go(BASE + '?token=' + ST + '#/teacher', 2200);
    check('学生进教师区被拦', (await evaluate("!!document.querySelector('.gate-card')")));
    check('门禁给出切换入口', (await evaluate("!!document.querySelector('.gate-card .btn')")));
  } else {
    check('学生身份用例', false, '缺少 token');
  }

  /* 6. 教师身份 */
  if (TE) {
    await go(BASE + '?token=' + TE + '#/teacher', 2400);
    check('教师可进入回答区', !(await evaluate("!!document.querySelector('.gate-card')")));
    check('工作台列出待回答', (await evaluate("document.querySelectorAll('.qlist .qitem').length")) > 0);
    await click('.qlist .qitem');
    check('进入待精答问题', (await hash()).startsWith('#/q/'));
    check('教师看到作答框', (await evaluate("!!document.getElementById('answerBody')")));

    await go(BASE + '?token=' + TE + '#/student', 2200);
    check('教师进学生区被拦', (await evaluate("!!document.querySelector('.gate-card')")));
    check('提示当前是教师账号', (await text('.gate-card')).includes('一线教师'));

    await go(BASE + '?token=' + TE + '#/knowledge', 2200);
    check('教师可看知识库', (await evaluate("document.querySelectorAll('.kb-entry').length")) > 0);
  } else {
    check('教师身份用例', false, '缺少 token');
  }

  /* 7. 兼容旧地址 */
  await go(BASE + '#/ask');
  check('旧地址 #/ask 自动落到学生区', (await hash()) === '#/student', await hash());
  await go(BASE + '#/workbench');
  check('旧地址 #/workbench 自动落到教师区', (await hash()) === '#/teacher', await hash());

  console.log(results.join('\n'));
  const fail = results.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${results.length - fail}/${results.length} passed`);
  fs.writeFileSync('D:/WorkBuddy-Workspaces/2026-12-05-12-52-55/shots3/ui-test.txt', results.join('\n'));
  ws.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('ERR', e.message);
  process.exit(2);
});

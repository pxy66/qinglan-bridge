const { execFileSync } = require('child_process');

const PROXY = process.env.ONLINE_PROXY || '';
const BASE = 'https://qinglan-bridge.onrender.com';

function req(path, { method = 'GET', body, token } = {}) {
  const args = ['-s', '-m', '45', '-o', '-', '-w', '\n__STATUS__%{http_code}', '-X', method, BASE + path];
  if (PROXY) args.unshift('-x', PROXY);
  if (token) args.push('-H', 'Authorization: Bearer ' + token);
  if (body) args.push('-H', 'Content-Type: application/json', '-d', JSON.stringify(body));
  const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  let out = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      out = execFileSync('curl', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      if (out && out.includes('__STATUS__')) break;
    } catch (e) {}
    if (attempt < 3) nap(1500);
  }
  if (!out || !out.includes('__STATUS__')) return { status: 0, text: '', json: null };
  const i = out.lastIndexOf('__STATUS__');
  const status = Number(out.slice(i + 10).trim());
  const text = out.slice(0, i).trim();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status, text, json };
}

const checks = [];
function check(name, ok, detail = '') { checks.push({ name, ok, detail }); }

(async () => {
  const home = req('/');
  const asset = (home.text.match(/app\.js\?v=([0-9a-z]+)/) || [])[1];
  check('首页 200', home.status === 200, `status=${home.status}`);
  check('前端资源版本 20251208b', asset === '20251208b', `asset=${asset}`);
  check('首页三大场域入口（导航）', ['发起议题', '名师解惑', '教研广场', '知识图谱'].every(k => home.text.includes(k)));

  const js = req('/app.js');
  check('app.js 可加载', js.status === 200 && js.text.length > 10000, `bytes=${js.text.length}`);
  const homeCss = req('/home.css');
  check('home.css 可加载', homeCss.status === 200 && homeCss.text.length > 5000, `bytes=${homeCss.text.length}`);
  check('首页引用 home.css', home.text.includes('/home.css'));
  const css = req('/styles.css');
  check('styles.css 可加载', css.status === 200 && css.text.length > 5000, `bytes=${css.text.length}`);
  check('JS 内含新路由', js.text.includes('#/student') && js.text.includes('#/teacher'), '');
  check('首页三大场域在 JS 中', ['师范生端', '一线教师端', '教研广场端', '教研闭环'].every(k => js.text.includes(k)));
  check('JS 内不含旧首页函数 viewHowHeLearns', !js.text.includes('viewHowHeLearns'));
  check('首页为居中大字首屏', js.text.includes('hm-hero-center') && js.text.includes('hm-title-center'));
  check('首屏文案含教研理念', js.text.includes('以辩求真'));
  const font = req('/assets/fonts/msz_qing.woff2');
  check('毛笔字体资源可访问', font.status === 200 && font.text.length > 20000, `status=${font.status} bytes=${font.text.length}`);

  const health = req('/api/health');
  check('健康检查', health.status === 200 && health.json && health.json.ok === true, health.json ? `storage=${health.json.storage}` : '');

  const boot = req('/api/bootstrap');
  check('bootstrap 正常', boot.status === 200 && boot.json && boot.json.site && boot.json.site.name === '青蓝桥', boot.json ? `stats=${JSON.stringify(boot.json.stats)}` : '');

  const qs = req('/api/questions');
  const count = Array.isArray(qs.json) ? qs.json.length : (qs.json && (qs.json.items || qs.json.questions) ? (qs.json.items || qs.json.questions).length : 0);
  check('教研广场数据可读', qs.status === 200 && count > 0, `count=${count}`);

  const me401 = req('/api/me');
  check('未登录访问 /api/me 返回 401', me401.status === 401, `status=${me401.status}`);

  const login = req('/api/login', { method: 'POST', body: { name: '林晚照', password: '123456' } });
  const token = login.json && login.json.token;
  check('教师账号可登录', login.status === 200 && !!token, `status=${login.status}`);

  if (token) {
    const me = req('/api/me', { token });
    check('教师身份为 teacher', me.status === 200 && me.json && me.json.user && me.json.user.role === 'teacher', me.json && me.json.user ? `role=${me.json.user.role}` : '');

    const stu = req('/api/login', { method: 'POST', body: { name: '苏晓', password: '123456' } });
    const stuToken = stu.json && stu.json.token;
    const stuMe = stuToken ? req('/api/me', { token: stuToken }) : { json: null };
    check('学生身份为 student', !!(stuMe.json && stuMe.json.user && stuMe.json.user.role === 'student'), stuMe.json && stuMe.json.user ? `role=${stuMe.json.user.role}` : '');
  }

  const kn = req('/api/knowledge');
  const knCount = Array.isArray(kn.json) ? kn.json.length : (kn.json && (kn.json.items || kn.json.knowledge) ? (kn.json.items || kn.json.knowledge).length : 0);
  check('AI 知识图谱可读', kn.status === 200 && knCount > 0, `entries=${knCount}`);

  const failed = checks.filter(c => !c.ok);
  for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? '  (' + c.detail + ')' : ''}`);
  console.log(`\n${checks.length - failed.length}/${checks.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const store = require('./lib/store');
const remote = require('./lib/remote');

const PUBLIC_DIR = path.join(__dirname, 'public');
const START_PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function send(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1e6) reject(new Error('请求体过大'));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error('JSON 解析失败'));
      }
    });
    req.on('error', reject);
  });
}

function auth(req, url) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : url.searchParams.get('token');
  return store.userByToken(token);
}

function serveStatic(req, res, pathname) {
  let filePath = path.join(PUBLIC_DIR, pathname);
  if (pathname === '/' || !path.extname(pathname)) filePath = path.join(PUBLIC_DIR, 'index.html');
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(path.resolve(PUBLIC_DIR))) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(resolved, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    const ext = path.extname(resolved);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // 改完前端不用担心浏览器拿旧脚本：HTML 不缓存，静态资源每次回源校验
      'Cache-Control': ext === '.html' ? 'no-store' : 'no-cache, must-revalidate',
    });
    res.end(buf);
  });
}

/* ------------------------------ 路由 ------------------------------ */

async function api(req, res, url) {
  const { pathname } = url;
  const method = req.method;
  const me = auth(req, url);

  // 基础信息
  if (pathname === '/api/bootstrap' && method === 'GET') {
    return send(res, 200, {
      site: { name: '青蓝桥', tagline: '让师范生的每一个问题，都被一线教师的经验接住' },
      stats: store.stats(),
      me: store.publicUser(me),
      subjects: ['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '政治', '班主任', '通识'],
    });
  }

  if (pathname === '/api/stats' && method === 'GET') return send(res, 200, store.stats());

  // 云平台健康检查用；也给运维看一眼数据落在哪
  if (pathname === '/api/health' && method === 'GET') {
    const db = store.db || {};
    return send(res, 200, {
      ok: true,
      uptimeSeconds: Math.round(process.uptime()),
      questions: Array.isArray(db.questions) ? db.questions.length : 0,
      users: Array.isArray(db.users) ? db.users.length : 0,
      knowledge: Array.isArray(db.knowledge) ? db.knowledge.length : 0,
      storage: remote.enabled ? 'remote+file' : 'file',
      dataDir: process.env.DATA_DIR || 'default',
      aiMode: store.config.apiKey ? `llm:${store.config.model}` : 'local',
      version: process.env.APP_VERSION || '1.0.0',
    });
  }

  // 注册 / 登录
  if (pathname === '/api/register' && method === 'POST') {
    const b = await readBody(req);
    if (!b.name || String(b.name).trim().length < 2) return send(res, 400, { error: '昵称至少 2 个字' });
    if (!b.password || String(b.password).length < 6) return send(res, 400, { error: '密码至少 6 位' });
    if (store.findUserByName(b.name)) return send(res, 409, { error: '这个昵称已经被使用了' });
    const user = store.createUser(b);
    return send(res, 200, { token: store.issueToken(user.id), user: store.publicUser(user) });
  }

  if (pathname === '/api/login' && method === 'POST') {
    const b = await readBody(req);
    const user = store.findUserByName(b.name || '');
    if (!store.verify(user, b.password)) return send(res, 401, { error: '昵称或密码不正确' });
    return send(res, 200, { token: store.issueToken(user.id), user: store.publicUser(user) });
  }

  if (pathname === '/api/logout' && method === 'POST') {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) delete store.db.tokens[header.slice(7)];
    store.save();
    return send(res, 200, { ok: true });
  }

  if (pathname === '/api/me' && method === 'GET') {
    if (!me) return send(res, 401, { error: '请先登录' });
    const mine = store.db.questions
      .filter((q) => q.authorId === me.id)
      .map((q) => store.questionView(q));
    const answered = [];
    for (const q of store.db.questions) {
      for (const a of q.answers || []) {
        if (a.authorId === me.id) {
          answered.push({ questionId: q.id, questionTitle: q.title, at: a.createdAt, body: a.body, accepted: Boolean(a.accepted) });
        }
      }
    }
    return send(res, 200, { user: store.publicUser(me), questions: mine, answers: answered });
  }

  // 问题列表
  if (pathname === '/api/questions' && method === 'GET') {
    const subject = url.searchParams.get('subject');
    const q = url.searchParams.get('q');
    const status = url.searchParams.get('status');
    const sort = url.searchParams.get('sort') || 'latest';
    let list = store.db.questions.map((x) => store.questionView(x));
    if (subject && subject !== '全部') list = list.filter((x) => x.subject === subject);
    if (q) {
      const kw = q.toLowerCase();
      list = list.filter(
        (x) =>
          x.title.toLowerCase().includes(kw) ||
          (x.excerpt || '').toLowerCase().includes(kw) ||
          (x.tags || []).some((t) => t.toLowerCase().includes(kw))
      );
    }
    if (status === 'waiting') list = list.filter((x) => !x.teacherAnswered);
    if (status === 'answered') list = list.filter((x) => x.teacherAnswered);
    if (status === 'low-confidence') list = list.filter((x) => x.aiConfidence < 0.6);
    const sorters = {
      latest: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
      hot: (a, b) => b.views + b.votes * 8 + b.answerCount * 20 - (a.views + a.votes * 8 + a.answerCount * 20),
      waiting: (a, b) => Number(a.teacherAnswered) - Number(b.teacherAnswered) || a.aiConfidence - b.aiConfidence,
    };
    list.sort(sorters[sort] || sorters.latest);
    return send(res, 200, { items: list.slice(0, 100), total: list.length });
  }

  // 单题
  const qMatch = pathname.match(/^\/api\/questions\/([\w-]+)$/);
  if (qMatch && method === 'GET') {
    const q = store.db.questions.find((x) => x.id === qMatch[1]);
    if (!q) return send(res, 404, { error: '问题不存在' });
    q.views = (q.views || 0) + 1;
    store.save();
    return send(res, 200, store.questionView(q, { full: true }));
  }

  // 提问
  if (pathname === '/api/questions' && method === 'POST') {
    if (!me) return send(res, 401, { error: '请先登录后提问' });
    const b = await readBody(req);
    const title = String(b.title || '').trim();
    const body = String(b.body || '').trim();
    if (title.length < 6) return send(res, 400, { error: '问题标题至少 6 个字' });
    if (body.length < 10) return send(res, 400, { error: '请把问题描述得再具体一点（至少 10 个字）' });
    const question = {
      id: `q_${Date.now().toString(36)}`,
      title,
      body,
      subject: b.subject || '通识',
      tags: Array.isArray(b.tags) ? b.tags.slice(0, 5) : String(b.tags || '').split(/[,，\s]+/).filter(Boolean).slice(0, 5),
      authorId: me.id,
      createdAt: new Date().toISOString(),
      views: 0,
      votes: [],
      answers: [],
    };
    store.db.questions.push(question);
    store.db.events.push({
      id: `e_${Date.now().toString(36)}`,
      type: 'question',
      at: new Date().toISOString(),
      questionId: question.id,
      questionTitle: question.title,
      note: `${me.name} 提出了新问题`,
    });
    await store.generateAiAnswer(question);
    await store.saveNow();
    return send(res, 200, store.questionView(question, { full: true }));
  }

  // 回答（教师精答）
  const aMatch = pathname.match(/^\/api\/questions\/([\w-]+)\/answers$/);
  if (aMatch && method === 'POST') {
    if (!me) return send(res, 401, { error: '请先登录后回答' });
    const q = store.db.questions.find((x) => x.id === aMatch[1]);
    if (!q) return send(res, 404, { error: '问题不存在' });
    const b = await readBody(req);
    const body = String(b.body || '').trim();
    if (body.length < 20) return send(res, 400, { error: '回答至少 20 个字，越具体越有价值' });
    const ans = {
      id: `a_${Date.now().toString(36)}`,
      authorId: me.id,
      body,
      createdAt: new Date().toISOString(),
      votes: [],
      accepted: false,
    };
    q.answers = q.answers || [];
    q.answers.push(ans);
    if (q.aiAnswer && !q.aiAnswer.calibrated) {
      q.aiAnswer.calibrated = true;
      q.aiAnswer.calibratedBy = me.name;
    }
    // 关键一步：教师回答进入知识库，索引立即重建
    store.learn(q, ans);
    store.rebuildIndex();
    if (me.role === 'teacher') await store.generateAiAnswer(q, { silent: true });
    await store.saveNow();
    return send(res, 200, store.questionView(q, { full: true }));
  }

  // 采纳
  const acMatch = pathname.match(/^\/api\/questions\/([\w-]+)\/accept$/);
  if (acMatch && method === 'POST') {
    if (!me) return send(res, 401, { error: '请先登录' });
    const q = store.db.questions.find((x) => x.id === acMatch[1]);
    if (!q) return send(res, 404, { error: '问题不存在' });
    if (q.authorId !== me.id) return send(res, 403, { error: '只有提问者可以采纳答案' });
    const b = await readBody(req);
    for (const a of q.answers || []) a.accepted = a.id === b.answerId;
    // 采纳会被 AI 视为更可信的经验，检索时加权
    for (const k of store.db.knowledge) {
      if (k.questionId !== q.id) continue;
      const ans = (q.answers || []).find((x) => x.id === k.answerId);
      k.accepted = Boolean(ans && ans.accepted);
    }
    store.rebuildIndex();
    store.save();
    return send(res, 200, store.questionView(q, { full: true }));
  }

  // 投票
  const vMatch = pathname.match(/^\/api\/questions\/([\w-]+)\/vote$/);
  if (vMatch && method === 'POST') {
    if (!me) return send(res, 401, { error: '请先登录' });
    const q = store.db.questions.find((x) => x.id === vMatch[1]);
    if (!q) return send(res, 404, { error: '问题不存在' });
    q.votes = q.votes || [];
    const i = q.votes.indexOf(me.id);
    if (i >= 0) q.votes.splice(i, 1);
    else q.votes.push(me.id);
    store.save();
    return send(res, 200, { votes: q.votes.length, voted: i < 0 });
  }

  const avMatch = pathname.match(/^\/api\/questions\/([\w-]+)\/answers\/([\w-]+)\/vote$/);
  if (avMatch && method === 'POST') {
    if (!me) return send(res, 401, { error: '请先登录' });
    const q = store.db.questions.find((x) => x.id === avMatch[1]);
    const a = q && (q.answers || []).find((x) => x.id === avMatch[2]);
    if (!a) return send(res, 404, { error: '回答不存在' });
    a.votes = a.votes || [];
    const i = a.votes.indexOf(me.id);
    if (i >= 0) a.votes.splice(i, 1);
    else a.votes.push(me.id);
    store.save();
    return send(res, 200, { votes: a.votes.length, voted: i < 0 });
  }

  // AI 试答（提问页实时预览，不落库）
  if (pathname === '/api/ai/preview' && method === 'POST') {
    const b = await readBody(req);
    const title = String(b.title || '').trim();
    if (title.length < 4) return send(res, 400, { error: '再多写几个字，我就能找到相似经验了' });
    const fake = { id: 'preview', title, body: b.body || '', subject: b.subject || '通识' };
    const hits = store.index.search(`${title} ${title} ${b.body || ''}`, { limit: 4, minSim: 0.1 });
    const { answer } = require('./lib/ai');
    const res2 = await answer(fake, store.index, store.config);
    return send(res, 200, {
      confidence: Number(res2.confidence.toFixed(3)),
      confidenceLabel: res2.confidenceLabel,
      relevant: hits.map((h) => ({ id: h.entry.questionId, title: h.entry.title, teacher: h.entry.teacherName, sim: Number(h.sim.toFixed(3)) })),
      text: res2.text,
      provider: res2.provider,
    });
  }

  // 用最新知识重新回答
  const rlMatch = pathname.match(/^\/api\/questions\/([\w-]+)\/relearn$/);
  if (rlMatch && method === 'POST') {
    const q = store.db.questions.find((x) => x.id === rlMatch[1]);
    if (!q) return send(res, 404, { error: '问题不存在' });
    const before = q.aiAnswer ? { ...q.aiAnswer } : null;
    const next = await store.generateAiAnswer(q);
    if (before) {
      q.aiAnswer.history = [before, ...(before.history || [])].slice(0, 3).map((h) => ({
        text: h.text,
        confidence: h.confidence,
        createdAt: h.createdAt,
      }));
      await store.saveNow();
    }
    return send(res, 200, { aiAnswer: q.aiAnswer });
  }

  // 知识库
  if (pathname === '/api/knowledge' && method === 'GET') {
    const kw = (url.searchParams.get('q') || '').toLowerCase();
    const subject = url.searchParams.get('subject');
    let items = store.db.knowledge.slice().reverse();
    if (subject && subject !== '全部') items = items.filter((k) => k.subject === subject);
    if (kw) items = items.filter((k) => `${k.title} ${k.body} ${k.teacherName}`.toLowerCase().includes(kw));
    return send(res, 200, {
      total: items.length,
      items: items.slice(0, 60).map((k) => ({
        id: k.id,
        questionId: k.questionId,
        title: k.title,
        body: k.body,
        subject: k.subject,
        teacherName: k.teacherName,
        school: k.school,
        uses: k.uses || 0,
        createdAt: k.createdAt,
      })),
    });
  }

  // 动态
  if (pathname === '/api/activity' && method === 'GET') {
    return send(res, 200, { items: store.db.events.slice(-40).reverse() });
  }

  return send(res, 404, { error: '接口不存在' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    return res.end();
  }
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, decodeURIComponent(url.pathname));
  } catch (err) {
    console.error('[error]', err);
    if (!res.headersSent) send(res, 500, { error: err.message || '服务器内部错误' });
    else res.end();
  }
});

function listen(port, attempt = 0) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < 10) {
      listen(port + 1, attempt + 1);
    } else {
      console.error(err);
      process.exit(1);
    }
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`青蓝桥已启动：http://0.0.0.0:${port}`);
    console.log(`AI 模式：${store.config.apiKey ? `大模型 ${store.config.model}` : '本地知识引擎'}`);
  });
}

store.init().then(() => listen(START_PORT));

// 云平台发 SIGTERM 时要先把数据写完，否则最后一次改动会丢
let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[shutdown] 收到 ${signal}，正在保存数据…`);
  try {
    await store.saveNow();
  } catch (e) {
    console.error('[shutdown] 保存失败', e.message);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

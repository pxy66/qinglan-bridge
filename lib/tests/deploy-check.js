'use strict';

/**
 * 云端部署形态自检：模拟 Render/Fly 那种"用 PORT + DATA_DIR 启动"的方式，
 * 验证 1) 能起 2) 健康检查通 3) SIGTERM 会落盘 4) 重启后数据还在（不会重新播种）。
 *
 * 用法：node lib/tests/deploy-check.js
 */

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const NODE = process.execPath;
const ROOT = path.join(__dirname, '..', '..');
const PORT = 4199;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qlb-deploy-'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealthy(timeoutMs = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return await r.json();
    } catch (e) {
      /* 还没起来 */
    }
    await sleep(300);
  }
  throw new Error('服务未在超时时间内就绪');
}

function start() {
  const p = spawn(NODE, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR, NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  p.stdout.on('data', (d) => process.stdout.write('  │ ' + d.toString().trim() + '\n'));
  p.stderr.on('data', (d) => process.stdout.write('  ! ' + d.toString().trim() + '\n'));
  return p;
}

function stop(p) {
  return new Promise((resolve) => {
    p.on('exit', (code, sig) => resolve({ code, sig }));
    p.kill('SIGTERM');
    setTimeout(() => p.kill('SIGKILL'), 6000);
  });
}

function ok(cond, msg) {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) process.exitCode = 1;
}

(async () => {
  console.log(`数据目录（模拟云端临时盘）：${DATA_DIR}\n`);

  console.log('① 首次启动');
  let proc = start();
  const h1 = await waitHealthy();
  ok(h1.ok === true, '健康检查返回 ok');
  ok(h1.storage === 'file', `存储模式为 file（未配 Supabase）`);
  ok(h1.questions === 6, `自动播种 6 个示例问题（实际 ${h1.questions}）`);

  // 注册一个用户并提问，模拟真实使用
  const name = `云端测试${Date.now().toString().slice(-5)}`;
  const reg = await (
    await fetch(`${BASE}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, password: '123456', role: 'student' }),
    })
  ).json();
  ok(Boolean(reg.token), '注册成功');
  const q = await (
    await fetch(`${BASE}/api/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.token}` },
      body: JSON.stringify({ title: '云端部署后提问是否会被保存', body: '验证重启后数据是否还在，这条应该活过来。', subject: '通识', tags: '部署验证' }),
    })
  ).json();
  ok(Boolean(q.id) && Boolean(q.aiAnswer), '提问成功且 AI 立即作答');

  console.log('\n② 发送 SIGTERM（模拟云平台重启）');
  const r1 = await stop(proc);
  ok(r1.code === 0 || r1.sig === 'SIGTERM', `进程优雅退出（code=${r1.code}, sig=${r1.sig}）`);

  console.log('\n③ 用同一 DATA_DIR 重启');
  proc = start();
  const h2 = await waitHealthy();
  ok(h2.questions === 7, `数据还在：7 个问题（实际 ${h2.questions}）`);
  const list = await (await fetch(`${BASE}/api/questions`)).json();
  ok(list.items.some((i) => i.id === q.id), '刚才提的问题仍可访问');
  await stop(proc);

  console.log('\n④ 清空目录（模拟免费主机丢盘）');
  fs.rmSync(path.join(DATA_DIR, 'db.json'), { force: true });
  proc = start();
  const h3 = await waitHealthy();
  ok(h3.questions === 6, `回到初始演示数据（实际 ${h3.questions}）—— 这正是要接 Supabase 的原因`);
  await stop(proc);

  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  console.log(`\n${process.exitCode ? '有失败项' : '全部通过'}：云端启动 / 健康检查 / 优雅退出 / 数据落盘`);
})();

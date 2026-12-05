// 调试用：从种子数据里取一个账号换取 token（不在命令行里出现凭据）
const { buildSeed } = require('./seed');

const role = process.argv[2] || 'teacher';
const users = buildSeed().users || [];
const u = users.find((x) => x.role === role) || users[0];
if (!u) {
  console.error('no user');
  process.exit(1);
}

fetch('http://127.0.0.1:4173/api/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: u.name, password: u.password }),
})
  .then((r) => r.json())
  .then((d) => {
    if (!d.token) {
      console.error('login failed', JSON.stringify(d));
      process.exit(1);
    }
    process.stdout.write(d.token);
  });

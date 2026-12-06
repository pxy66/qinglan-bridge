const { execFileSync } = require('child_process');

const PROXY = 'http://127.0.0.1:7897';
const BASE = 'https://qinglan-bridge.onrender.com';

function curl(path) {
  try {
    return execFileSync('curl', ['-s', '-m', '40', '-x', PROXY, BASE + path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    return '';
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  const rounds = Number(process.argv[2] || 8);
  for (let i = 1; i <= rounds; i++) {
    const html = curl('/');
    const m = html.match(/app\.js\?v=([0-9a-z]+)/);
    const health = curl('/api/health');
    let up = '';
    try { up = JSON.parse(health).uptimeSeconds; } catch {}
    const navHits = ['学生提问', '教师回答', '问答广场'].filter(k => html.includes(k));
    console.log(`[${i}] bytes=${html.length} asset=${m ? m[1] : 'none'} uptime=${up || '?'} nav=${navHits.join('/') || 'none'} homecss=${html.includes('home.css')}`);
    if (m && m[1] === (process.env.ASSET_VER || '20251206f') && html.includes('home.css')) {
      console.log('RESULT: NEW VERSION IS LIVE');
      process.exit(0);
    }
    if (i < rounds) await sleep(20000);
  }
  console.log('RESULT: STILL OLD');
})();

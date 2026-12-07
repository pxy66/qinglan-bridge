'use strict';
/* 青蓝桥 · 前端（原生 JS，无依赖） */

const state = {
  token: localStorage.getItem('ql_token') || '',
  me: null,
  stats: null,
  subjects: [],
  filters: { subject: '全部', status: 'all', sort: 'latest', q: '' },
  kb: { subject: '全部', q: '' },
  wb: { tab: 'todo' },
  previewTimer: null,
};

/* ------------------------------ 工具 ------------------------------ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function timeAgo(iso) {
  if (!iso) return '';
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 60) return '刚刚';
  if (d < 3600) return `${Math.floor(d / 60)} 分钟前`;
  if (d < 86400) return `${Math.floor(d / 3600)} 小时前`;
  if (d < 86400 * 30) return `${Math.floor(d / 86400)} 天前`;
  return new Date(iso).toLocaleDateString('zh-CN');
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2600);
}

/** 极简 markdown：加粗、列表、引用、段落 */
function md(text) {
  const src = esc(text || '');
  const lines = src.split('\n');
  const out = [];
  let listType = null;
  let quote = [];

  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>');
  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };
  const flushQuote = () => {
    if (quote.length) {
      out.push(`<blockquote><p>${quote.map(inline).join('<br>')}</p></blockquote>`);
      quote = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeList();
      flushQuote();
      continue;
    }
    if (line.startsWith('&gt;')) {
      closeList();
      quote.push(line.replace(/^&gt;\s*/, ''));
      continue;
    }
    flushQuote();
    const ol = line.match(/^(\d+)\.\s+(.*)$/);
    const ul = line.match(/^[-*]\s+(.*)$/);
    if (ol) {
      if (listType !== 'ol') {
        closeList();
        out.push('<ol>');
        listType = 'ol';
      }
      out.push(`<li>${inline(ol[2])}</li>`);
    } else if (ul) {
      if (listType !== 'ul') {
        closeList();
        out.push('<ul>');
        listType = 'ul';
      }
      out.push(`<li>${inline(ul[1])}</li>`);
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  flushQuote();
  return out.join('');
}

const SUBJECT_HUE = { 语文: 8, 数学: 212, 英语: 268, 物理: 190, 化学: 150, 生物: 100, 历史: 32, 地理: 175, 政治: 340, 班主任: 20, 通识: 220 };

function subjectPill(s) {
  const hue = SUBJECT_HUE[s] != null ? SUBJECT_HUE[s] : 220;
  return `<span class="pill pill-line"><i style="width:6px;height:6px;border-radius:50%;background:hsl(${hue} 62% 52%)"></i>${esc(s || '通识')}</span>`;
}

function avatar(user, extra = '') {
  const role = user?.role === 'teacher' ? 'teacher' : 'student';
  const name = user?.name || '匿名';
  return `<div class="avatar ${role} ${extra}">${esc(name.slice(0, 1))}</div>`;
}

function confBar(v) {
  const pct = Math.round((v || 0) * 100);
  return `<span class="conf"><span class="bar"><i style="width:${pct}%"></i></span>${pct}%</span>`;
}

function roleName(u) {
  if (!u) return '';
  if (u.role === 'teacher') return `${u.title || '教师'}${u.years ? ` · 教龄 ${u.years} 年` : ''}`;
  return u.school || '师范生';
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.token) {
      state.token = '';
      state.me = null;
      localStorage.removeItem('ql_token');
    }
    throw new Error(data.error || '请求失败');
  }
  return data;
}

/* ------------------------------ 顶栏 ------------------------------ */
function renderTopbar() {
  const right = $('#topbarRight');
  if (state.me) {
    right.innerHTML = `
      <a class="user-chip" href="#/me">
        ${avatar(state.me)}
        <span style="display:flex;flex-direction:column;line-height:1.25">
          <strong style="font-size:12.5px">${esc(state.me.name)}</strong>
          <small>${esc(state.me.role === 'teacher' ? '一线教师' : '师范生')}</small>
        </span>
      </a>
      <button class="btn btn-ghost btn-sm" data-act="logout">退出</button>`;
  } else {
    right.innerHTML = `
      <button class="btn btn-ghost btn-sm" data-act="login">登录</button>
      <button class="btn btn-sm" data-act="register">加入青蓝桥</button>`;
  }
  const active = (location.hash || '#/').split('/')[1] || 'home';
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === (active === '' ? 'home' : active)));
}

/* ------------------------------ 首页（暗色落地页） ------------------------------ */
function cut(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

/* 首页轮播用的三组问答：与知识库里的示例经验保持同一套说法 */
const HOME_QA = [
  {
    tag: '语文 · 教学实习',
    q: '第一次上台讲课，声音发抖，怎么才能稳一点？',
    ai: '知识库里还没有同类经验，只能给一个通用思路：把前五分钟拆成不用临场想的固定动作，音量比平时放大一档。发抖在低音量下最明显。',
    conf: 22,
    a: '我第一年也抖。提前十分钟到教室，站到讲台上把课件翻一遍，让身体先熟悉那个位置；开场三分钟写成固定动作——点名、报课题、写板书标题。声音抖的时候不要压，放大一档反而听不出来。',
    by: '林晚照 · 杭州市第二中学',
  },
  {
    tag: '数学 · 课堂导入',
    q: '一节 45 分钟的数学新课，导入怎么设计才不像"老师编的"？',
    ai: '可以从学生作业里的错题挑一道，把它改成一个暂时算不出来的问题。真实错误比虚构情境更有力量，但要注意控制在 3 分钟以内。',
    conf: 64,
    a: '我一般不用情境故事，直接从错题里挑一道。讲无理数那次，先让学生量正方形对角线，量出来的数和算出来的对不上，缺口就有了。导入超过五分钟就会挤掉练习，这条我吃过亏。',
    by: '陈立 · 南京市第九中学',
  },
  {
    tag: '通识 · 课堂应变',
    q: '学生突然问了一个我不会的问题，当场怎么接？',
    ai: '被问住的时候，把问题变成一个具体的承诺，比勉强解释更稳妥。可以说明需要查证，约好下节课开头回答。',
    conf: 58,
    a: '我常说的一句是："这个问题问得好，我需要查一下准确的说法，下节课开头用三分钟回答你。"然后一定记得回答。我有一次忘了，那个学生记了半个学期。',
    by: '王砚青 · 成都市第七中学',
  },
];

function homeKbCard(k) {
  return `<a class="hm-kb" href="#/q/${k.questionId}">
    <div class="hm-kb-top">
      <span class="hm-kb-sub">${esc(k.subject || '通识')}</span>
      <span class="hm-kb-use">知识复用 ${Number(k.uses || 0)} 次</span>
    </div>
    <h4>${esc(cut(k.title, 26))}</h4>
    <p>${esc(cut(k.body, 96))}</p>
    <span class="hm-kb-by">${esc(k.teacherName || '一线教师')}${k.school ? ` · ${esc(k.school)}` : ''}</span>
  </a>`;
}

async function viewHome() {
  const s = state.stats || {};
  let topKb = [];
  try {
    const b = await api('/api/knowledge');
    topKb = (b.items || []).slice(0, 3);
  } catch (e) {}

  const subjects = ['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '政治', '班主任', '通识'];
  const marquee = subjects.concat(['课堂导入', '作业设计', '单元教学', '磨课', '课例研究', '班级管理']);
  const strip = marquee.map((m) => `<span>${m}</span><i>·</i>`).join('');

  const qaSlides = HOME_QA.map(
    (item, i) => `<article class="qa-slide${i === 0 ? ' on' : ''}" data-i="${i}">
        <div class="qa-tag">${item.tag}</div>
        <h4>${esc(item.q)}</h4>
        <div class="qa-ai">
          <div class="qa-ai-head"><span class="qa-badge">AI</span><b>初步推演</b><em>置信度 ${item.conf}%</em></div>
          <p>${esc(item.ai)}</p>
        </div>
        <div class="qa-tea"><span class="qa-ava">师</span><div><b>${esc(item.by)}</b><p>${esc(item.a)}</p></div></div>
      </article>`
  ).join('');

  const qTotal = Number(s.questions || 0);
  const qAnswered = Number(s.answeredQuestions || 0);

  return `
  <div class="hm">
    <section class="hm-hero">
      <div class="hm-hero-wash" aria-hidden="true"></div>
      <div class="hm-hero-inner">
        <div class="hm-hero-grid">
          <div class="hm-hero-copy">
            <p class="hm-eyebrow" data-reveal><i class="hm-live"></i>AI 赋能教研共同体</p>
            <h1 class="hm-title" data-reveal style="--d:.06s">聚焦课堂真实困境，<br /><span class="hm-serif-inline">共研教学破局策略</span></h1>
            <p class="hm-lead" data-reveal style="--d:.12s">拒绝空泛提问。请将学段、进度、已尝试的教学干预及学生真实反馈结构化呈现，AI 与名师将基于精准情境为您提供定制化解答。</p>
            <div class="hm-cta" data-reveal style="--d:.16s">
              <a class="hm-btn hm-btn-solid" href="#/student">发起教研<span>→</span></a>
              <a class="hm-btn hm-btn-line" href="#/teacher">名师解惑</a>
            </div>
            <p class="hm-alt" data-reveal style="--d:.2s">无需登录，也可先到 <a href="#/square">教研广场</a> 或 <a href="#/knowledge">知识图谱</a> 旁听观摩</p>
          </div>

          <aside class="hm-flow" data-reveal style="--d:.1s">
            <div class="hm-flow-head"><span>教研闭环</span><em>三步流转</em></div>
            <ol class="hm-flow-list">
              <li>
                <span class="hm-flow-n">01</span>
                <div>
                  <h4>结构化提问</h4>
                  <p>提供真实课堂情境与教学干预细节，触发 AI 初步推理。</p>
                </div>
              </li>
              <li>
                <span class="hm-flow-n">02</span>
                <div>
                  <h4>实践性真知</h4>
                  <p>名师提炼破局的关键动作与话术，提供实战经验支点。</p>
                </div>
              </li>
              <li>
                <span class="hm-flow-n">03</span>
                <div>
                  <h4>生成式沉淀</h4>
                  <p>经验被拆解为可复用的知识图谱，赋能下一次相似情境的教研。</p>
                </div>
              </li>
            </ol>
          </aside>
        </div>
      </div>

      <div class="hm-marquee" id="marquee">
        <div class="hm-marquee-track">${strip}${strip}</div>
      </div>
    </section>

    <section class="hm-section hm-analytics" data-reveal>
      <div class="hm-board-head"><span>平台实时教研看板</span><em>随平台动态更新</em></div>
      <div class="hm-stats">
        <div class="hm-stat">
          <b data-count="${qTotal}">0</b>
          <span>项公开教研议题</span>
        </div>
        <div class="hm-stat">
          <b><i data-count="${qAnswered}">0</i><em>/${qTotal}</em></b>
          <span>已有名师精答</span>
        </div>
        <div class="hm-stat">
          <b><i data-count="${Number(s.avgConfidence || 0)}">0</i><em>%</em></b>
          <span>AI 推演置信度均值</span>
        </div>
        <div class="hm-stat">
          <b><i data-count="${Number(s.reused || 0)}">0</i><em>次</em></b>
          <span>经验复用次数</span>
        </div>
      </div>
    </section>

    <section class="hm-section hm-entries">
      <div class="hm-sec-head" data-reveal>
        <h2>三大协同场域，<span class="hm-serif-inline">构筑教研闭环</span></h2>
        <p>按身份进入对应工作台，无需登录即可浏览全站公开教研对话。</p>
      </div>

      <div class="hm-entry-grid">
        <article class="hm-entry" data-reveal style="--d:.04s">
          <div class="hm-entry-top"><span>01 / 学生端</span><em>需师范生账号</em></div>
          <h3>直击课堂真问题</h3>
          <p>描述真实教学情境，记录初步尝试。问题越具体，AI 的初版推演与名师的实战回应就越精准。</p>
          <div class="hm-entry-visual" id="qaBlock">${qaSlides}
            <div class="qa-dots">${HOME_QA.map((_, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</div>
          </div>
          <a class="hm-entry-go" href="#/student">进入师范生工作台 <span>→</span></a>
        </article>

        <article class="hm-entry hm-entry-key" data-reveal style="--d:.1s">
          <div class="hm-entry-top"><span>02 / 教师端</span><em>需一线教师账号</em></div>
          <h3>共享实践性智慧</h3>
          <p>工作台优先推送 AI 置信度低或待解决的议题。请教师聚焦具体教学动作与应对策略，您的经验将被系统收录入云端教研库。</p>
          <div class="hm-entry-visual hm-chart">
            <div class="hm-chart-head"><span>教师补充后，同类议题的置信度</span><em>示意</em></div>
            <svg viewBox="0 0 300 150" class="hm-chart-svg" aria-hidden="true">
              <defs>
                <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#ffffff" stop-opacity=".28"/>
                  <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
                </linearGradient>
                <clipPath id="chartReveal"><rect x="0" y="0" width="0" height="150"/></clipPath>
              </defs>
              <g class="chart-axis" stroke="rgba(255,255,255,.10)" stroke-width="1">
                <line x1="20" y1="120" x2="290" y2="120"/>
                <line x1="20" y1="85" x2="290" y2="85"/>
                <line x1="20" y1="50" x2="290" y2="50"/>
              </g>
              <g clip-path="url(#chartReveal)">
                <path class="chart-area" d="M 30 112 L 90 104 L 150 82 L 210 56 L 275 26 L 275 120 L 30 120 Z" fill="url(#areaFill)"/>
                <path class="chart-line" d="M 30 112 L 90 104 L 150 82 L 210 56 L 275 26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <g class="chart-dot" fill="#fff">
                  <circle cx="30" cy="112" r="3"/><circle cx="90" cy="104" r="3"/>
                  <circle cx="150" cy="82" r="3"/><circle cx="210" cy="56" r="3"/>
                  <circle cx="275" cy="26" r="3.6"/>
                </g>
              </g>
            </svg>
            <div class="hm-chart-foot"><span>第 1 次提问</span><span>同类议题第 5 次</span></div>
          </div>
          <a class="hm-entry-go" href="#/teacher">进入一线教师工作台 <span>→</span></a>
        </article>

        <article class="hm-entry" data-reveal style="--d:.16s">
          <div class="hm-entry-top"><span>03 / 广场端</span><em>无需登录</em></div>
          <h3>观摩教研共同体</h3>
          <p>汇聚全站教研对话，完整呈现 AI 初答、名师补充及置信度演化过程。支持按学科标签精准检索，无需登录即可旁听。</p>
          <div class="hm-entry-visual hm-tree">
            <svg viewBox="0 0 300 160" class="hm-tree-svg" aria-hidden="true">
              <g fill="none" stroke="rgba(18,24,32,.17)" stroke-width="1.2">
                <path d="M180 44 C180 73,105 73,105 102"/>
                <path d="M180 44 C180 73,150 73,150 102"/>
                <path d="M180 44 C180 73,215 73,215 102"/>
                <path d="M105 102 C105 122,70 122,70 140"/>
                <path d="M105 102 C105 122,120 122,120 140"/>
                <path d="M215 102 C215 122,230 122,230 140"/>
                <path d="M215 102 C215 122,265 122,265 140"/>
              </g>
              <g fill="rgba(18,24,32,.62)" font-size="8" text-anchor="middle" font-family="inherit">
                <text x="180" y="38">议题</text>
                <text x="105" y="97">学科</text><text x="150" y="97">学段</text><text x="215" y="97">场景</text>
                <text x="70" y="152">语文</text><text x="120" y="152">数学</text><text x="230" y="152">备课</text><text x="265" y="152">班级</text>
              </g>
              <g fill="#14181d">
                <circle r="2.6"><animateMotion dur="3.4s" repeatCount="indefinite" path="M180 44 C180 73,105 73,105 102"/></circle>
                <circle r="2.2" opacity=".8"><animateMotion dur="4.2s" begin=".6s" repeatCount="indefinite" path="M180 44 C180 73,150 73,150 102"/></circle>
                <circle r="2.4"><animateMotion dur="3.8s" begin="1.2s" repeatCount="indefinite" path="M180 44 C180 73,215 73,215 102"/></circle>
                <circle r="1.9" opacity=".7"><animateMotion dur="4.6s" begin=".3s" repeatCount="indefinite" path="M105 102 C105 122,70 122,70 140"/></circle>
                <circle r="1.9" opacity=".7"><animateMotion dur="4.1s" begin="1.6s" repeatCount="indefinite" path="M215 102 C215 122,265 122,265 140"/></circle>
              </g>
            </svg>
            <p class="hm-tree-note">一条回答被拆成学科、学段、场景，按需要检索</p>
          </div>
          <a class="hm-entry-go" href="#/square">进入教研广场 <span>→</span></a>
        </article>
      </div>
    </section>

    <section class="hm-section hm-kbsec">
      <div class="hm-sec-head hm-sec-head-row" data-reveal>
        <div>
          <h2>AI 知识图谱</h2>
          <p>一线名师的结构化智慧沉淀。每一条解答都将转化为可检索、可复用的教研知识节点。</p>
        </div>
        <a class="hm-btn hm-btn-line hm-btn-sm" href="#/knowledge">全部 ${Number(s.knowledge || 0)} 条 →</a>
      </div>
      <div class="hm-kb-grid">
        ${topKb.length ? topKb.map(homeKbCard).join('') : '<div class="hm-kb-empty">知识图谱还是空的。等第一条名师解答，它就会出现。</div>'}
      </div>
    </section>

    <section class="hm-final">
      <div class="hm-final-glow"></div>
      <h2 data-reveal>你的每一次发问，<br /><span class="hm-serif-inline">都在拓宽教研共同体的边界</span></h2>
      <p data-reveal style="--d:.06s">无需等待平台完善，即刻提问即可触发 AI 协同推演。名师的每一次解答，都将成为下一个相似情境的破局之光。</p>
      <div class="hm-cta hm-cta-center" data-reveal style="--d:.1s">
        <a class="hm-btn hm-btn-solid" href="#/student">抛出议题<span>→</span></a>
        <a class="hm-btn hm-btn-line" href="#/teacher">传授经验</a>
      </div>
      <div class="hm-final-foot">
        <span>青蓝桥 · 跨越理论与实践的鸿沟，构建师范生教研成长共同体。</span>
        <span><a href="#/about">关于我们</a> · <a href="#/about">教研机制</a> · <a href="#/about">隐私声明</a></span>
      </div>
    </section>
  </div>`;
}

/* ------------------------------ 首页动效 ------------------------------ */
const homeFX = { raf: 0, timer: 0, io2: null, obs: [], move: null, leave: null, canvas: 0, safety: 0 };

function unmountHome() {
  cancelAnimationFrame(homeFX.raf);
  clearInterval(homeFX.timer);
  if (homeFX.io2) homeFX.io2.disconnect();
  homeFX.obs.forEach((o) => o.disconnect());
  clearTimeout(homeFX.safety);
  cancelAnimationFrame(homeFX.canvas);
  const hero = document.querySelector('.hm-hero');
  if (hero && homeFX.move) hero.removeEventListener('mousemove', homeFX.move);
  if (hero && homeFX.leave) hero.removeEventListener('mouseleave', homeFX.leave);
  homeFX.raf = homeFX.timer = homeFX.canvas = 0;
  homeFX.obs = [];
  homeFX.io2 = homeFX.move = homeFX.leave = null;
}

function mountHome() {
  unmountHome();
  const root = document.querySelector('.hm');
  if (!root) return;

  /* 进入视口渐显 */
  const reveal = (nodes) => {
    if (!('IntersectionObserver' in window)) return nodes.forEach((n) => n.classList.add('in'));
    homeFX.io2 = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add('in');
            homeFX.io2.unobserve(en.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: '0px 0px -8% 0px' }
    );
    nodes.forEach((n) => homeFX.io2.observe(n));
  };
  reveal(Array.from(root.querySelectorAll('[data-reveal]')));
  homeFX.safety = setTimeout(() => {
    root.querySelectorAll('[data-reveal]:not(.in)').forEach((el) => {
      if (el.getBoundingClientRect().top < window.innerHeight * 0.98) el.classList.add('in');
    });
  }, 2600);

  /* 数字滚动 + 进度条 + 图表揭示 */
  const animate = (el) => {
    const target = Number(el.dataset.count || 0);
    const dur = 1200;
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(target * e));
      if (p < 1) homeFX.raf = requestAnimationFrame(step);
    };
    homeFX.raf = requestAnimationFrame(step);
  };

  const chartClip = root.querySelector('#chartReveal rect');
  const revealChart = () => {
    if (!chartClip) return;
    const dur = 1400;
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      chartClip.setAttribute('width', String(Math.round(320 * e)));
      if (p < 1) homeFX.raf = requestAnimationFrame(step);
    };
    homeFX.raf = requestAnimationFrame(step);
  };

  const analytics = root.querySelector('.hm-analytics');
  const entries = root.querySelector('.hm-entries');
  const charts = root.querySelector('.hm-chart');

  const once = (el, fn) => {
    if (!el || !('IntersectionObserver' in window)) return fn();
    const ob = new IntersectionObserver(
      (list) => {
        if (list.some((en) => en.isIntersecting)) {
          fn();
          ob.disconnect();
        }
      },
      { threshold: 0.24 }
    );
    ob.observe(el);
    homeFX.obs.push(ob);
  };

  once(analytics, () => {
    root.querySelectorAll('[data-count]').forEach(animate);
    root.querySelectorAll('.hm-track i').forEach((bar, i) => {
      setTimeout(() => {
        bar.style.width = `${Math.max(4, Number(bar.dataset.w || 0))}%`;
      }, 120 * i);
    });
  });
  once(charts, revealChart);

  /* 3D 倾斜：先有一个初始倾角，900ms 后跟随鼠标 */
  const card = root.querySelector('#storyCard');
  const hero = root.querySelector('.hm-hero');
  if (card && hero) {
    let tx = -6, ty = 10, cx = -6, cy = 10, idle = true, running = false;
    const apply = () => {
      card.style.transform = `rotateX(${cx.toFixed(2)}deg) rotateY(${cy.toFixed(2)}deg) translateZ(0)`;
    };
    apply();
    setTimeout(() => { idle = false; }, 900);

    const loop = () => {
      cx += (tx - cx) * 0.08;
      cy += (ty - cy) * 0.08;
      apply();
      if (Math.abs(tx - cx) > 0.01 || Math.abs(ty - cy) > 0.01) {
        homeFX.canvas = requestAnimationFrame(loop);
      } else {
        running = false;
      }
    };
    const kick = () => {
      if (!running) {
        running = true;
        homeFX.canvas = requestAnimationFrame(loop);
      }
    };

    homeFX.move = (e) => {
      if (idle) return;
      const r = hero.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      tx = -py * 14;
      ty = px * 20;
      kick();
    };
    homeFX.leave = () => {
      tx = -6;
      ty = 10;
      kick();
    };
    hero.addEventListener('mousemove', homeFX.move);
    hero.addEventListener('mouseleave', homeFX.leave);
  }

  /* 问答轮播：4000ms 一轮 */
  const qa = root.querySelector('#qaBlock');
  if (qa) {
    const slides = Array.from(qa.querySelectorAll('.qa-slide'));
    const dots = Array.from(qa.querySelectorAll('.qa-dots i'));
    let i = 0;
    homeFX.timer = setInterval(() => {
      if (!document.body.contains(slides[0])) return clearInterval(homeFX.timer);
      slides[i].classList.remove('on');
      dots[i] && dots[i].classList.remove('on');
      i = (i + 1) % slides.length;
      slides[i].classList.add('on');
      dots[i] && dots[i].classList.add('on');
    }, 4000);
  }

  /* 背景光带 */
  const cv = root.querySelector('#heroAura');
  if (cv) {
    const ctx = cv.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = 0, h = 0;
    const resize = () => {
      w = cv.clientWidth;
      h = cv.clientHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const onResize = () => resize();
    window.addEventListener('resize', onResize);

    const lines = Array.from({ length: 7 }, (_, k) => ({
      y: 0.24 + k * 0.1,
      amp: 10 + Math.random() * 26,
      sp: 0.00016 + Math.random() * 0.00022,
      ph: Math.random() * Math.PI * 2,
      a: 0.05 + Math.random() * 0.12,
    }));

    let t = 0;
    const draw = () => {
      if (!document.body.contains(cv)) {
        window.removeEventListener('resize', onResize);
        return;
      }
      t += 16;
      ctx.clearRect(0, 0, w, h);
      lines.forEach((L) => {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) {
          const y = h * L.y + Math.sin(x * 0.006 + t * L.sp * 16 + L.ph) * L.amp;
          x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, `rgba(120,220,255,0)`);
        grad.addColorStop(0.35, `rgba(120,220,255,${L.a})`);
        grad.addColorStop(0.62, `rgba(180,255,225,${L.a * 0.9})`);
        grad.addColorStop(1, `rgba(255,255,255,0)`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1;
        ctx.stroke();
      });
      homeFX.canvas = requestAnimationFrame(draw);
    };
    homeFX.canvas = requestAnimationFrame(draw);
  }
}

/* ------------------------------ 问答广场 ------------------------------ */
async function viewSquare() {
  const qs = new URLSearchParams({ subject: state.filters.subject, sort: state.filters.sort });
  if (state.filters.q) qs.set('q', state.filters.q);
  if (state.filters.status !== 'all') qs.set('status', state.filters.status);
  const [{ items }, activity] = await Promise.all([api(`/api/questions?${qs}`), api('/api/activity')]);
  const s = state.stats;

  const tabs = [
    ['all', '全部议题'],
    ['waiting', '待解决'],
    ['answered', '已精答'],
  ];

  const listHtml = items.length
    ? items
        .map(
          (q) => `
      <a class="qitem" href="#/q/${q.id}">
        <div class="qitem-top">
          ${subjectPill(q.subject)}
          ${q.accepted ? '<span class="pill pill-ok">已解决</span>' : ''}
          ${q.teacherAnswered ? `<span class="pill pill-teacher">${q.answerCount} 位名师已答</span>` : '<span class="pill pill-wait">待教师回答</span>'}
          ${(q.tags || []).slice(0, 2).map((t) => `<span class="pill pill-line">#${esc(t)}</span>`).join('')}
        </div>
        <h3>${esc(q.title)}</h3>
        <p class="excerpt">${esc(q.excerpt || q.aiPreview)}</p>
        <div class="qitem-meta">
          <span>${esc(q.author.name)}</span>
          <i class="dot"></i>
          <span>${timeAgo(q.createdAt)}</span>
          <i class="dot"></i>
          <span>${q.views} 次浏览</span>
          <i class="dot"></i>
          <span class="ai-mini">AI 推演置信度 <span class="bar"><i style="width:${Math.round(q.aiConfidence * 100)}%"></i></span> ${Math.round(q.aiConfidence * 100)}%</span>
          <i class="dot"></i>
          <span>AI 已关联 ${q.learnedCount} 条经验</span>
        </div>
      </a>`
        )
        .join('')
    : `<div class="empty"><strong>没有匹配的议题</strong>换个筛选条件，或者去发起第一个议题。</div>`;

  return `
  <div class="page-head">
    <div>
      <h2>教研广场</h2>
      <p>汇聚全站真实教学议题。透明化展示 AI 初答、名师实战经验及置信度演化过程，无需登录即可观摩旁听。</p>
    </div>
    <div class="row" style="gap:8px">
      <a class="btn btn-ghost btn-sm" href="#/student">发起议题</a>
      <a class="btn btn-sm" href="#/teacher">名师解惑</a>
    </div>
  </div>

  <div class="grid-2">
    <div>
      <div class="filterbar">
        <div class="tabs" data-group="status">
          ${tabs.map(([k, label]) => `<button data-act="status" data-v="${k}" class="${state.filters.status === k ? 'on' : ''}">${label}</button>`).join('')}
        </div>
        <select data-act="subject" style="width:auto;height:32px;padding:0 10px;font-size:12.5px">
          ${['全部', ...state.subjects].map((x) => `<option ${state.filters.subject === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}
        </select>
        <div class="tabs">
          <button data-act="sort" data-v="latest" class="${state.filters.sort === 'latest' ? 'on' : ''}">最新</button>
          <button data-act="sort" data-v="hot" class="${state.filters.sort === 'hot' ? 'on' : ''}">最热</button>
        </div>
        <div class="search"><input type="text" id="searchInput" placeholder="搜索教研议题、标签…" value="${esc(state.filters.q)}" /></div>
      </div>
      <div class="card qlist">${listHtml}</div>
    </div>

    <aside class="stack">
      <div class="card aside-card">
        <h4>实时教研动态</h4>
        <div class="timeline">
          ${
            activity.items.length
              ? activity.items
                  .slice(0, 7)
                  .map((e) => `<div class="tl-item"><b>${esc(e.note || '')}</b><time>${timeAgo(e.at)}</time></div>`)
                  .join('')
              : '<div class="muted small">暂无动态</div>'
          }
        </div>
      </div>
      <div class="card aside-card">
        <h4>知识图谱学科分布</h4>
        ${
          Object.keys(s.bySubject || {}).length
            ? Object.entries(s.bySubject)
                .sort((a, b) => b[1] - a[1])
                .map(
                  ([k, v]) => `<div class="row between" style="font-size:12.5px;padding:5px 0">
                    <span>${subjectPill(k)}</span>
                    <b style="font-weight:600;color:var(--ink-2)">${v} 条</b></div>`
                )
                .join('')
            : '<div class="muted small">还没有教研经验入库</div>'
        }
        <a class="btn btn-soft btn-sm btn-block" style="margin-top:12px" href="#/knowledge">查看知识图谱</a>
      </div>
      <div class="card aside-card">
        <h4>当前 AI 引擎</h4>
        <p class="small muted" style="line-height:1.7">系统运行中：${esc(s.provider)}<br/>平均推演置信度 ${s.avgConfidence}%</p>
      </div>
    </aside>
  </div>`;
}

/* ------------------------------ 身份门禁 ------------------------------ */
function roleGate(role, label) {
  if (state.me && state.me.role === role) return '';
  const isOther = Boolean(state.me);
  const isTeacher = role === 'teacher';
  const roleText = isTeacher ? '一线教师' : '师范生';
  const otherHref = isTeacher ? '#/student' : '#/teacher';
  const otherLabel = isTeacher ? '发起议题' : '名师解惑';
  const tag = isTeacher ? '教师场域 · 一线名师通道' : '学生场域 · 师范生专属通道';
  const desc = isTeacher
    ? '此工作台面向一线教师开放。系统将优先为您推送“AI 置信度较低”或“待解决”的真实教学议题。您的实战经验将被沉淀入云端知识图谱，赋能未来教研。'
    : '此场域仅面向师范生开放。提交真实教学困惑，AI 将即时生成初步推演，一线名师随后提供实战经验补充，助您构建批判性教研思维。';
  return `
  <div class="gate">
    <div class="gate-card">
      <span class="gate-tag">${esc(tag)}</span>
      <h2>${isOther ? '这个区域需要换一个身份' : `请使用${roleText}${isTeacher ? '' : '专属'}账号登录`}</h2>
      <p>${desc}</p>
      ${
        isOther
          ? `<p class="muted small" style="margin-top:8px">您当前登录的是「${state.me.role === 'teacher' ? '一线教师' : '师范生'}」账号（${esc(state.me.name)}）。</p>`
          : ''
      }
      <div class="row">
        ${
          isOther
            ? `<a class="btn" href="${otherHref}">前往${otherLabel}</a><button class="btn btn-ghost" data-act="logout">切换账号</button>`
            : isTeacher
              ? `<button class="btn" data-act="login">登 录</button><button class="btn btn-ghost" data-act="register-teacher">注册教师账号</button>`
              : `<button class="btn" data-act="login">登 录</button><button class="btn btn-ghost" data-act="register">注册师范生账号</button>`
        }
      </div>
      <p class="gate-foot">无需登录，您亦可直接前往 <a href="#/square">教研广场</a> 或 <a href="#/knowledge">知识图谱</a> 进行观摩。</p>
    </div>
  </div>`;
}

/* ------------------------------ 问题详情 ------------------------------ */
async function viewQuestion(id) {
  const q = await api(`/api/questions/${id}`);
  const isAuthor = state.me && state.me.id === q.author.id;
  const isTeacher = state.me && state.me.role === 'teacher';

  const answersHtml = q.answers.length
    ? q.answers
        .map(
          (a) => `
      <article class="card answer ${a.accepted ? 'accepted' : ''}">
        <div class="answer-head">
          ${avatar(a.author)}
          <div class="who">
            <strong>${esc(a.author.name)} ${a.accepted ? '<span class="pill pill-ok" style="margin-left:6px">提问者采纳</span>' : ''}</strong>
            <span>${esc(a.author.role === 'teacher' ? `${a.author.title || '教师'} · ${a.author.school || ''}` : a.author.school || '师范生')}</span>
          </div>
          <span class="pill ${a.author.role === 'teacher' ? 'pill-teacher' : 'pill-student'}" style="margin-left:auto">${a.author.role === 'teacher' ? '一线教师' : '师范生'}</span>
        </div>
        <div class="answer-body">${esc(a.body)}</div>
        <div class="answer-foot">
          <button class="vote" data-act="vote-a" data-q="${q.id}" data-a="${a.id}">👍 有用 ${a.votes ? `<span>${a.votes}</span>` : ''}</button>
          ${isAuthor && !a.accepted ? `<button class="btn btn-soft btn-sm" data-act="accept" data-q="${q.id}" data-a="${a.id}">采纳这条回答</button>` : ''}
          <span class="muted small" style="margin-left:auto">${timeAgo(a.createdAt)}</span>
        </div>
      </article>`
        )
        .join('')
    : `<div class="card empty"><strong>还没有名师回应</strong>AI 的初步推演已经在上面了，欢迎一线教师补充实战经验。</div>`;

  const ai = q.aiAnswer;
  const aiHtml = ai
    ? `
    <section class="ai-card">
      <div class="ai-head">
        <div class="avatar ai">AI</div>
        <div class="t">AI 初答 <span>· ${esc(ai.model)} · ${timeAgo(ai.createdAt)}</span></div>
        <span class="pill pill-ai">置信度 ${esc(ai.confidenceLabel)}</span>
        ${ai.selfSources > 0 ? '<span class="pill pill-ok">已吸收本题名师解答</span>' : ''}
        ${confBar(ai.confidence)}
      </div>
      <div class="md">${md(ai.text)}</div>
      ${
        ai.sources && ai.sources.length
          ? `<div class="sources">${(() => {
              const seen = new Set();
              return ai.sources
                .filter((s) => {
                  const key = `${s.title}-${s.teacher}`;
                  if (seen.has(key)) return false;
                  seen.add(key);
                  return true;
                })
                .map(
                  (s) => `<a class="source-chip" href="#/q/${s.questionId}">📎 ${esc(s.teacher || '教师')}：《${esc(s.title)}》</a>`
                )
                .join('');
            })()}</div>`
          : ''
      }
      <div class="ai-tools">
        ${q.learnedCount > 0 ? `<button class="btn btn-ghost btn-sm" data-act="relearn" data-q="${q.id}">↻ 用最新知识重新回答</button>` : '<span class="muted small">名师回应后，这里会出现「用最新知识重新回答」</span>'}
        <span class="muted small" style="margin-left:auto">
          ${ai.calibrated ? `已由 ${esc(ai.calibratedBy || '教师')} 校准 · ` : ''}本题已沉淀 ${q.learnedCount} 条教师经验
        </span>
      </div>
    </section>`
    : `<div class="card empty">AI 初答生成中…</div>`;

  const editorHtml = isTeacher
    ? `<div class="card editor">
        <div class="card-head"><h3>写下你的一线做法</h3><span class="pill pill-teacher">教师精答</span></div>
        <p class="muted small" style="margin-bottom:12px">具体一点：你当时怎么做的、效果如何、有什么坑。你的回答会沉淀进 AI 知识图谱，被复用到同类议题上。</p>
        <textarea id="answerBody" placeholder="例：先说结论…… 具体做法有三条：第一……"></textarea>
        <div class="row between" style="margin-top:12px">
          <span class="muted small">回答后 AI 会立即学习这条经验</span>
          <button class="btn" id="submitAnswer">提交回答</button>
        </div>
      </div>`
    : `<div class="card editor">
        <div class="row between wrap">
          <div>
            <strong style="font-size:13.5px">${state.me ? '教师账号可以在这里精答' : '登录后可以参与回答'}</strong>
            <p class="muted small" style="margin-top:2px">${state.me ? '你当前是师范生身份。切换到一线教师账号即可作答。' : '浏览不需要登录，提问与回答需要账号。'}</p>
          </div>
          <button class="btn btn-soft btn-sm" data-act="${state.me ? 'switch-teacher' : 'login'}">${state.me ? '切换教师账号' : '登录'}</button>
        </div>
      </div>`;

  return `
  <div class="grid-2">
    <div>
      <article class="card qhead">
        <div class="row wrap" style="gap:8px;margin-bottom:10px">
          ${subjectPill(q.subject)}
          ${(q.tags || []).map((t) => `<span class="pill pill-line">#${esc(t)}</span>`).join('')}
          ${q.teacherAnswered ? `<span class="pill pill-teacher">已有教师精答</span>` : '<span class="pill pill-wait">等待教师回答</span>'}
        </div>
        <h1>${esc(q.title)}</h1>
        <div class="qbody">${esc(q.body)}</div>
        <div class="qhead-meta">
          <div class="author">${avatar(q.author)}<div><strong>${esc(q.author.name)}</strong><br/><span>${esc(roleName(q.author))}</span></div></div>
          <span>·</span><span>${timeAgo(q.createdAt)}</span>
          <span>·</span><span>${q.views} 次浏览</span>
          <span>·</span><span>${q.votes} 人觉得值得回答</span>
          <button class="vote" style="margin-left:auto" data-act="vote-q" data-q="${q.id}">👍 我也想知道</button>
        </div>
      </article>

      <div style="height:16px"></div>
      ${aiHtml}

      <div class="answers-head">
        <h2>一线教师的回答</h2>
        <span class="pill pill-line">${q.answers.length} 条</span>
      </div>
      ${answersHtml}
      <div style="height:16px"></div>
      ${editorHtml}
    </div>

    <aside class="stack">
      <div class="card aside-card">
        <h4>🔎 相似问题</h4>
        ${
          q.similar && q.similar.length
            ? q.similar
                .map(
                  (s) => `<a class="sim-item" href="#/q/${s.id}"><strong>${esc(s.title)}</strong><span>${esc(s.subject)} · 来自 ${esc(s.teacher)} 的经验</span></a>`
                )
                .join('')
            : '<div class="muted small">暂无相似议题，这会成为知识图谱里的新节点。</div>'
        }
      </div>
      <div class="card aside-card">
        <h4>🧠 这道题沉淀了什么</h4>
        ${
          q.knowledge.length
            ? q.knowledge
                .map(
                  (k) => `<div class="kb-item"><b>${esc(k.teacherName)}</b> 的经验已入库<br/><span class="muted">被 AI 复用 ${k.uses || 0} 次 · ${timeAgo(k.createdAt)}</span></div>`
                )
                .join('')
            : '<div class="muted small">名师回应后，经验会即时入库。</div>'
        }
      </div>
      ${
        ai && ai.history && ai.history.length
          ? `<div class="card aside-card"><h4>🕘 AI 回答版本</h4>${ai.history
              .map(
                (h, i) => `<div class="kb-item"><b>第 ${ai.history.length - i} 版</b> · 置信度 ${Math.round(h.confidence * 100)}%<br/><span class="muted">${timeAgo(h.createdAt)}</span></div>`
              )
              .join('')}<div class="muted small" style="margin-top:6px">每次教师补充回答后，AI 都会重新组织这一题的答案。</div></div>`
          : ''
      }
    </aside>
  </div>`;
}

/* ------------------------------ 提问页 ------------------------------ */
async function viewStudent() {
  const gate = roleGate('student', '发起议题');
  if (gate) return gate;
  const me = await api('/api/me').catch(() => ({ questions: [] }));
  const form = await askFormView();
  return `
  <div class="page-head">
    <div>
      <h2>发起议题</h2>
      <p>描述真实教学情境与已尝试的做法，AI 即时生成初步推演；名师随后补充实战经验。议题与回应全站公开。</p>
    </div>
    <div class="row" style="gap:8px">
      <a class="btn btn-ghost btn-sm" href="#/square">前往教研广场</a>
    </div>
  </div>` + form + studentMine(me);
}

function studentMine(me) {
  const qs = me.questions || [];
  return `
  <div class="page-head" style="margin-top:34px;margin-bottom:12px">
    <div>
      <h2 style="font-size:17px">我的议题</h2>
      <p>${qs.length ? '点进去看 AI 初答与名师精答，可以采纳其中一条。' : '还没有发起过议题。'}</p>
    </div>
  </div>
  <div class="card qlist">
    ${
      qs.length
        ? qs
            .map(
              (q) => `<a class="qitem" href="#/q/${q.id}">
                <div class="qitem-top">${subjectPill(q.subject)}${q.teacherAnswered ? '<span class="pill pill-teacher">已获精答</span>' : '<span class="pill pill-wait">等待回答</span>'}${q.accepted ? '<span class="pill pill-ok">已采纳</span>' : ''}</div>
                <h3 style="font-size:15px">${esc(q.title)}</h3>
                <div class="qitem-meta"><span>${timeAgo(q.createdAt)}</span><i class="dot"></i><span>${q.answerCount} 条教师回答</span><i class="dot"></i><span>${q.views} 次浏览</span></div>
              </a>`
            )
            .join('')
        : '<div class="empty"><strong>还没有议题</strong>上面写一个，AI 会马上给出初步推演。</div>'
    }
  </div>`;
}

async function askFormView() {
  const d = state.askDraft || {};
  const notice = state.me
    ? `<span class="muted small">提交后 AI 会立即作答，问题与回答对所有人公开</span>`
    : `<span class="muted small">可以先写、先看 AI 试答；发布需要登录</span>`;
  return `
  ${state.me ? '' : `<div class="card card-pad" style="margin-bottom:16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:linear-gradient(90deg,#f7f9ff,#fff);border-color:#dde4fb">
      <strong style="font-size:13.5px">先试试 AI 会怎么答</strong>
      <span class="muted small" style="flex:1;min-width:220px">写下标题，右侧会实时检索平台上的教师经验。发布前登录即可，草稿会保留。</span>
      <button class="btn btn-sm" data-act="login">登录 / 注册</button>
    </div>`}
  <div class="grid-2">
    <div class="card card-pad">
      <div class="section-title"><h2>提出你的问题</h2></div>
      <p class="muted small" style="margin-bottom:18px">写清楚：发生了什么、你已经试过什么、卡在哪一步。教师越容易看懂，回答越具体。</p>
      <div class="field">
        <label>一句话说清你的困惑 *</label>
        <input type="text" id="askTitle" maxlength="80" placeholder="例：第一次上台讲课，紧张到声音发抖，怎么破？" value="${esc(d.title || '')}" />
      </div>
      <div class="form-row">
        <div class="field">
          <label>学科 / 场景</label>
          <select id="askSubject">${state.subjects
            .map((s) => `<option ${d.subject === s ? 'selected' : ''}>${esc(s)}</option>`)
            .join('')}</select>
        </div>
        <div class="field">
          <label>标签（用逗号分隔，最多 5 个）</label>
          <input type="text" id="askTags" placeholder="教学实习, 课堂表达" value="${esc(d.tags || '')}" />
        </div>
      </div>
      <div class="field">
        <label>详细描述 *</label>
        <textarea id="askBody" style="min-height:150px" placeholder="把场景写具体：学段、班级情况、你当时怎么做的、结果怎样。">${esc(d.body || '')}</textarea>
      </div>
      <div class="row between" style="margin-top:6px">
        ${notice}
        <button class="btn" id="submitAsk">${state.me ? '提交并让 AI 先答' : '登录后发布'}</button>
      </div>
    </div>

    <aside class="stack" style="position:sticky;top:88px">
      <div class="ai-card" id="previewCard">
        <div class="ai-head">
          <div class="avatar ai">AI</div>
          <div class="t">AI 实时试答 <span>· 边写边看</span></div>
        </div>
        <div class="md" id="previewBody">
          <p class="muted">写下标题后，我会在这里检索平台已有的教师经验，让你先看到大致方向。</p>
        </div>
        <div id="previewSources"></div>
      </div>
      <div class="card aside-card">
        <h4>💡 提问小技巧</h4>
        <ul class="small muted" style="padding-left:18px;line-height:1.8;margin:0">
          <li>带上学科和学段（如"初二数学"）</li>
          <li>写清你已经试过的做法</li>
          <li>一次只问一个问题</li>
          <li>回答者的经验要结合自己班级调整</li>
        </ul>
      </div>
    </aside>
  </div>`;
}

function bindAsk() {
  const title = $('#askTitle');
  if (!title) return;
  const run = async () => {
    const t = title.value.trim();
    if (t.length < 4) return;
    try {
      const r = await api('/api/ai/preview', {
        method: 'POST',
        body: { title: t, body: $('#askBody')?.value || '', subject: $('#askSubject')?.value || '通识' },
      });
      const body = $('#previewBody');
      if (body) body.innerHTML = md(r.text);
      const src = $('#previewSources');
      if (src) {
        src.innerHTML =
          r.relevant && r.relevant.length
            ? `<div class="sources">${r.relevant
                .map((s) => `<a class="source-chip" href="#/q/${s.id}">📎 ${esc(s.teacher)}：《${esc(s.title)}》</a>`)
                .join('')}</div>`
            : `<p class="small muted" style="margin-top:10px">暂时没有相似经验——你的议题会成为知识图谱里的新节点。</p>`;
      }
      const head = $('#previewCard .ai-head');
      if (head) {
        const old = head.querySelector('.pill');
        if (old) old.remove();
        head.insertAdjacentHTML('beforeend', `<span class="pill pill-ai">置信度 ${esc(r.confidenceLabel)}</span>`);
      }
    } catch (e) {
      /* 输入过程中忽略 */
    }
  };
  title.addEventListener('input', () => {
    clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(run, 650);
  });

  $('#submitAsk').addEventListener('click', async () => {
    const t = title.value.trim();
    const body = $('#askBody').value.trim();
    state.askDraft = { title: t, body, subject: $('#askSubject').value, tags: $('#askTags').value };
    if (!state.me) {
      toast('草稿已保存，登录后点一次发布就行');
      return openAuth('login');
    }
    if (t.length < 6) return toast('标题至少 6 个字');
    if (body.length < 10) return toast('描述再具体一点');
    const btn = $('#submitAsk');
    btn.disabled = true;
    btn.textContent = 'AI 正在作答…';
    try {
      const q = await api('/api/questions', {
        method: 'POST',
        body: { title: t, body, subject: $('#askSubject').value, tags: $('#askTags').value },
      });
      state.askDraft = null;
      toast('已发布，AI 初答已生成');
      location.hash = `#/q/${q.id}`;
    } catch (e) {
      toast(e.message);
      btn.disabled = false;
      btn.textContent = '提交并让 AI 先答';
    }
  });
}

/** 登录成功后，如果刚才是"写完问题点了发布"，自动把草稿发出去 */
function resumeAskDraft() {
  const d = state.askDraft;
  if (!d || !location.hash.startsWith('#/student')) return;
  if (String(d.title || '').trim().length < 6 || String(d.body || '').trim().length < 10) return;
  const btn = $('#submitAsk');
  if (btn) btn.click();
}

/* ------------------------------ 教师工作台 ------------------------------ */
async function viewWorkbench() {
  const gate = roleGate('teacher', '名师解惑');
  if (gate) return gate;
  if (!state.me) {
    return `<div class="card empty" style="padding:60px 20px">
      <strong>工作台需要登录</strong>
      <p class="small" style="margin:6px 0 18px">一线教师登录后，可以优先看到 AI 答不准的问题——那些最需要人来回答。</p>
      <div class="row" style="justify-content:center"><button class="btn" data-act="login">登录</button></div>
    </div>`;
  }
  const all = await api('/api/questions?sort=waiting');
  const me = await api('/api/me');
  const isTeacher = state.me.role === 'teacher';
  const todo = all.items.filter((q) => !q.teacherAnswered);
  const lowConf = all.items.filter((q) => q.aiConfidence < 0.6 && q.teacherAnswered === false);

  const todoHtml = todo.length
    ? todo
        .slice(0, 12)
        .map(
          (q) => `
      <a class="qitem" href="#/q/${q.id}">
        <div class="qitem-top">
          ${subjectPill(q.subject)}
          <span class="pill ${q.aiConfidence < 0.5 ? 'pill-wait' : 'pill-ai'}">AI 置信度 ${Math.round(q.aiConfidence * 100)}%</span>
          ${q.learnedCount === 0 ? '<span class="pill pill-line">AI 无相关经验</span>' : `<span class="pill pill-line">可复用 ${q.learnedCount} 条经验</span>`}
        </div>
        <h3>${esc(q.title)}</h3>
        <p class="excerpt">${esc(q.excerpt)}</p>
        <div class="qitem-meta"><span>${esc(q.author.name)}</span><i class="dot"></i><span>${timeAgo(q.createdAt)}</span><i class="dot"></i><span>${q.views} 次浏览</span><span class="pill pill-teacher" style="margin-left:auto">去精答 →</span></div>
      </a>`
        )
        .join('')
    : `<div class="empty"><strong>暂时没有待精答的议题</strong>所有问题都已有教师参与，辛苦了。</div>`;

  const myAnswersHtml = me.answers.length
    ? me.answers
        .map(
          (a) => `<div class="qitem" style="cursor:default">
            <div class="qitem-top"><span class="pill pill-line">${timeAgo(a.at)}</span>${a.accepted ? '<span class="pill pill-ok">被采纳</span>' : ''}</div>
            <a href="#/q/${a.questionId}"><h3 style="font-size:14.5px">${esc(a.questionTitle)}</h3></a>
            <p class="excerpt">${esc(a.body)}</p>
          </div>`
        )
        .join('')
    : `<div class="empty"><strong>你还没有回应过议题</strong>从左边挑一个 AI 也答不准的问题试试。</div>`;

  const myQuestionsHtml = me.questions.length
    ? me.questions
        .map(
          (q) => `<a class="qitem" href="#/q/${q.id}">
            <div class="qitem-top">${subjectPill(q.subject)}${q.teacherAnswered ? '<span class="pill pill-teacher">已获精答</span>' : '<span class="pill pill-wait">等待回答</span>'}</div>
            <h3 style="font-size:14.5px">${esc(q.title)}</h3>
            <div class="qitem-meta"><span>${timeAgo(q.createdAt)}</span><i class="dot"></i><span>${q.answerCount} 条回答</span><i class="dot"></i><span>${q.views} 次浏览</span></div>
          </a>`
        )
        .join('')
    : `<div class="empty"><strong>还没有提过问题</strong><a href="#/student" style="color:var(--brand)">去发起议题 →</a></div>`;

  const tab = state.wb.tab;
  return `
  <div class="section-title"><h2>${isTeacher ? '名师解惑' : '我的工作台'}</h2><span class="count">${isTeacher ? '优先处理 AI 置信度低的议题，经验将沉淀入知识图谱' : '看看你发起的议题被回应得怎么样'}</span></div>
  <div class="stat-grid" style="margin-bottom:18px">
    <div class="stat-cell"><b>${isTeacher ? todo.length : me.questions.length}</b><span>${isTeacher ? '待你精答' : '我的议题'}</span></div>
    <div class="stat-cell"><b>${isTeacher ? lowConf.length : me.questions.filter((q) => q.teacherAnswered).length}</b><span>${isTeacher ? 'AI 低置信度' : '已获名师精答'}</span></div>
    <div class="stat-cell"><b>${me.answers.length}</b><span>${isTeacher ? '我贡献的经验' : '我参与的回应'}</span></div>
    <div class="stat-cell"><b>${state.stats.reused}</b><span>全站经验复用次数</span></div>
  </div>
  <div class="filterbar">
    <div class="tabs">
      ${isTeacher ? `<button data-act="wbtab" data-v="todo" class="${tab === 'todo' ? 'on' : ''}">待精答议题</button>` : ''}
      <button data-act="wbtab" data-v="mine" class="${tab === 'mine' || !isTeacher ? 'on' : ''}">${isTeacher ? '我的回答' : '我的议题'}</button>
    </div>
  </div>
  <div class="card qlist">${isTeacher && tab === 'todo' ? todoHtml : isTeacher ? myAnswersHtml : myQuestionsHtml}</div>`;
}

/* ------------------------------ 知识库 ------------------------------ */
async function viewKnowledge() {
  const qs = new URLSearchParams();
  if (state.kb.q) qs.set('q', state.kb.q);
  if (state.kb.subject !== '全部') qs.set('subject', state.kb.subject);
  const data = await api(`/api/knowledge?${qs}`);
  const s = state.stats;
  return `
  <div class="section-title"><h2>AI 知识图谱</h2><span class="count">一线名师的结构化智慧沉淀，每一条解答都是可检索、可复用的教研知识节点</span></div>
  <div class="stat-grid" style="margin-bottom:18px">
    <div class="stat-cell"><b>${s.knowledge}</b><span>条教研经验已入库</span></div>
    <div class="stat-cell"><b>${s.teacherAnswers}</b><span>条一线教师解答</span></div>
    <div class="stat-cell"><b>${s.reused}</b><span>知识图谱复用次数</span></div>
    <div class="stat-cell"><b>${s.avgConfidence}%</b><span>平均推演置信度</span></div>
  </div>
  <div class="filterbar">
    <select data-act="kbsubject" style="width:auto;height:32px;padding:0 10px;font-size:12.5px">
      ${['全部', ...state.subjects].map((x) => `<option ${state.kb.subject === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}
    </select>
    <div class="search"><input type="text" id="kbSearch" placeholder="搜索经验内容、教师…" value="${esc(state.kb.q)}" /></div>
  </div>
  ${
    data.items.length
      ? data.items
          .map(
            (k) => `<article class="card kb-entry">
              <div class="row between wrap" style="gap:8px">
                <a href="#/q/${k.questionId}"><h3>《${esc(k.title)}》</h3></a>
                <div class="row" style="gap:6px">
                  ${subjectPill(k.subject)}
                  <span class="pill pill-ai">知识复用 ${k.uses} 次</span>
                </div>
              </div>
              <p class="body">${esc(k.body)}</p>
              <div class="kb-meta">
                <span>✍️ ${esc(k.teacherName)}${k.school ? ` · ${esc(k.school)}` : ''}</span>
                <span>·</span><span>${timeAgo(k.createdAt)}</span>
                <a href="#/q/${k.questionId}" style="margin-left:auto;color:var(--brand)">溯源教研议题 →</a>
              </div>
            </article>`
          )
          .join('')
      : `<div class="card empty"><strong>知识图谱还是空的</strong>名师回应后，经验会自动沉淀到这里。</div>`
  }`;
}

/* ------------------------------ 说明页 ------------------------------ */
function viewAbout() {
  return `
  <div class="grid-2">
    <article class="card card-pad prose">
      <h2>为什么做这件事</h2>
      <p>师范生在课堂上第一次遇到"学生不交作业""讲课超时""被问住了"，往往没人可问：课本给不了细节，同学也没经验，网上搜到的答案是通用的。而一线教师手里握着大量<span class="hl">具体的、可执行的做法</span>——这些经验存在他们的脑子里，带不走、传不开、也会随着退休而消失。</p>
      <p>青蓝桥要做的，是给这两端修一座桥，并且让桥面自己会变宽。</p>

      <h2>闭环是怎么跑的</h2>
      <ol style="padding-left:20px">
        <li><b>提问即得答。</b>师范生提交问题后，平台会立刻用已有的教师经验检索、整合出一条初答——不等、不空转。查不到经验时，它会给出拆解框架，并明确告诉你"这个问题还没有教师回答过"。</li>
        <li><b>教师精答。</b>一线教师看到问题（工作台里优先展示 AI 置信度低的问题），写下自己的做法、踩过的坑、注意事项。</li>
        <li><b>沉淀成知识。</b>每条教师回答会被单独索引，带上学科、标签、作者与来源问题，进入知识图谱，页面公开可见。</li>
        <li><b>下一次更准。</b>再有师范生问相似问题时，检索直接命中这些经验，AI 会引用"某位教师是这么做的"，并标注来源。同类问题越多，命中越稳。</li>
      </ol>
      <p>点问题页上的"用最新知识重新回答"，可以看到 AI 在同一道题上的答案如何被新经验改写——这就是学习发生的证据。</p>

      <h2>AI 真的在"学习"吗</h2>
      <p>这里的"学习"不是重新训练模型，而是<span class="hl">可检索经验库 + 检索增强生成</span>：</p>
      <ul>
        <li>教师每写一条回答，就多一条高质量的语料，并即时进入图谱索引；</li>
        <li>新问题到来时，系统先在知识图谱里找最相近的经验（按学科、标签、关键词与语义相近度排序），再让 AI 基于这些经验作答；</li>
        <li>每条回答都标注来源教师与原问题，可追溯、可纠错——比"模型记住了"更可控。</li>
      </ul>
      <p>这种方式的好处是透明：你能看到 AI 依据了哪几条经验。当经验不足时，它会老实说"置信度偏低"，把问题交给教师。</p>

      <h2>接入大模型</h2>
      <p>当前引擎会在两种模式下工作：未配置大模型时使用内置的本地知识引擎；在 <code>data/config.json</code> 里填入任意 OpenAI 兼容接口的 <code>apiKey</code> 与 <code>baseUrl</code>（如 DeepSeek、通义、智谱），就会切换成"大模型 + 教师经验库"模式，回答更自然，但依据依旧只来自平台上的教师回答。</p>

      <h2>关于公开与署名</h2>
      <p>所有问题与回答默认公开、无需登录即可阅读，方便被更多人受益。每条经验都保留作者与学校信息；提问者可以采纳最有用的一条回答。如果某条经验后来被证明不适用，教师可以补充新的做法，AI 会同时保留并权衡多个来源。</p>
    </article>
    <aside class="stack">
      <div class="card aside-card">
        <h4>一句话版本</h4>
        <p class="small" style="line-height:1.8;color:var(--ink-2)">提出议题 → AI 推演 → 名师解惑 → 经验入库 → 下一次更准。</p>
      </div>
      <div class="card aside-card">
        <h4>三种角色</h4>
        <div class="kb-item"><b>师范生</b>：提问、看 AI 初答、采纳教师答案</div>
        <div class="kb-item"><b>一线教师</b>：精答、补充、被 AI 学习</div>
        <div class="kb-item"><b>AI 助教</b>：即时初答、标出置信度与来源</div>
      </div>
      <div class="card aside-card">
        <h4>现在就开始</h4>
        <p class="small muted" style="line-height:1.8;margin-bottom:12px">不用等平台攒够经验——你现在提出的议题，就是知识图谱的第一个节点。</p>
        <a class="btn btn-sm btn-block" href="#/student" style="margin-bottom:8px">发起一个议题，看 AI 怎么推演</a>
        <a class="btn btn-ghost btn-sm btn-block" href="#/teacher">我是教师，去解惑</a>
      </div>
      <div class="card aside-card">
        <h4>数据说明</h4>
        <p class="small muted" style="line-height:1.8">数据保存在本地 <code>data/db.json</code>，可直接备份或迁移。示例内容仅用于演示，可在页面注册新账号后替换。</p>
      </div>
    </aside>
  </div>`;
}

/* ------------------------------ 个人页 ------------------------------ */
async function viewMe() {
  if (!state.me) return viewAbout();
  const me = await api('/api/me');
  return `
  <div class="grid-2">
    <div class="stack">
      <div class="card card-pad">
        <div class="row" style="gap:14px">
          ${avatar(state.me, 'avatar')}
          <div>
            <h2 style="font-size:19px">${esc(state.me.name)}</h2>
            <p class="muted small">${esc(roleName(state.me))}${state.me.subject ? ` · ${esc(state.me.subject)}` : ''}</p>
          </div>
          <span class="pill ${state.me.role === 'teacher' ? 'pill-teacher' : 'pill-student'}" style="margin-left:auto">${state.me.role === 'teacher' ? '一线教师' : '师范生'}</span>
        </div>
        ${state.me.bio ? `<p style="margin-top:14px;color:var(--ink-2);font-size:13.5px">${esc(state.me.bio)}</p>` : ''}
      </div>
      <div>
        <div class="section-title"><h2>我的提问</h2><span class="count">${me.questions.length}</span></div>
        <div class="card qlist">
          ${
            me.questions.length
              ? me.questions
                  .map(
                    (q) => `<a class="qitem" href="#/q/${q.id}">
                      <div class="qitem-top">${subjectPill(q.subject)}${q.teacherAnswered ? '<span class="pill pill-teacher">已获精答</span>' : '<span class="pill pill-wait">等待回答</span>'}</div>
                      <h3 style="font-size:15px">${esc(q.title)}</h3>
                      <div class="qitem-meta"><span>${timeAgo(q.createdAt)}</span><i class="dot"></i><span>${q.answerCount} 条回答</span></div>
                    </a>`
                  )
                  .join('')
              : '<div class="empty"><strong>还没有提问</strong></div>'
          }
        </div>
      </div>
    </div>
    <aside class="stack">
      <div class="card aside-card">
        <h4>✍️ 我的回答</h4>
        ${
          me.answers.length
            ? me.answers
                .map(
                  (a) => `<a class="sim-item" href="#/q/${a.questionId}"><strong>${esc(a.questionTitle)}</strong><span>${timeAgo(a.at)}${a.accepted ? ' · 已被采纳' : ''}</span></a>`
                )
                .join('')
            : '<p class="small muted">还没有回答过问题。</p>'
        }
      </div>
      <div class="card aside-card">
        <h4>⚙️ 账号</h4>
        <button class="btn btn-ghost btn-sm btn-block" data-act="logout">退出登录</button>
      </div>
    </aside>
  </div>`;
}

/* ------------------------------ 登录 / 注册 ------------------------------ */
function openAuth(mode = 'login', presetRole = '') {
  const mask = $('#modal');
  const box = $('.modal', mask);
  const subjects = state.subjects.length ? state.subjects : ['语文', '数学', '英语', '通识'];
  box.innerHTML = `
    <h2>${mode === 'login' ? '登录青蓝桥' : '加入青蓝桥'}</h2>
    <p class="sub">${mode === 'login' ? '提出议题，获得名师经验，让 AI 持续迭代' : '师范生提问，名师解惑，AI 沉淀经验'}</p>
    <div class="modal-tabs">
      <button data-act="authtab" data-v="login" class="${mode === 'login' ? 'on' : ''}">登录</button>
      <button data-act="authtab" data-v="register" class="${mode === 'register' ? 'on' : ''}">注册</button>
    </div>
    <form id="authForm">
      <div class="field"><label>昵称</label><input type="text" id="authName" placeholder="你的名字" autocomplete="username" /></div>
      <div class="field"><label>密码</label><input type="password" id="authPass" placeholder="至少 6 位" autocomplete="current-password" /></div>
      ${
        mode === 'register'
          ? `<div class="field"><label>我是</label>
              <div class="role-pick">
                <input type="radio" name="role" id="roleStudent" value="student" ${presetRole === 'teacher' ? '' : 'checked'} /><label for="roleStudent"><b>师范生</b>来提问、看经验</label>
                <input type="radio" name="role" id="roleTeacher" value="teacher" ${presetRole === 'teacher' ? 'checked' : ''} /><label for="roleTeacher"><b>一线教师</b>来回答、带新人</label>
              </div>
            </div>
            <div class="form-row">
              <div class="field"><label>学校 / 单位</label><input type="text" id="authSchool" placeholder="如：华东师范大学" /></div>
              <div class="field"><label>学科</label><select id="authSubject">${subjects.map((s) => `<option>${esc(s)}</option>`).join('')}</select></div>
            </div>
            <div class="field"><label>教龄（教师填写）</label><input type="number" id="authYears" min="0" max="50" placeholder="0" /></div>`
          : ''
      }
      <button class="btn btn-block" type="submit" style="margin-top:6px">${mode === 'login' ? '登录' : '注册并进入'}</button>
    </form>
    <p class="modal-foot">演示账号：教师 <b>林晚照</b> / <b>123456</b> · 学生 <b>苏晓</b> / <b>123456</b><br/><a data-act="demo-teacher">一键使用教师演示账号</a></p>`;
  mask.hidden = false;
  setTimeout(() => $('#authName')?.focus(), 50);

  $('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#authName').value.trim();
    const password = $('#authPass').value;
    if (!name || !password) return toast('请填写昵称和密码');
    try {
      let data;
      if (mode === 'login') {
        data = await api('/api/login', { method: 'POST', body: { name, password } });
      } else {
        data = await api('/api/register', {
          method: 'POST',
          body: {
            name,
            password,
            role: $('#roleTeacher')?.checked ? 'teacher' : 'student',
            school: $('#authSchool')?.value || '',
            subject: $('#authSubject')?.value || '',
            years: $('#authYears')?.value || 0,
          },
        });
      }
      state.token = data.token;
      state.me = data.user;
      localStorage.setItem('ql_token', data.token);
      closeModal();
      renderTopbar();
      toast(mode === 'login' ? `欢迎回来，${data.user.name}` : `注册成功，欢迎你，${data.user.name}`);
      await route();
      resumeAskDraft();
    } catch (err) {
      toast(err.message);
    }
  });
}

function closeModal() {
  $('#modal').hidden = true;
}

async function demoLogin() {
  try {
    const data = await api('/api/login', { method: 'POST', body: { name: '林晚照', password: '123456' } });
    state.token = data.token;
    state.me = data.user;
    localStorage.setItem('ql_token', data.token);
    closeModal();
    renderTopbar();
    toast('已切换到教师演示账号：林晚照');
    route();
  } catch (e) {
    toast('演示账号不可用，请手动注册');
  }
}

/* ------------------------------ 路由 ------------------------------ */
async function route() {
  const hash = location.hash || '#/';
  const parts = hash.replace(/^#\/?/, '').split('/');
  const app = $('#app');

  // 旧地址兼容：/ask → /student，/workbench → /teacher
  if (parts[0] === 'ask' || parts[0] === 'workbench') {
    location.replace(`#/${parts[0] === 'ask' ? 'student' : 'teacher'}`);
    return;
  }

  // 重渲染会让输入框失焦——记住焦点与光标位置，渲染完放回去
  const act = document.activeElement;
  const focusId = act && act.id && /^(searchInput|kbSearch)$/.test(act.id) ? act.id : '';
  const caret = focusId ? act.selectionStart : null;
  const pathKey = parts.slice(0, 2).join('/');
  const samePage = state.lastPath === pathKey;
  const keepY = samePage ? window.scrollY : 0;

  const afterRender = () => {
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) {
        el.focus();
        if (caret != null && el.setSelectionRange) {
          try {
            el.setSelectionRange(caret, caret);
          } catch (_) {}
        }
      }
    }
    if (samePage) window.scrollTo(0, keepY);
    else window.scrollTo({ top: 0, behavior: 'auto' });
    state.lastPath = pathKey;
  };

  const known = ['', 'home', 'q', 'student', 'ask', 'square', 'teacher', 'workbench', 'knowledge', 'me', 'about'];
  const isHome = !known.includes(parts[0]) || parts[0] === '' || parts[0] === 'home';
  document.body.classList.toggle('is-home', isHome);
  if (!isHome) unmountHome();

  renderTopbar();
  app.innerHTML = '<div class="card empty">加载中…</div>';
  try {
    let html = '';
    if (parts[0] === '' || parts[0] === 'home') html = await viewHome();
    else if (parts[0] === 'q') html = await viewQuestion(parts[1]);
    else if (parts[0] === 'student' || parts[0] === 'ask') {
      html = await viewStudent();
      app.innerHTML = html;
      bindAsk();
      afterRender();
      return;
    } else if (parts[0] === 'square') html = await viewSquare();
    else if (parts[0] === 'teacher' || parts[0] === 'workbench') html = await viewWorkbench();
    else if (parts[0] === 'knowledge') html = await viewKnowledge();
    else if (parts[0] === 'me') html = await viewMe();
    else if (parts[0] === 'about') html = viewAbout();
    else html = await viewHome();
    app.innerHTML = html;
    afterRender();
    if (isHome) mountHome();
  } catch (e) {
    app.innerHTML = `<div class="card empty"><strong>加载失败</strong>${esc(e.message)}</div>`;
    state.lastPath = pathKey;
  }
}

/* ------------------------------ 事件 ------------------------------ */
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;

  if (act === 'login') return openAuth('login');
  if (act === 'register') return openAuth('register');
  if (act === 'register-teacher') return openAuth('register', 'teacher');
  if (act === 'authtab') {
    openAuth(el.dataset.v);
    return;
  }
  if (act === 'demo-teacher') return demoLogin();
  if (act === 'switch-teacher') return openAuth('login');
  if (act === 'logout') {
    try {
      await api('/api/logout', { method: 'POST' });
    } catch (err) {}
    state.token = '';
    state.me = null;
    localStorage.removeItem('ql_token');
    renderTopbar();
    toast('已退出');
    route();
    return;
  }
  if (act === 'status') {
    state.filters.status = el.dataset.v;
    return route();
  }
  if (act === 'sort') {
    state.filters.sort = el.dataset.v;
    return route();
  }
  if (act === 'wbtab') {
    state.wb.tab = el.dataset.v;
    return route();
  }

  if (act === 'vote-q' || act === 'vote-a') {
    if (!state.me) return openAuth('login');
    const qid = el.dataset.q;
    const url = act === 'vote-q' ? `/api/questions/${qid}/vote` : `/api/questions/${qid}/answers/${el.dataset.a}/vote`;
    try {
      const r = await api(url, { method: 'POST' });
      el.classList.toggle('on', r.voted);
      toast(r.voted ? '已记录你的支持' : '已取消');
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  if (act === 'accept') {
    if (!state.me) return openAuth('login');
    try {
      await api(`/api/questions/${el.dataset.q}/accept`, { method: 'POST', body: { answerId: el.dataset.a } });
      toast('已采纳，感谢你的判断');
      route();
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  if (act === 'relearn') {
    el.disabled = true;
    el.textContent = 'AI 正在重新组织答案…';
    try {
      const r = await api(`/api/questions/${el.dataset.q}/relearn`, { method: 'POST' });
      toast(`已用最新知识更新（置信度 ${Math.round(r.aiAnswer.confidence * 100)}%）`);
      route();
    } catch (err) {
      toast(err.message);
      el.disabled = false;
    }
    return;
  }
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (el.dataset.act === 'subject') {
    state.filters.subject = el.value;
    route();
  }
  if (el.dataset.act === 'kbsubject') {
    state.kb.subject = el.value;
    route();
  }
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'searchInput') {
    clearTimeout(el._t);
    el._t = setTimeout(() => {
      state.filters.q = el.value.trim();
      route();
    }, 380);
  }
  if (el.id === 'kbSearch') {
    clearTimeout(el._t);
    el._t = setTimeout(() => {
      state.kb.q = el.value.trim();
      route();
    }, 380);
  }
  // 提问页草稿：边写边存，登录返回后不丢
  if (el.id === 'askTitle' || el.id === 'askBody' || el.id === 'askTags' || el.id === 'askSubject') {
    state.askDraft = {
      title: $('#askTitle')?.value || '',
      body: $('#askBody')?.value || '',
      tags: $('#askTags')?.value || '',
      subject: $('#askSubject')?.value || '通识',
    };
  }
});

document.addEventListener('click', async (e) => {
  if (e.target.id !== 'submitAnswer') return;
  const qid = location.hash.split('/')[2];
  const body = $('#answerBody').value.trim();
  if (body.length < 20) return toast('回答至少 20 个字');
  const btn = e.target;
  btn.disabled = true;
  btn.textContent = '提交中…';
  try {
    await api(`/api/questions/${qid}/answers`, { method: 'POST', body: { body } });
    toast('回答已发布，AI 已学习这条经验');
    route();
  } catch (err) {
    toast(err.message);
    btn.disabled = false;
    btn.textContent = '提交回答';
  }
});

$('#modal').addEventListener('click', (e) => {
  if (e.target.id === 'modal') closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

/* 路由：地址栏 hash 一变就重渲染。
   之前缺这一句，导航、问题卡片、页脚链接都只改地址不换页面，看起来就是"按钮点不开"。 */
window.addEventListener('hashchange', () => route());

/* hash 没变化时（例如点当前页的导航）不会触发 hashchange，补一次手动渲染 */
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#/"]');
  if (!a) return;
  const target = a.getAttribute('href');
  if (target === (location.hash || '#/')) {
    e.preventDefault();
    route();
  }
});

/* ------------------------------ 启动 ------------------------------ */
(async function boot() {
  // 支持 ?token=xxx 直接进入（分享登录态 / 调试用）
  const urlToken = new URLSearchParams(location.search).get('token');
  if (urlToken) {
    state.token = urlToken;
    localStorage.setItem('ql_token', urlToken);
  }
  try {
    const b = await api('/api/bootstrap');
    state.stats = b.stats;
    state.subjects = b.subjects;
    state.me = b.me;
  } catch (e) {
    toast('无法连接服务器');
  }
  renderTopbar();
  route();
})();

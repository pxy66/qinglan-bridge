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

/* ------------------------------ 首页（落地页） ------------------------------ */
function cut(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

async function viewHome() {
  const s = state.stats || {};
  let latest = [];
  let topKb = [];
  try {
    const [a, b] = await Promise.all([api('/api/questions?sort=latest'), api('/api/knowledge')]);
    latest = (a.items || []).slice(0, 3);
    topKb = (b.items || []).slice(0, 3);
  } catch (e) {}

  // 舞台里固定用「上台紧张」这条示例，文字与配图一致；库里没这条时才退回静态文案
  const pick = latest.find((q) => /紧张|发抖|上台/.test(q.title || ''));
  const sampleTitle = pick ? pick.title : '第一次上台讲课，紧张到声音发抖，怎么破？';
  const sampleSubject = pick ? pick.subject : '语文';
  const sampleBody = pick ? pick.excerpt : '下周要去附中上第一节公开课，试讲时手抖、声音发飘，越提醒自己别紧张，抖得越厉害。';
  const sampleId = pick ? pick.id : 'q_1001';

  return `
  <section class="landing-hero">
    <div class="glow glow-a"></div>
    <div class="glow glow-b"></div>
    <p class="hero-eyebrow"><span class="dot-live"></span>师范生 × 一线教师 · 课堂经验共建</p>
    <h1 class="hero-word">青蓝桥</h1>
    <p class="hero-quote">青，取之于蓝，而青于蓝</p>
    <p class="hero-sub">师范生把课堂里真实卡住的那一刻写下来，一线教师写下自己是怎么做的。<br class="br-lg"/>AI 先给初答，再把教师的经验学走——下一次相似的问题，第一个回答就已经更准。</p>
    <div class="hero-cta">
      <a class="btn btn-dark btn-xl" href="#/student">学生提问<span class="arw">→</span></a>
      <a class="btn btn-line btn-xl" href="#/teacher">教师回答</a>
    </div>
    <p class="hero-alt">或者先逛逛 <a href="#/square">问答广场</a> —— 所有提问与回答公开可读，不用登录</p>
  </section>

  <section class="stage-wrap">
    <div class="stage">
      <div class="stage-top">
        <span class="stage-dots"><i></i><i></i><i></i></span>
        <span class="stage-url">青蓝桥 / 问答 #${esc(sampleId)}</span>
        <span class="stage-tools">⌕　⤢</span>
      </div>
      <div class="stage-body">
        <aside class="stage-side">
          <div class="st-brand"><i>青</i>青蓝桥</div>
          <div class="st-item">问答广场</div>
          <div class="st-item">学生提问</div>
          <div class="st-item">教师回答</div>
          <div class="st-item">AI 知识库</div>
          <div class="st-foot">${s.questions || 0} 个公开问题<br/>${s.knowledge || 0} 条经验已入库<br/>${s.reused || 0} 次被 AI 复用</div>
        </aside>
        <div class="stage-main">
          <div class="st-q">
            <div class="st-row">
              <span class="st-pill">${esc(sampleSubject)}</span>
              <span class="st-pill st-pill-teacher">已有教师精答</span>
              <span class="st-pill st-pill-line">#教学实习</span>
            </div>
            <h4>${esc(sampleTitle)}</h4>
            <p>${esc(cut(sampleBody, 76))}</p>
            <div class="st-meta"><span class="st-ava">苏</span>苏晓 · 华东师范大学<span class="st-sep">·</span>18 分钟前<span class="st-sep">·</span>36 次浏览</div>
          </div>

          <div class="st-ai">
            <div class="st-ai-head"><span class="st-ai-dot">AI</span><b>AI 初答</b><span class="st-conf"><i style="width:18%"></i></span><em>置信度 18%</em></div>
            <p><b>速答：</b>把目标从「讲得完美」换成「讲清一个点」，紧张会明显下降。</p>
            <p><b>一线教师是这么做的：</b>知识库里还没有这一条经验，我只能给通用框架——这恰好是需要真人补上的地方。</p>
          </div>

          <div class="st-ans">
            <div class="st-ans-head">
              <span class="st-ava st-ava-t">林</span>
              <div><b>林晚照</b><em>高级教师 · 杭州市第二中学</em></div>
              <span class="st-pill st-pill-teacher">一线教师</span>
            </div>
            <p>我第一年也抖。三个办法：把开场三十秒背到不用想；提前站到讲台把场地「踩熟」；允许自己停三秒喝口水——学生看不出来。</p>
            <div class="st-ans-foot"><span class="st-pill st-pill-ok">AI 已学习这条经验</span><span class="st-mini">该题置信度 18% → 61%</span></div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="landing-stats">
    <div><b>${s.questions || 0}</b><span>个公开问题</span></div>
    <div><b>${s.teacherAnswers || 0}</b><span>条教师回答</span></div>
    <div><b>${s.knowledge || 0}</b><span>条经验入库</span></div>
    <div><b>${s.reused || 0}</b><span>次被 AI 复用</span></div>
  </section>

  <section class="land-sec">
    <div class="sec-head">
      <h2>三个入口，一条闭环</h2>
      <p>按身份进去，做该做的事。看不惯流程？广场里全都能读。</p>
    </div>
    <div class="entry-grid">
      <a class="entry-card" href="#/student">
        <span class="entry-idx">01 / 学生提问</span>
        <h3>写下你卡住的那一刻</h3>
        <p>学段、班级、你已经试过什么、结果怎样。提交后 AI 立刻给初答，一线教师随后补上具体做法，你可以采纳其中一条。</p>
        <ul><li>需要学生账号</li><li>边写边看 AI 试答</li><li>回答可采纳</li></ul>
        <span class="entry-go">进入提问 →</span>
      </a>
      <a class="entry-card entry-card-dark" href="#/teacher">
        <span class="entry-idx">02 / 教师回答</span>
        <h3>把经验留给下一个人</h3>
        <p>工作台优先排 AI 答不准、还没人回答的问题。你写下的每一条都会被切分入库，被下一个相似的问题直接引用。</p>
        <ul><li>需要教师账号</li><li>按置信度排序</li><li>回答即时入库</li></ul>
        <span class="entry-go">进入回答 →</span>
      </a>
      <a class="entry-card" href="#/square">
        <span class="entry-idx">03 / 问答广场</span>
        <h3>看别人怎么问、怎么答</h3>
        <p>全站的提问与回答都摆在这里：AI 初答、教师精答、置信度的变化过程。按学科筛、按状态筛，也能直接搜。</p>
        <ul><li>无需登录</li><li>全部公开</li><li>可按学科筛选</li></ul>
        <span class="entry-go">随便逛逛 →</span>
      </a>
    </div>
  </section>

  <section class="land-sec">
    <div class="land-alt">
      <div class="sec-head">
        <h2>它怎么学</h2>
        <p>不是重新训练一个模型，而是把教师的经验变成可检索、可追溯的依据。</p>
      </div>
      <div class="loop-row">
        <div class="ls"><span class="ls-n">1</span><b>师范生提问</b><p>真实场景 + 已试过的做法，问题越具体，回答越有用。</p></div>
        <div class="ls"><span class="ls-n">2</span><b>AI 立刻初答</b><p>检索全站教师经验，整合出一条能马上用的回答。</p></div>
        <div class="ls"><span class="ls-n">3</span><b>教师精答</b><p>一线教师补充、纠正，给出自己踩过的坑。</p></div>
        <div class="ls"><span class="ls-n">4</span><b>经验入库</b><p>按学科、标签切分索引，标注作者与来源问题。</p></div>
        <div class="ls"><span class="ls-n">5</span><b>下次更准</b><p>相似问题直接命中经验，AI 引用「某位老师是这么做的」。</p></div>
      </div>
      <p class="loop-note">每条回答都能看到依据；经验不足时，AI 会老实说置信度低，把问题交给教师。 <a href="#/about">看完整机制 →</a></p>
    </div>
  </section>

  <section class="land-sec">
    <div class="sec-head">
      <h2>实际长这样</h2>
      <p>下面三个画面来自站内真实流程：AI 先答 → 教师精答 → 经验被复用。</p>
    </div>
    <div class="shot-grid">
      <figure class="shot">
        <div class="shot-bar"><i></i><i></i><i></i><span>AI 初答 · 置信度 18%</span></div>
        <div class="shot-body">
          <div class="shot-ai">
            <div class="shot-ai-head"><span>AI</span><b>AI 初答</b><i class="shot-conf"><u style="width:18%"></u></i><em>18%</em></div>
            <p><b>速答：</b>先把「讲完」换成「讲清一个点」，给自己留出停顿。</p>
            <p>知识库暂时没有同类经验。下面是通用拆解框架，等一线教师补上具体做法。</p>
            <div class="shot-src">📎 暂无教师经验可引用</div>
          </div>
        </div>
        <figcaption><b>① 提问后 3 秒</b>AI 不装懂：给出低置信度，并把问题推进教师队列。</figcaption>
      </figure>

      <figure class="shot">
        <div class="shot-bar"><i></i><i></i><i></i><span>一线教师回答</span></div>
        <div class="shot-body">
          <div class="shot-ans">
            <div class="shot-ans-head"><span class="shot-ava">林</span><div><b>林晚照</b><em>高级教师 · 杭州市第二中学</em></div></div>
            <p>我第一年也抖。三个办法：把开场三十秒背到不用想；提前站到讲台把场地「踩熟」；允许自己停三秒喝口水。</p>
            <div class="shot-tags"><span class="shot-pill ok">提问者采纳</span><span class="shot-pill tea">一线教师</span></div>
          </div>
        </div>
        <figcaption><b>② 教师精答</b>具体到动作和顺序，不是「放松心态」这类空话。</figcaption>
      </figure>

      <figure class="shot">
        <div class="shot-bar"><i></i><i></i><i></i><span>同类问题被复用</span></div>
        <div class="shot-body">
          <div class="shot-ai">
            <div class="shot-ai-head"><span>AI</span><b>AI 初答</b><i class="shot-conf"><u style="width:61%"></u></i><em>61%</em></div>
            <p><b>一线教师是这么做的：</b>把开场三十秒背到不用想，提前踩场，允许自己停三秒。</p>
            <p>—— 林晚照 · 杭州市第二中学</p>
            <div class="shot-src">📎 引用《第一次上台讲课，紧张到声音发抖》</div>
          </div>
        </div>
        <figcaption><b>③ 下一个相似问题</b>AI 直接引用这条经验，并标出是谁说的。</figcaption>
      </figure>
    </div>
  </section>

  <section class="land-sec">
    <div class="sec-head row">
      <div>
        <h2>AI 知识库</h2>
        <p>教师的每一条回答，都会成为一条可被检索的经验。</p>
      </div>
      <a class="btn btn-line btn-sm" href="#/knowledge">查看全部 ${s.knowledge || 0} 条 →</a>
    </div>
    ${
      topKb.length
        ? `<div class="kb-grid">${topKb
            .map(
              (k) => `<a class="kb-card" href="#/q/${k.questionId}">
                <div class="kb-card-top">${subjectPill(k.subject)}<span class="pill pill-ai">被复用 ${k.uses || 0} 次</span></div>
                <h3>《${esc(k.title)}》</h3>
                <p>${esc(cut(k.body, 88))}</p>
                <span class="kb-card-meta">✍️ ${esc(k.teacherName)}${k.school ? ` · ${esc(k.school)}` : ''}</span>
              </a>`
            )
            .join('')}</div>`
        : `<div class="card empty"><strong>知识库还是空的</strong>等第一条教师回答，它就会出现。</div>`
    }
  </section>

  <section class="land-cta">
    <h2>你的第一个问题，就是知识库的第一条种子</h2>
    <p>不用等平台攒够经验。现在问，AI 现在就答；教师答完，下一个问的人就更快拿到答案。</p>
    <div class="row" style="justify-content:center;gap:10px;flex-wrap:wrap">
      <a class="btn btn-dark btn-xl" href="#/student">学生提问<span class="arw">→</span></a>
      <a class="btn btn-line btn-xl" href="#/teacher">教师回答</a>
    </div>
  </section>`;
}

/* ------------------------------ 问答广场 ------------------------------ */
async function viewSquare() {
  const qs = new URLSearchParams({ subject: state.filters.subject, sort: state.filters.sort });
  if (state.filters.q) qs.set('q', state.filters.q);
  if (state.filters.status !== 'all') qs.set('status', state.filters.status);
  const [{ items }, activity] = await Promise.all([api(`/api/questions?${qs}`), api('/api/activity')]);
  const s = state.stats;

  const tabs = [
    ['all', '全部问题'],
    ['waiting', '等待教师回答'],
    ['answered', '已有教师精答'],
  ];

  const listHtml = items.length
    ? items
        .map(
          (q) => `
      <a class="qitem" href="#/q/${q.id}">
        <div class="qitem-top">
          ${subjectPill(q.subject)}
          ${q.accepted ? '<span class="pill pill-ok">已解决</span>' : ''}
          ${q.teacherAnswered ? `<span class="pill pill-teacher">${q.answerCount} 位教师已答</span>` : '<span class="pill pill-wait">待教师回答</span>'}
          ${(q.tags || []).slice(0, 2).map((t) => `<span class="pill pill-line">#${esc(t)}</span>`).join('')}
        </div>
        <h3>${esc(q.title)}</h3>
        <p class="excerpt">${esc(q.aiPreview || q.excerpt)}</p>
        <div class="qitem-meta">
          <span>${esc(q.author.name)}</span>
          <i class="dot"></i>
          <span>${timeAgo(q.createdAt)}</span>
          <i class="dot"></i>
          <span>${q.views} 次浏览</span>
          <i class="dot"></i>
          <span class="ai-mini">AI 初答置信度 <span class="bar"><i style="width:${Math.round(q.aiConfidence * 100)}%"></i></span> ${Math.round(q.aiConfidence * 100)}%</span>
          <i class="dot"></i>
          <span>AI 已学 ${q.learnedCount} 条经验</span>
        </div>
      </a>`
        )
        .join('')
    : `<div class="empty"><strong>没有匹配的问题</strong>换个筛选条件，或者去提第一个问题。</div>`;

  return `
  <div class="page-head">
    <div>
      <h2>问答广场</h2>
      <p>所有人的提问与回答，包括 AI 的初答和教师的精答。不用登录就能读。</p>
    </div>
    <div class="row" style="gap:8px">
      <a class="btn btn-ghost btn-sm" href="#/student">我要提问</a>
      <a class="btn btn-sm" href="#/teacher">我是教师</a>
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
        <div class="search"><input type="text" id="searchInput" placeholder="搜索问题、标签…" value="${esc(state.filters.q)}" /></div>
      </div>
      <div class="card qlist">${listHtml}</div>
    </div>

    <aside class="stack">
      <div class="card aside-card">
        <h4>🕘 平台最近发生</h4>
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
        <h4>📚 知识库学科分布</h4>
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
            : '<div class="muted small">还没有教师经验入库</div>'
        }
        <a class="btn btn-soft btn-sm btn-block" style="margin-top:12px" href="#/knowledge">查看 AI 知识库</a>
      </div>
      <div class="card aside-card">
        <h4>⚙️ 当前 AI 引擎</h4>
        <p class="small muted" style="line-height:1.7">${esc(s.provider)}<br/>平均初答置信度 ${s.avgConfidence}%</p>
      </div>
    </aside>
  </div>`;
}

/* ------------------------------ 身份门禁 ------------------------------ */
function roleGate(role, label) {
  if (state.me && state.me.role === role) return '';
  const isOther = Boolean(state.me);
  const roleText = role === 'teacher' ? '一线教师' : '师范生';
  const otherHref = role === 'teacher' ? '#/student' : '#/teacher';
  const otherLabel = role === 'teacher' ? '学生提问' : '教师回答';
  const desc =
    role === 'teacher'
      ? '这里只对一线教师开放：工作台优先排 AI 答不准、还没有人回答的问题，你写下的做法会被 AI 学走。'
      : '这里只对师范生账号开放：写下问题，AI 立刻给初答，教师随后补上具体做法，你可以采纳其中一条。';
  return `
  <div class="gate">
    <div class="gate-card">
      <span class="gate-tag">${esc(label)} · 仅限${roleText}</span>
      <h2>${isOther ? '这个区域需要换一个身份' : `请先用${roleText}账号登录`}</h2>
      <p>${desc}</p>
      ${
        isOther
          ? `<p class="muted small" style="margin-top:8px">你当前登录的是「${state.me.role === 'teacher' ? '一线教师' : '师范生'}」账号（${esc(state.me.name)}）。</p>`
          : ''
      }
      <div class="row">
        ${
          isOther
            ? `<a class="btn" href="${otherHref}">去${otherLabel}</a><button class="btn btn-ghost" data-act="logout">切换账号</button>`
            : role === 'teacher'
              ? `<button class="btn" data-act="login">登录</button><button class="btn btn-ghost" data-act="register-teacher">注册教师账号</button>`
              : `<button class="btn" data-act="login">登录</button><button class="btn btn-ghost" data-act="register">注册学生账号</button>`
        }
      </div>
      <p class="gate-foot">不想登录也行：<a href="#/square">问答广场</a> 和 <a href="#/knowledge">AI 知识库</a> 都能随便看。</p>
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
    : `<div class="card empty"><strong>还没有教师回答</strong>AI 的初答已经在上面了，欢迎一线教师补充你的做法。</div>`;

  const ai = q.aiAnswer;
  const aiHtml = ai
    ? `
    <section class="ai-card">
      <div class="ai-head">
        <div class="avatar ai">AI</div>
        <div class="t">AI 初答 <span>· ${esc(ai.model)} · ${timeAgo(ai.createdAt)}</span></div>
        <span class="pill pill-ai">置信度 ${esc(ai.confidenceLabel)}</span>
        ${ai.selfSources > 0 ? '<span class="pill pill-ok">已学习本题教师回答</span>' : ''}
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
        ${q.learnedCount > 0 ? `<button class="btn btn-ghost btn-sm" data-act="relearn" data-q="${q.id}">↻ 用最新知识重新回答</button>` : '<span class="muted small">教师回答后，这里会出现「用最新知识重新回答」</span>'}
        <span class="muted small" style="margin-left:auto">
          ${ai.calibrated ? `已由 ${esc(ai.calibratedBy || '教师')} 校准 · ` : ''}本题已沉淀 ${q.learnedCount} 条教师经验
        </span>
      </div>
    </section>`
    : `<div class="card empty">AI 初答生成中…</div>`;

  const editorHtml = isTeacher
    ? `<div class="card editor">
        <div class="card-head"><h3>写下你的一线做法</h3><span class="pill pill-teacher">教师精答</span></div>
        <p class="muted small" style="margin-bottom:12px">具体一点：你当时怎么做的、效果如何、有什么坑。你的回答会进入 AI 知识库，被复用到同类问题上。</p>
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
            : '<div class="muted small">暂无相似问题，这会成为知识库里的新种子。</div>'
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
            : '<div class="muted small">教师回答后，经验会即时入库。</div>'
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
  const gate = roleGate('student', '学生提问');
  if (gate) return gate;
  const me = await api('/api/me').catch(() => ({ questions: [] }));
  const form = await askFormView();
  return `
  <div class="page-head">
    <div>
      <h2>学生提问</h2>
      <p>写清场景，AI 立即作答；教师看到后会补上自己的做法。问题和回答都会公开。</p>
    </div>
    <div class="row" style="gap:8px">
      <a class="btn btn-ghost btn-sm" href="#/square">去广场看看</a>
    </div>
  </div>` + form + studentMine(me);
}

function studentMine(me) {
  const qs = me.questions || [];
  return `
  <div class="page-head" style="margin-top:34px;margin-bottom:12px">
    <div>
      <h2 style="font-size:17px">我的提问</h2>
      <p>${qs.length ? '点进去看 AI 初答和教师精答，可以采纳其中一条。' : '还没有提过问题。'}</p>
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
        : '<div class="empty"><strong>还没有提问</strong>上面写一个，AI 会马上回答你。</div>'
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
            : `<p class="small muted" style="margin-top:10px">暂时没有相似经验——你的问题会成为知识库里的新种子。</p>`;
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
  const gate = roleGate('teacher', '教师回答');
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
    : `<div class="empty"><strong>暂时没有待回答的问题</strong>所有问题都已有教师参与，辛苦了。</div>`;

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
    : `<div class="empty"><strong>你还没有回答过问题</strong>从左边挑一个 AI 也答不准的问题试试。</div>`;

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
    : `<div class="empty"><strong>还没有提过问题</strong><a href="#/ask" style="color:var(--brand)">去问一个 →</a></div>`;

  const tab = state.wb.tab;
  return `
  <div class="section-title"><h2>${isTeacher ? '教师回答' : '我的工作台'}</h2><span class="count">${isTeacher ? '把 AI 答不准的地方补上，它就学会了' : '看看你的问题被回答得怎么样'}</span></div>
  <div class="stat-grid" style="margin-bottom:18px">
    <div class="stat-cell"><b>${isTeacher ? todo.length : me.questions.length}</b><span>${isTeacher ? '待你回答' : '我的提问'}</span></div>
    <div class="stat-cell"><b>${isTeacher ? lowConf.length : me.questions.filter((q) => q.teacherAnswered).length}</b><span>${isTeacher ? 'AI 低置信度' : '已获教师精答'}</span></div>
    <div class="stat-cell"><b>${me.answers.length}</b><span>${isTeacher ? '我贡献的经验' : '我参与的回答'}</span></div>
    <div class="stat-cell"><b>${state.stats.reused}</b><span>全站经验复用次数</span></div>
  </div>
  <div class="filterbar">
    <div class="tabs">
      ${isTeacher ? `<button data-act="wbtab" data-v="todo" class="${tab === 'todo' ? 'on' : ''}">待精答的问题</button>` : ''}
      <button data-act="wbtab" data-v="mine" class="${tab === 'mine' || !isTeacher ? 'on' : ''}">${isTeacher ? '我的回答' : '我的提问'}</button>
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
  <div class="section-title"><h2>AI 知识库</h2><span class="count">教师写下的每一条回答，都会变成可被检索、可被复用的经验</span></div>
  <div class="stat-grid" style="margin-bottom:18px">
    <div class="stat-cell"><b>${s.knowledge}</b><span>条已入库经验</span></div>
    <div class="stat-cell"><b>${s.teacherAnswers}</b><span>条教师回答</span></div>
    <div class="stat-cell"><b>${s.reused}</b><span>被 AI 复用次数</span></div>
    <div class="stat-cell"><b>${s.avgConfidence}%</b><span>平均初答置信度</span></div>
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
                  <span class="pill pill-ai">被复用 ${k.uses} 次</span>
                </div>
              </div>
              <p class="body">${esc(k.body)}</p>
              <div class="kb-meta">
                <span>✍️ ${esc(k.teacherName)}${k.school ? ` · ${esc(k.school)}` : ''}</span>
                <span>·</span><span>${timeAgo(k.createdAt)}</span>
                <a href="#/q/${k.questionId}" style="margin-left:auto;color:var(--brand)">查看原问题 →</a>
              </div>
            </article>`
          )
          .join('')
      : `<div class="card empty"><strong>知识库还是空的</strong>教师回答后，经验会自动出现在这里。</div>`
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
        <li><b>沉淀成知识。</b>每条教师回答会被单独索引，带上学科、标签、作者与来源问题，进入知识库，页面公开可见。</li>
        <li><b>下一次更准。</b>再有师范生问相似问题时，检索直接命中这些经验，AI 会引用"某位教师是这么做的"，并标注来源。同类问题越多，命中越稳。</li>
      </ol>
      <p>点问题页上的"用最新知识重新回答"，可以看到 AI 在同一道题上的答案如何被新经验改写——这就是学习发生的证据。</p>

      <h2>AI 真的在"学习"吗</h2>
      <p>这里的"学习"不是重新训练模型，而是<span class="hl">可检索经验库 + 检索增强生成</span>：</p>
      <ul>
        <li>教师每写一条回答，就多一条高质量的语料，并即时进入索引；</li>
        <li>新问题到来时，系统先在知识库里找最相近的经验（按学科、标签、关键词与语义相近度排序），再让 AI 基于这些经验作答；</li>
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
        <h4>🔁 一句话版本</h4>
        <p class="small" style="line-height:1.8;color:var(--ink-2)">学生问 → AI 先答 → 教师精答 → 经验入库 → AI 答得更准 → 再有人问。</p>
      </div>
      <div class="card aside-card">
        <h4>🧩 三种角色</h4>
        <div class="kb-item"><b>师范生</b>：提问、看 AI 初答、采纳教师答案</div>
        <div class="kb-item"><b>一线教师</b>：精答、补充、被 AI 学习</div>
        <div class="kb-item"><b>AI 助教</b>：即时初答、标出置信度与来源</div>
      </div>
      <div class="card aside-card">
        <h4>🚀 现在就开始</h4>
        <p class="small muted" style="line-height:1.8;margin-bottom:12px">不用等平台攒够经验——你现在的问题，就是知识库的第一条种子。</p>
        <a class="btn btn-sm btn-block" href="#/ask" style="margin-bottom:8px">提一个问题，看 AI 怎么答</a>
        <a class="btn btn-ghost btn-sm btn-block" href="#/workbench">我是教师，去回答</a>
      </div>
      <div class="card aside-card">
        <h4>📌 数据说明</h4>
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
    <p class="sub">${mode === 'login' ? '提问、回答、让 AI 学到你的经验' : '师范生提问，一线教师回答，AI 在中间学习'}</p>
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

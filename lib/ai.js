'use strict';
/**
 * ai.js —— 平台的知识引擎
 * 两种运行模式：
 *   1) local  ：内置中文学检索 + 答案合成器（零依赖，开箱即用）
 *   2) llm    ：配置了 AI_API_KEY 后，走 OpenAI 兼容接口，把检索到的教师经验作为上下文喂给模型
 * 无论哪种模式，回答都建立在「一线教师已写下的答案」之上 —— 这就是学习闭环。
 */

const STOP = new Set(
  ('的 了 吗 呢 吧 啊 呀 哦 嗯 是 在 有 和 与 及 就 都 也 我 你 他 她 它 我们 你们 他们 怎么 如何 什么 为什么 一个 这个 那个 可以 能够 会 要 想 请问 一下 一些 这种 那种 该 被 把 让 给 对 从 到 但 而 又 很 太 更 最 不 没 没有 这样 那样 时候 现在 然后 因为 所以 如果 就是 还是 只是 其实 应该 需要 自己 觉得 感觉 问题 办法 方法 大家 比较 非常 特别 一直 已经 可能 或者 以及 关于 对于 通过').split(/\s+/)
);

const CJK = /[\u4e00-\u9fa5]/;

function tokenize(text) {
  if (!text) return [];
  const out = [];
  const lower = String(text).toLowerCase();
  // 英文/数字词
  const ascii = lower.match(/[a-z][a-z0-9+#.]{1,}/g);
  if (ascii) out.push(...ascii);
  // 中文按 bigram 切
  const runs = lower.match(/[\u4e00-\u9fa5]+/g) || [];
  for (const run of runs) {
    if (run.length === 1) {
      if (!STOP.has(run)) out.push(run);
      continue;
    }
    for (let i = 0; i < run.length - 1; i++) {
      const bg = run.slice(i, i + 2);
      if (STOP.has(bg)) continue;
      out.push(bg);
    }
  }
  return out.filter((t) => t.length > 1 || CJK.test(t));
}

function termFreq(tokens) {
  const tf = new Map();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  // 次线性缩放，避免长文本压过短文本
  for (const [k, v] of tf) tf.set(k, 1 + Math.log(v));
  return tf;
}

class KnowledgeIndex {
  constructor(entries) {
    this.entries = entries || [];
    this.df = new Map();
    this.vectors = new Map();
    this.rebuild();
  }

  rebuild(entries) {
    if (entries) this.entries = entries;
    this.df = new Map();
    this.vectors = new Map();
    const N = Math.max(this.entries.length, 1);
    for (const e of this.entries) {
      const tf = termFreq(tokenize(`${e.title} ${e.title} ${e.body} ${(e.tags || []).join(' ')}`));
      e._tf = tf;
      for (const k of tf.keys()) this.df.set(k, (this.df.get(k) || 0) + 1);
    }
    for (const e of this.entries) {
      const vec = new Map();
      let norm = 0;
      for (const [k, v] of e._tf) {
        const idf = Math.log((N + 1) / ((this.df.get(k) || 0) + 1)) + 1;
        const w = v * idf;
        vec.set(k, w);
        norm += w * w;
      }
      norm = Math.sqrt(norm) || 1;
      for (const [k, v] of vec) vec.set(k, v / norm);
      this.vectors.set(e.id, vec);
      delete e._tf;
    }
  }

  search(queryText, { limit = 5, minSim = 0.1, excludeQuestionId = null } = {}) {
    const qt = tokenize(queryText);
    if (!qt.length || !this.entries.length) return [];
    const N = Math.max(this.entries.length, 1);
    const tf = termFreq(qt);
    const qv = new Map();
    let norm = 0;
    for (const [k, v] of tf) {
      const idf = Math.log((N + 1) / ((this.df.get(k) || 0) + 1)) + 1;
      const w = v * idf;
      qv.set(k, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm) || 1;
    const results = [];
    for (const e of this.entries) {
      if (excludeQuestionId && e.questionId === excludeQuestionId) continue;
      const vec = this.vectors.get(e.id);
      if (!vec) continue;
      let dot = 0;
      for (const [k, w] of qv) {
        const ew = vec.get(k);
        if (ew) dot += (w / norm) * ew;
      }
      if (dot >= minSim) results.push({ entry: e, sim: dot * (e.accepted ? 1.3 : 1) });
    }
    // 同一问题最多保留两条答案（不同教师），避免一道题占满结果
    results.sort((a, b) => b.sim - a.sim);
    const perQuestion = new Map();
    const picked = [];
    for (const r of results) {
      const n = perQuestion.get(r.entry.questionId) || 0;
      if (n >= 2) continue;
      perQuestion.set(r.entry.questionId, n + 1);
      picked.push(r);
      if (picked.length >= limit) break;
    }
    return picked;
  }
}

/* ------------------------------ 文本小工具 ------------------------------ */

function splitSentences(text) {
  const raw = String(text || '').replace(/\r/g, '');
  const chunks = raw.split(/(?<=[。\n])/);
  // 把落在引号外的收尾符号并回上一句，避免把「回答你。"」切成两段
  for (let i = 1; i < chunks.length; i++) {
    const m = chunks[i].match(/^[”"』」）)]+\s*/);
    if (m) {
      chunks[i - 1] += m[0].trim();
      chunks[i] = chunks[i].slice(m[0].length);
    }
  }
  return chunks
    .map((s) =>
      s
        .replace(/^\s*[-*>#\d.、)]+\s*/, '')
        .replace(/\*\*/g, '')
        .replace(/^(先说结论|结论|核心观点)[：:]\s*/, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((s) => s.length >= 10 && s.length <= 240);
}

function clip(s, n = 66) {
  const t = s.replace(/[。；，]$/, '');
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

const ACTION_HINT = /(先|第一步|其次|接着|最后|建议|可以|不妨|试着|尝试|具体|做法|方法是|关键是|注意|记住|用|建立|设计|安排|准备|记录|约定|沟通|拆解|必须|不要|别)/;
const META_SENTENCE = /^(我常用|我一般|下面|具体做法是?[：:]?$|三个判断|具体来说|所以|总之)/;

/* ------------------------------ 答案合成 ------------------------------ */

const SUBJECT_HINTS = {
  语文: ['把文本读出声，用朗读带出语感', '抓住一个核心问题串起整节课，不要贪多', '板书只留关键词，剩下的交给学生的回答'],
  数学: ['先给一个能动手的例子，再抽象成定义', '把例题拆成"看—想—算—说"四步', '让学生先猜再验证，错误答案是最好的教学资源'],
  英语: ['先用图片或情境建立意义，再进入句型操练', '控制教师说话时间，把开口机会留给学生', '用小组任务制造必须交流的信息差'],
  物理: ['先做演示实验制造认知冲突', '让学生先描述现象，再引入物理量', '一道题讲透比三道题讲完更有效'],
  化学: ['从生活现象切入，再回到微观解释', '实验安全与操作规范要单独用 3 分钟讲清', '用对比实验让学生自己得出结论'],
  历史: ['用一条时间轴贯穿全课', '给材料而不是给结论，让学生自己推断', '设置一个"如果你是当时的人"的情境问题'],
  生物: ['从学生熟悉的身体经验切入', '用模型或图示代替口头描述', '概念图收尾，帮助学生建立结构'],
  地理: ['用一张真实的地图或卫星图开场', '把区域问题落到"人—地关系"上', '让学生动手画示意图'],
  政治: ['从最近的新闻事件切入', '用两难情境引发讨论', '结论要回到教材的核心概念'],
};
const GENERIC_HINTS = [
  '把大问题拆成一个 5 分钟能完成的小动作，先动起来再优化',
  '提前准备一个"兜底方案"，课堂上的意外就不会变成事故',
  '课后用三行字记录：发生了什么、我怎么处理的、下次改哪里',
];

function teacherLabel(hit) {
  const e = hit.entry;
  return `${e.teacherName || '一位教师'}${e.school ? `·${e.school}` : ''}`;
}

function confidenceOf(hits) {
  if (!hits.length) return 0.18;
  const top = hits[0].sim;
  const breadth = Math.min(hits.length - 1, 3) * 0.04;
  return Math.max(0.2, Math.min(0.95, 0.3 + top * 1.0 + breadth));
}

function labelOf(c) {
  if (c >= 0.72) return '较高';
  if (c >= 0.5) return '中等';
  return '偏低';
}

/** 无教师经验时的框架式回答 */
function frameworkAnswer(question) {
  const hints = SUBJECT_HINTS[question.subject] || GENERIC_HINTS;
  const lines = [];
  lines.push('**这个问题还没有一线教师回答过。** 下面是我基于教学常识给出的初步框架，你可以先照着试一试；教师回答后，我会重新学习并更新答案。');
  lines.push('');
  lines.push('**先把问题拆开**');
  lines.push(`- 你真正想解决的是：${clip(question.title, 40)} 背后的哪一个具体环节？`);
  lines.push('- 这个问题发生在课堂的哪个阶段（导入 / 新授 / 练习 / 收尾 / 课后）？');
  lines.push('- 涉及的是"我怎么做"，还是"学生怎么反应"？');
  lines.push('');
  lines.push('**通用做法**');
  for (const h of hints) lines.push(`- ${h}`);
  lines.push('');
  lines.push('**建议补充的信息**：班级学段、学科、你已经试过什么、效果如何。信息越具体，教师越容易给出可执行的回答。');
  lines.push('');
  lines.push('> 已进入「待教师回答」队列。教师写下回答后，这条经验会进入知识库，同类问题就能被直接解答。');
  return lines.join('\n');
}

/** 有教师经验时：整合 + 引用 */
function groundedAnswer(question, hits) {
  const lines = [];

  const cleanSentence = (s) =>
    s
      .replace(/^(补一个|补充一个|再补一个|另外补一点)[^。！？]{0,12}?[：:]\s*/, '')
      .replace(/^[，,、]\s*/, '');

  const pickLead = () => {
    const body = String(hits[0].entry.body || '');
    const firstChunk = body.split(/[。\n]/)[0].replace(/^\s*[-*>#\d.、)]+\s*/, '').replace(/\*\*/g, '').trim();
    const leadMark = firstChunk.match(/^(先说结论|结论|核心观点)[：:]\s*(.+)$/);
    if (leadMark && leadMark[2].length >= 6) return clip(leadMark[2], 92);
    const sents = splitSentences(body).map(cleanSentence);
    const good = sents.find((s) => !META_SENTENCE.test(s) && s.length >= 14);
    return clip(good || sents[0] || question.title, 92);
  };

  const scoreSentence = (s) => {
    let score = Math.min(s.length, 80);
    if (ACTION_HINT.test(s)) score += 22;
    if (/\d|一|二|三|四|五/.test(s)) score += 6;
    if (META_SENTENCE.test(s)) score -= 60;
    if (/[：:]$/.test(s)) score -= 40;
    return score;
  };

  lines.push(`**速答**：${pickLead()}`);
  lines.push('');
  lines.push('**一线教师是这么做的**');

  const used = new Set();
  for (const hit of hits.slice(0, 3)) {
    const sents = splitSentences(hit.entry.body).map(cleanSentence).filter((s) => !used.has(s));
    const ranked = sents
      .map((s, i) => ({ s, i, score: scoreSentence(s) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, hit === hits[0] ? 3 : 2)
      .sort((a, b) => a.i - b.i);
    for (const r of ranked) {
      if (used.has(r.s)) continue;
      used.add(r.s);
      lines.push(`- ${clip(r.s, 96)}　—　${teacherLabel(hit)}`);
    }
  }

  lines.push('');
  lines.push('**一点提醒**：这些做法来自真实课堂，但班级学情不同。建议先挑一条最容易上手的试一次，再根据学生的反应调整——试完回到这里补一句你的结果，下一个人就能看到更完整的经验。');
  lines.push('');
  const srcs = hits
    .slice(0, 3)
    .map((h) => `《${h.entry.title}》`)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .join('、');
  lines.push(`> 本回答由 AI 综合 ${hits.length} 条一线教师经验生成 · 参考：${srcs}`);
  return lines.join('\n');
}

function composeLocal(question, hits) {
  const confidence = confidenceOf(hits);
  const text = hits.length ? groundedAnswer(question, hits) : frameworkAnswer(question);
  return {
    text,
    confidence,
    confidenceLabel: labelOf(confidence),
    sources: hits.slice(0, 3).map((h) => ({
      questionId: h.entry.questionId,
      answerId: h.entry.answerId,
      title: h.entry.title,
      teacher: h.entry.teacherName,
      school: h.entry.school || '',
      sim: Number(h.sim.toFixed(3)),
    })),
    provider: 'local',
    model: '青蓝知识引擎 v1',
  };
}

/* ------------------------------ 大模型接入 ------------------------------ */

function llmConfigured(cfg) {
  return Boolean(cfg && cfg.apiKey);
}

async function composeWithLLM(question, hits, cfg) {
  const ctx = hits
    .map(
      (h, i) =>
        `【经验 ${i + 1}】来自${h.entry.teacherName || '教师'}${h.entry.school ? `（${h.entry.school}）` : ''}，回答《${h.entry.title}》：\n${h.entry.body}`
    )
    .join('\n\n');

  const system = [
    '你是"青蓝桥"平台的 AI 助教，服务对象是师范生（未来的教师）。',
    '你的知识来源只有一个：平台上一线教师已经写下的回答。你必须优先、显式地复用这些经验，不要编造教师没说过的话。',
    '输出用简体中文，Markdown 格式，结构为：**速答**（1-2 句结论）→ **一线教师是这么做的**（分条，每条末尾用"—— 教师名·学校"标注来源）→ **可以这样落地**（2-3 条可执行动作）→ 结尾用 "> 本回答综合了 N 条一线教师经验" 说明来源。',
    '如果教师经验不足以回答问题，就明确说"目前平台还没有相关教师经验"，再给出通用思路，并邀请教师补充。全文控制在 400 字以内，不要客套话。',
  ].join('\n');

  const user = `师范生的问题（学科：${question.subject || '未填'}）：${question.title}\n${question.body || ''}\n\n平台已积累的教师经验：\n${ctx || '（暂无）'}`;

  const base = (cfg.baseUrl || 'https://api.deepseek.com/v1').replace(/\/$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model || 'deepseek-chat',
      temperature: 0.4,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${await res.text().catch(() => '')}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('LLM 返回为空');
  const confidence = confidenceOf(hits);
  return {
    text,
    confidence,
    confidenceLabel: labelOf(confidence),
    sources: hits.slice(0, 3).map((h) => ({
      questionId: h.entry.questionId,
      answerId: h.entry.answerId,
      title: h.entry.title,
      teacher: h.entry.teacherName,
      school: h.entry.school || '',
      sim: Number(h.sim.toFixed(3)),
    })),
    provider: 'llm',
    model: cfg.model || 'deepseek-chat',
  };
}

/**
 * 对外主入口：给定问题，返回 AI 回答
 * @returns {Promise<{text,confidence,confidenceLabel,sources,provider,model,hits}>}
 */
async function answer(question, index, cfg) {
  const query = `${question.title} ${question.title} ${question.body || ''} ${question.subject || ''}`;
  const hits = index.search(query, { limit: 4, minSim: 0.12 });
  let result;
  if (llmConfigured(cfg)) {
    try {
      result = await composeWithLLM(question, hits, cfg);
    } catch (err) {
      result = composeLocal(question, hits);
      result.note = `大模型调用失败，已回退到本地知识引擎：${err.message}`;
    }
  } else {
    result = composeLocal(question, hits);
  }
  return { ...result, hits };
}

module.exports = { tokenize, KnowledgeIndex, answer, confidenceOf, labelOf, splitSentences };

'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { KnowledgeIndex, answer: aiAnswer, labelOf } = require('./ai');
const { buildSeed } = require('./seed');
const remote = require('./remote');

// 云主机上把 DATA_DIR 指到挂载盘（如 /data），本地默认 ./data
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const hash = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
const uid = (p) => `${p}_${crypto.randomBytes(5).toString('hex')}`;

class Store {
  constructor() {
    this.db = null;
    this.index = new KnowledgeIndex([]);
    this._timer = null;
    this.config = this.loadConfig();
  }

  loadConfig() {
    const cfg = { apiKey: '', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', siteName: '青蓝桥' };
    try {
      const file = path.join(DATA_DIR, 'config.json');
      if (fs.existsSync(file)) Object.assign(cfg, JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
      /* 配置损坏时忽略 */
    }
    if (process.env.AI_API_KEY) cfg.apiKey = process.env.AI_API_KEY;
    if (process.env.AI_BASE_URL) cfg.baseUrl = process.env.AI_BASE_URL;
    if (process.env.AI_MODEL) cfg.model = process.env.AI_MODEL;
    return cfg;
  }

  async init() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    let loaded = null;
    if (fs.existsSync(DB_FILE)) {
      try {
        loaded = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      } catch (e) {
        console.error('[store] 本地数据文件损坏：', e.message);
      }
    }
    // 本地没有（或已损坏）时先试远端：免费云主机重启会清空磁盘，靠这一步把数据接回来
    if (!loaded && remote.enabled) {
      try {
        const pulled = await remote.pull();
        if (pulled) {
          loaded = pulled;
          console.log('[store] 已从远端存储恢复数据');
        }
      } catch (e) {
        console.error('[store] 远端恢复失败：', e.message);
      }
    }
    if (loaded) {
      this.db = loaded;
      this.db.tokens = this.db.tokens || {};
      this.db.knowledge = this.db.knowledge || [];
      this.db.events = this.db.events || [];
    } else {
      this.db = await this.seed();
      await this.saveNow();
    }
    this.rebuildIndex();
  }

  async seed() {
    const { users, questions } = buildSeed();
    const db = { version: 1, createdAt: new Date().toISOString(), users: [], questions, tokens: {}, knowledge: [], events: [] };
    for (const u of users) {
      const salt = crypto.randomBytes(8).toString('hex');
      db.users.push({ ...u, salt, password: undefined, passwordHash: hash(u.password, salt), createdAt: new Date().toISOString() });
    }
    this.db = db;
    // 把教师回答沉淀成知识
    for (const q of questions) {
      q.answers = (q.answers || []).map((a) => ({ ...a, votes: a.votes || [] }));
      for (const a of q.answers) this.learn(q, a, { silent: true });
    }
    this.rebuildIndex();
    // 为每个问题生成"AI 初答"（模拟平台已运行一段时间）
    for (const q of questions) {
      await this.generateAiAnswer(q, { silent: true });
      // 外部整理的议题卡片自带置信度与 AI 提示，按卡片口径校准展示
      const ov = q.aiOverride;
      if (ov) {
        if (ov.text) {
          q.aiAnswer.text = ov.text;
          q.aiAnswer.sources = [];
          q.aiAnswer.selfSources = 0;
        }
        if (typeof ov.confidence === 'number') {
          const c = Math.max(0.2, Math.min(0.95, ov.confidence));
          q.aiAnswer.confidence = Number(c.toFixed(3));
          q.aiAnswer.confidenceLabel = labelOf(c);
        }
        delete q.aiOverride;
      }
    }
    // 补一份时间线动态，让首页看起来像真的在运转
    const events = [];
    questions.forEach((q, qi) => {
      const author = db.users.find((u) => u.id === q.authorId);
      events.push({
        id: `e_seed_q${qi}`,
        type: 'question',
        at: q.createdAt,
        questionId: q.id,
        questionTitle: q.title,
        note: `${author ? author.name : '一位师范生'} 发起了议题《${q.title}》`,
      });
      (q.answers || []).forEach((a, ai) => {
        const t = db.users.find((u) => u.id === a.authorId);
        events.push({
          id: `e_seed_a${qi}_${ai}`,
          type: 'learn',
          at: a.createdAt,
          questionId: q.id,
          questionTitle: q.title,
          answerId: a.id,
          teacherName: t ? t.name : '教师',
          note: `AI 已吸收并沉淀 ${t ? t.name : '一位教师'} 老师关于《${q.title}》的解答经验`,
        });
      });
    });
    events.sort((a, b) => new Date(a.at) - new Date(b.at));
    db.events.push(...events);
    return db;
  }

  /* ------------------------------ 持久化 ------------------------------ */

  save() {
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.saveNow();
    }, 200);
  }

  async saveNow() {
    // 串行化写入，避免并发 rename 互相踩踏
    this._queue = (this._queue || Promise.resolve())
      .then(async () => {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        this._seq = (this._seq || 0) + 1;
        const tmp = `${DB_FILE}.${process.pid}.${this._seq}.tmp`;
        await fs.promises.writeFile(tmp, JSON.stringify(this.db, null, 2), 'utf8');
        await fs.promises.rename(tmp, DB_FILE);
        // 配置了远端存储就顺带同步一份；失败只记日志，不影响本地写入
        if (remote.enabled) await remote.push(this.db);
      })
      .catch((e) => console.error('[save failed]', e.message));
    return this._queue;
  }

  /* ------------------------------ 用户 ------------------------------ */

  createUser({ name, password, role, school, subject, years, title, bio }) {
    const salt = crypto.randomBytes(8).toString('hex');
    const user = {
      id: uid('u'),
      name: String(name).trim(),
      salt,
      passwordHash: hash(password, salt),
      role: role === 'teacher' ? 'teacher' : 'student',
      school: school || '',
      subject: subject || '',
      years: Number(years) || 0,
      title: title || (role === 'teacher' ? '教师' : '师范生'),
      bio: bio || '',
      createdAt: new Date().toISOString(),
    };
    this.db.users.push(user);
    this.save();
    return user;
  }

  findUserByName(name) {
    return this.db.users.find((u) => u.name === String(name).trim());
  }

  verify(user, password) {
    return user && user.passwordHash === hash(password, user.salt);
  }

  publicUser(u) {
    if (!u) return null;
    return {
      id: u.id,
      name: u.name,
      role: u.role,
      school: u.school,
      subject: u.subject,
      years: u.years,
      title: u.title,
      bio: u.bio,
    };
  }

  issueToken(userId) {
    const t = crypto.randomBytes(18).toString('hex');
    this.db.tokens[t] = { userId, at: Date.now() };
    this.save();
    return t;
  }

  userByToken(token) {
    const rec = token && this.db.tokens[token];
    if (!rec) return null;
    return this.db.users.find((u) => u.id === rec.userId) || null;
  }

  /* ------------------------------ 知识沉淀 ------------------------------ */

  learn(question, ans, opts = {}) {
    const teacher = this.db.users.find((u) => u.id === ans.authorId);
    const entry = {
      id: uid('k'),
      questionId: question.id,
      answerId: ans.id,
      title: question.title,
      body: ans.body,
      subject: question.subject || '通识',
      tags: question.tags || [],
      teacherId: ans.authorId,
      teacherName: teacher?.name || '匿名教师',
      school: teacher?.school || '',
      createdAt: ans.createdAt || new Date().toISOString(),
      accepted: Boolean(ans.accepted),
      uses: 0,
    };
    this.db.knowledge.push(entry);
    if (!opts.silent) {
      this.db.events.push({
        id: uid('e'),
        type: 'learn',
        at: new Date().toISOString(),
        questionId: question.id,
        questionTitle: question.title,
        answerId: ans.id,
        teacherName: entry.teacherName,
        note: `AI 已吸收并沉淀 ${entry.teacherName} 老师关于《${question.title}》的解答经验`,
      });
    }
    return entry;
  }

  rebuildIndex() {
    this.index = new KnowledgeIndex(this.db.knowledge);
  }

  async generateAiAnswer(question, opts = {}) {
    const res = await aiAnswer(
      { id: question.id, title: question.title, body: question.body, subject: question.subject },
      this.index,
      this.config
    );
    for (const h of res.hits || []) {
      const k = this.db.knowledge.find((x) => x.id === h.entry.id);
      if (k) k.uses = (k.uses || 0) + 1;
    }
    const prev = question.aiAnswer;
    question.aiAnswer = {
      text: res.text,
      confidence: Number(res.confidence.toFixed(3)),
      confidenceLabel: res.confidenceLabel,
      sources: res.sources,
      selfSources: (res.sources || []).filter((s) => s.questionId === question.id).length,
      calibrated: Boolean(prev && prev.calibrated),
      calibratedBy: prev ? prev.calibratedBy : '',
      provider: res.provider,
      model: res.model,
      createdAt: new Date().toISOString(),
      note: res.note || '',
    };
    if (!opts.silent) {
      this.db.events.push({
        id: uid('e'),
        type: 'answer',
        at: new Date().toISOString(),
        questionId: question.id,
        questionTitle: question.title,
        note: `AI 生成初步推演（置信度 ${Math.round(res.confidence * 100)}%）`,
      });
    }
    this.save();
    return question.aiAnswer;
  }

  /* ------------------------------ 视图 ------------------------------ */

  questionView(q, { full = false } = {}) {
    const author = this.db.users.find((u) => u.id === q.authorId);
    const answers = (q.answers || []).map((a) => {
      const u = this.db.users.find((x) => x.id === a.authorId);
      return {
        id: a.id,
        body: a.body,
        createdAt: a.createdAt,
        votes: (a.votes || []).length,
        accepted: Boolean(a.accepted),
        author: this.publicUser(u) || { name: '匿名用户', role: 'teacher', school: '' },
      };
    });
    const base = {
      id: q.id,
      title: q.title,
      subject: q.subject,
      tags: q.tags || [],
      createdAt: q.createdAt,
      views: q.views || 0,
      votes: (q.votes || []).length,
      author: this.publicUser(author) || { name: '匿名用户', role: 'student', school: '' },
      answerCount: answers.length,
      teacherAnswered: answers.some((a) => a.author.role === 'teacher'),
      accepted: answers.some((a) => a.accepted),
      aiConfidence: q.aiAnswer?.confidence || 0,
      learnedCount: this.db.knowledge.filter((k) => k.questionId === q.id).length,
    };
    if (!full) {
      base.excerpt = String(q.body || '').slice(0, 120);
      base.aiPreview =
        q.aiAnswer && q.aiAnswer.confidence >= 0.45
          ? String(q.aiAnswer.text)
              .replace(/[#*>]/g, '')
              .replace(/速答[:：]/g, '')
              .replace(/一线教师是这么做的/g, '')
              .replace(/^\s*-\s*/gm, '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 90)
          : '';
      return base;
    }
    return {
      ...base,
      body: q.body,
      aiAnswer: q.aiAnswer || null,
      answers,
      similar: this.similarFor(q),
      knowledge: this.db.knowledge
        .filter((k) => k.questionId === q.id)
        .map((k) => ({ id: k.id, teacherName: k.teacherName, school: k.school, uses: k.uses, createdAt: k.createdAt })),
    };
  }

  similarFor(q) {
    const hits = this.index.search(`${q.title} ${q.title} ${q.body || ''}`, {
      limit: 6,
      minSim: 0.06,
      excludeQuestionId: q.id,
    });
    return hits
      .filter((h) => h.entry.questionId !== q.id && this.db.questions.some((x) => x.id === h.entry.questionId))
      .slice(0, 4)
      .map((h) => {
        const target = this.db.questions.find((x) => x.id === h.entry.questionId);
        return { id: target.id, title: target.title, subject: target.subject, sim: Number(h.sim.toFixed(3)), teacher: h.entry.teacherName };
      });
  }

  stats() {
    const db = this.db;
    const teacherAnswers = db.questions.reduce(
      (n, q) => n + (q.answers || []).filter((a) => this.db.users.find((u) => u.id === a.authorId)?.role === 'teacher').length,
      0
    );
    const reused = db.knowledge.reduce((n, k) => n + (k.uses || 0), 0);
    const withTeacher = db.questions.filter((q) => (q.answers || []).length > 0).length;
    const covered = db.questions.filter((q) => q.aiAnswer && q.aiAnswer.sources && q.aiAnswer.sources.length).length;
    const bySubject = {};
    for (const k of db.knowledge) bySubject[k.subject] = (bySubject[k.subject] || 0) + 1;
    return {
      questions: db.questions.length,
      teachers: db.users.filter((u) => u.role === 'teacher').length,
      students: db.users.filter((u) => u.role === 'student').length,
      knowledge: db.knowledge.length,
      teacherAnswers,
      reused,
      coverRate: db.questions.length ? Math.round((covered / db.questions.length) * 100) : 0,
      answeredQuestions: withTeacher,
      avgConfidence: (() => {
        const arr = db.questions.filter((q) => q.aiAnswer).map((q) => q.aiAnswer.confidence);
        return arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) : 0;
      })(),
      bySubject,
      provider: this.config.apiKey ? `大模型（${this.config.model}）+ 知识库` : '本地知识引擎（未接入大模型）',
    };
  }
}

module.exports = new Store();

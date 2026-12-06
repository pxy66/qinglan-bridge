'use strict';
/**
 * 把本地 data/db.json 里的示例问答，替换成 lib/seed.js 里重写后的教研体文案，
 * 并按新文案重建知识库、重算 AI 初答。只在本地跑，线上由 seed.js 直接生效。
 */
const path = require('path');
const store = require('../lib/store');
const { buildSeed } = require('../lib/seed');

(async () => {
  if (typeof store.init === 'function') await store.init();
  const seed = buildSeed();
  const db = store.db;

  const oldUses = new Map();
  for (const k of db.knowledge || []) oldUses.set(k.answerId, k.uses || 0);

  let qHit = 0, aHit = 0, uHit = 0;

  for (const su of seed.users) {
    const u = db.users.find((x) => x.id === su.id);
    if (u && su.bio) { u.bio = su.bio; uHit++; }
  }

  const seededIds = seed.questions.map((q) => q.id);
  db.knowledge = (db.knowledge || []).filter((k) => !seededIds.includes(k.questionId));

  for (const sq of seed.questions) {
    const q = db.questions.find((x) => x.id === sq.id);
    if (!q) continue;
    q.title = sq.title;
    q.body = sq.body;
    q.tags = sq.tags;
    q.subject = sq.subject;
    qHit++;
    for (const sa of sq.answers) {
      const a = q.answers.find((x) => x.id === sa.id);
      if (!a) continue;
      a.body = sa.body;
      aHit++;
      const entry = store.learn(q, a, { silent: true });
      entry.uses = oldUses.get(a.id) || 0;
      entry.createdAt = a.createdAt;
    }
  }

  store.rebuildIndex();

  for (const q of db.questions) {
    if (!seededIds.includes(q.id)) continue;
    await store.generateAiAnswer(q, { silent: true });
  }

  await store.saveNow();
  console.log(JSON.stringify({ questions: qHit, answers: aHit, users: uHit, knowledge: db.knowledge.length }, null, 2));
  process.exit(0);
})().catch((e) => {
  console.error('FAILED', e.message);
  process.exit(1);
});

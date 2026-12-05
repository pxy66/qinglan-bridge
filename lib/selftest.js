'use strict';
/* 端到端自测：提问 → AI 初答 → 教师回答 → AI 学习 → 相似新问题复用经验 */
const BASE = 'http://localhost:4173';

async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

(async () => {
  const before = (await call('/api/stats')).data;
  console.log('初始：知识', before.knowledge, '复用', before.reused);

  const teacher = (await call('/api/login', { method: 'POST', body: { name: '林晚照', password: '123456' } })).data;
  const student = (await call('/api/login', { method: 'POST', body: { name: '苏晓', password: '123456' } })).data;
  console.log('登录教师:', !!teacher.token, '学生:', !!student.token);

  const q1 = (
    await call('/api/questions', {
      method: 'POST',
      token: student.token,
      body: {
        title: '实习第一次开家长会，不知道该讲什么',
        body: '下周要跟着指导老师开一次家长会，可能要我讲五分钟。面对四十多个家长特别没底，有没有一个能照着说的框架？',
        subject: '班主任',
        tags: '家长会, 班主任工作',
      },
    })
  ).data;
  console.log('新问题', q1.id, 'AI 置信度', q1.aiAnswer.confidence, '来源数', q1.aiAnswer.sources.length);
  console.log(q1.aiAnswer.text.split('\n').slice(0, 3).join(' | '));

  const answerBody =
    '先说结论：家长会不是汇报会，是让家长知道"接下来要一起做什么"。我一般会按四段来讲。第一段用三分钟说清这学期班级的一个重点，只讲一个，别铺开。第二段讲清楚家长能配合的三件具体小事，比如每天检查一次作业签字、晚上九点后不打断孩子、周末留出两小时阅读。第三段留出十分钟让家长提问，把问题记在黑板上，能量化的当场给数据。第四段收尾时给一个明确的联系方式和时间窗口，不要承诺"随时找我"。记住：家长最想听的是"我的孩子怎么样"，所以每段里都要有一个具体的孩子例子，但不要点名批评。';
  const afterAnswer = (
    await call(`/api/questions/${q1.id}/answers`, { method: 'POST', token: teacher.token, body: { body: answerBody } })
  ).data;
  console.log('教师回答后：回答数', afterAnswer.answers.length, 'AI 置信度', afterAnswer.aiAnswer.confidence, '校准', afterAnswer.aiAnswer.calibrated);

  const stats2 = (await call('/api/stats')).data;
  console.log('回答后：知识', stats2.knowledge, '复用', stats2.reused);

  // 相似的新问题：AI 应该直接引用刚才那条经验
  const q2 = (
    await call('/api/questions', {
      method: 'POST',
      token: student.token,
      body: {
        title: '家长会上被家长追问孩子成绩下滑，怎么回应',
        body: '家长会讲到一半，有家长当场问我"我家孩子这次怎么掉了二十名"，全场都安静了。这种情况怎么接？',
        subject: '班主任',
        tags: '家长会, 家校沟通',
      },
    })
  ).data;
  console.log('\n相似问题 AI 置信度', q2.aiAnswer.confidence, '来源：', q2.aiAnswer.sources.map((s) => s.title));
  console.log(q2.aiAnswer.text.split('\n').slice(0, 5).join('\n'));

  const rl = (await call(`/api/questions/${q1.id}/relearn`, { method: 'POST' })).data;
  console.log('\n重新生成后版本数', (rl.aiAnswer.history || []).length, '置信度', rl.aiAnswer.confidence);

  const kb = (await call('/api/knowledge')).data;
  console.log('知识库条目', kb.total, '最新一条被复用', kb.items[0].uses, '次');
})();

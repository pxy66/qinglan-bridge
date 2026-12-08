'use strict';
/** seed.js —— 首次启动时写入的示例内容（可直接在页面上删除/替换） */

const { BANK } = require('./bank');

const now = Date.now();
const H = 3600 * 1000;
const D = 24 * H;
const at = (ms) => new Date(ms).toISOString();

const USERS = [
  {
    id: 'u_lin',
    name: '林晚照',
    password: '123456',
    role: 'teacher',
    subject: '语文',
    school: '杭州市第二中学',
    years: 12,
    title: '高级教师',
    bio: '教了十二年语文，带过六届毕业班。课上得慢，习惯让学生把话说完。',
  },
  {
    id: 'u_chen',
    name: '陈立',
    password: '123456',
    role: 'teacher',
    subject: '数学',
    school: '南京市第九中学',
    years: 8,
    title: '一级教师',
    bio: '数学老师，区学科带头人。常年带实习生，喜欢琢磨一节课的时间怎么分。',
  },
  {
    id: 'u_wang',
    name: '王砚青',
    password: '123456',
    role: 'teacher',
    subject: '班主任',
    school: '成都市第七中学',
    years: 15,
    title: '高级教师',
    bio: '做了十五年班主任。处理过的事比教材厚，愿意把没处理好的也讲出来。',
  },
  {
    id: 'u_gu',
    name: '顾清和',
    password: '123456',
    role: 'teacher',
    subject: '英语',
    school: '苏州市第三中学',
    years: 10,
    title: '高级教师',
    bio: '教英语十年，做过两轮备课组长。喜欢把教材里的句子拆开，让学生自己拼回去。',
  },
  {
    id: 'u_su',
    name: '苏晓',
    password: '123456',
    role: 'student',
    subject: '汉语言文学',
    school: '华东师范大学 · 大三',
    years: 0,
    title: '师范生',
    bio: '汉语言文学专业，下学期去附中实习，最近在补课标和教材。',
  },
];

const QUESTIONS = [
  {
    id: 'q_1001',
    title: '第一次上台讲课，紧张到声音发抖，有什么办法能稳一点？',
    body: '下周去实习学校上第一节课，试讲的时候对着同学都紧张，声音发抖、手心出汗，讲到一半脑子会突然空白。我不想在学生面前露怯，但越提醒自己别紧张，反而抖得越厉害。',
    subject: '语文',
    tags: ['教学实习', '课堂表达', '心理调适'],
    authorId: 'u_su',
    createdAt: at(now - 6 * D),
    views: 428,
    votes: ['u_chen', 'u_wang'],
    answers: [
      {
        id: 'a_2001',
        authorId: 'u_lin',
        createdAt: at(now - 6 * D + 5 * H),
        body:
          '这个我有点体会。带实习生的时候遇到过一个女孩，跟你情况差不多，试讲时声音发飘，越提醒自己越抖。\n后来我们试了几个办法，有的管用，有的只能缓一缓。\n最管用的是提前十分钟到教室，站到讲台上把课件从头翻一遍，把座位、黑板位置、投影遥控器先摸熟。人在陌生的位置上容易紧张，站熟了会好一些。\n再就是把开场三分钟写成固定动作：点名、报课题、写板书标题。这三件事不用临场想，手上有事，注意力就从"别人在看我"挪开了。\n声音发抖的时候，我一般不建议压着，反而把音量放大一档。低音量下抖得最明显，放大以后学生基本听不出来 —— 这个我自己试过。\n目光可以缩到三个点：前排左中右各一个学生，轮流看，比扫视全班稳。\n说实话，这些办法只能让人"看起来稳"，心跳还是会快。我第一次上课前在走廊站了五分钟才进去。\n有个细节可以留意：抖得厉害的时候，宁可停两秒喝口水，也别硬撑着往下念，学生对这两秒其实不太在意。\n后来那个实习生上完课跟我说，最紧张的是前五分钟，过了就顺了。所以你把注意力放在"熬过前五分钟"上，可能比要求自己整节课都从容更实际。',
        votes: ['u_su', 'u_chen', 'u_wang'],
        accepted: true,
      },
      {
        id: 'a_2002',
        authorId: 'u_chen',
        createdAt: at(now - 5 * D),
        body:
          '补一条。我头两年上课也抖，后来发现跟准备程度关系没那么大，跟"手上有没事可做"关系更大。\n我的笨办法是提前把板书设计画在一张纸上，上课前用粉笔在黑板角落轻轻打好格，讲的时候照着格子写。有动作，注意力就不在自己身上了。\n另外第一节课的目标别定太多。我带实习生一般建议只定三个：讲清一个知识点、提三个问题、留五分钟练习。目标少了，脑子不容易空。\n也有不管用的时候。有一次借班上课，教室布局不熟，投影还坏了，前五分钟全乱。那种情况只能先稳住学生，把内容往后压，硬撑反而更糟。',
        votes: ['u_su'],
        accepted: false,
      },
    ],
  },
  {
    id: 'q_1002',
    title: '教案写得很详细，可一节课根本走不完，该怎么取舍？',
    body: '我的教案写了八页，每个环节都设计好了，结果课堂上刚讲完新授就下课，练习完全没做。指导老师说我是"什么都想要"。一节课到底该放多少内容，怎么判断哪些可以删？',
    subject: '语文',
    tags: ['教案设计', '课堂节奏'],
    authorId: 'u_su',
    createdAt: at(now - 5 * D - 3 * H),
    views: 316,
    votes: ['u_lin'],
    answers: [
      {
        id: 'a_2003',
        authorId: 'u_lin',
        createdAt: at(now - 4 * D),
        body:
          '我头两年也是这样，教案写到七八页，每个环节都舍不得删，结果每次都是新授讲完就下课。\n后来指导我的老教师说了一句：教案不是剧本，是预算。\n具体做法是按时间分块：导入 5 分钟、新授 20 分钟、练习 12 分钟、收尾 8 分钟，每个环节只写一件"必须完成的事"。写不出这一件事的环节，基本可以删掉。\n上课时我会把手表放在讲台右上角能看到的地方。跑到 25 分钟还没进练习，后面的拓展活动就直接砍，不在现场临时调，越调越乱。\n效果是练习时间从几乎没有，慢慢稳定到十分钟左右。\n但也有过头的时候。有一阵子我砍得太狠，一节课只剩两个环节，后半节学生没事做，开始讲话。所以"少"不是目的，节奏匀才要紧。\n现在我的教案一般两页，右边留一列空白，课后把实际用时写上去。写满一个单元，你对时间的判断会准不少。\n单元进度压力大的时候还是会走不完，这个我也没有特别好的办法，通常把拓展内容改成课后选做。',
        votes: ['u_su', 'u_chen'],
        accepted: true,
      },
    ],
  },
  {
    id: 'q_1003',
    title: '学生突然问了一个我不会的问题，怎么处理才不尴尬？',
    body: '实习听课的时候见过一次，学生问了个偏门的问题，那位老师愣了几秒才接过去。我自己知识储备也不够，很怕被问住。当场应该怎么回应，才不会让学生觉得老师不行？',
    subject: '通识',
    tags: ['课堂应变', '师生关系'],
    authorId: 'u_su',
    createdAt: at(now - 4 * D - 8 * H),
    views: 672,
    votes: ['u_lin', 'u_wang', 'u_chen'],
    answers: [
      {
        id: 'a_2004',
        authorId: 'u_wang',
        createdAt: at(now - 3 * D),
        body:
          '被学生问住是常事，我教了十五年也还会有。\n我一般会说：这个问题问得好，我需要查一下准确的说法，下节课开头用三分钟回答你。\n关键是后面那句要兑现。我有一次随口答应，后来忙忘了，那个学生在周记里写了一句"老师说要回答我的，后来没讲"。这件事我记了很久。\n如果问题跟本节课关系不大，我会请学生先说说自己的想法。很多时候他的思路就是现成的课堂资源，说不清楚也没关系，可以请他写在黑板角落的"待解问题"区，谁查到了谁来讲。\n我们班那块区域用了两年，攒下来的问题比我事先准备的素材还多。\n要提醒的是，这个办法对低年级不一定适用，他们容易把"老师不会"理解成"老师不行"。初中以上问题不大，反而会觉得老师实在。\n还有一点，不要当场硬编一个答案。学生听得出来，一旦被戳穿，比说"我查一下"要难收拾得多。',
        votes: ['u_su', 'u_lin', 'u_chen'],
        accepted: true,
      },
    ],
  },
  {
    id: 'q_1004',
    title: '一节 45 分钟的数学新课，导入应该怎么设计？',
    body: '看了很多"情境导入"的案例，自己设计的时候总觉得生硬，学生一眼看出是老师编的。数学课的导入到底该怎么做？是不是每节课都需要导入？',
    subject: '数学',
    tags: ['课堂导入', '教学设计'],
    authorId: 'u_su',
    createdAt: at(now - 3 * D - 6 * H),
    views: 509,
    votes: ['u_lin'],
    answers: [
      {
        id: 'a_2005',
        authorId: 'u_chen',
        createdAt: at(now - 2 * D),
        body:
          '情境导入的案例我也看了不少，自己用起来常常别扭，后来索性少用。\n现在多数时候是从作业错题里挑一道，改成一个暂时算不出来的问题。讲无理数那次，先让每人量自己数学书的对角线，量出来 26.3、26.4 都有，再用勾股定理算，算出来是 26.4 左右但不整齐。量出来的数和算出来的对不上，缺口就有了。\n这样做有两个好处：问题来自他们自己的手，不是老师编的；错误是真实的，讨论起来有话说。\n时间上我控制在三分钟以内。导入超过五分钟就会挤掉练习，这条我吃过亏，有一次讲了七分钟的故事，后面练习只做了两道题。\n还有一点，导入最好在课末回收。讲完新内容再回到那个问题，让学生自己说"现在能算了"，比老师总结有用。\n不过也不是每节课都需要导入。函数单调性那节我直接给了一张表格让他们找规律，没有情境，效果也不差。这个可能跟班级习惯有关，值得再试。\n另外，测量误差大的时候反而绕远。有一次学生量出来的数偏差太多，解释误差比讲新课还费时间，所以量具要提前试一遍。',
        votes: ['u_su', 'u_wang'],
        accepted: true,
      },
    ],
  },
  {
    id: 'q_1005',
    title: '实习期间怎么和指导老师相处，才能真的学到东西？',
    body: '听说有的指导老师很忙，基本不管实习生，就是让改作业、看自习。我想珍惜这次实习，但不知道怎么开口请教才不显得麻烦人。',
    subject: '通识',
    tags: ['教育实习', '教师成长'],
    authorId: 'u_su',
    createdAt: at(now - 2 * D - 5 * H),
    views: 388,
    votes: ['u_lin', 'u_wang'],
    answers: [],
  },
  {
    id: 'q_1006',
    title: '班里有学生总不交作业，家访后家长也不配合，怎么办？',
    body: '实习班主任遇到的真实情况：一个男生连续两周不交作业，问他就说"忘了"，家访时家长说"我们管不了，交给老师了"。这种情况还有办法吗？',
    subject: '班主任',
    tags: ['班级管理', '家校沟通'],
    authorId: 'u_su',
    createdAt: at(now - 26 * H),
    views: 241,
    votes: [],
    answers: [],
  },
];

/**
 * 把外部整理的议题库（lib/bank.js）转成标准议题结构：
 * 统一挂在师范生苏晓名下，时间线错开到最近一个月内，精答沉淀为知识条目。
 */
function bankQuestions() {
  const teachers = USERS.filter((u) => u.role === 'teacher').map((u) => u.id);
  return BANK.map((b, i) => {
    const created = now - b.days * D + ((i % 4) * 2 + 1) * H;
    const q = {
      id: b.id,
      title: b.title,
      body: b.body,
      subject: b.subject,
      tags: b.tags,
      authorId: 'u_su',
      createdAt: at(created),
      views: Math.round(90 + b.confidence * 420 + (26 - b.days) * 4),
      votes: teachers.filter((_, ti) => (i + ti) % 3 === 0),
      answers: [],
      module: b.module,
      source: 'bank',
    };
    if (b.status === 'answered') {
      q.answers.push({
        id: `a_${b.id.slice(2)}`,
        authorId: b.teacher,
        createdAt: at(created + 5 * H + (i % 3) * H),
        body: b.answer,
        votes: ['u_su', b.teacher],
        accepted: true,
      });
    }
    // 待答议题没有教师经验可依，置信度归到偏低区间；
    // 卡片原始口径保留在 sourceConfidence 里，便于对照素材
    const shown =
      b.status === 'pending'
        ? Number(Math.min(0.45, Math.max(0.22, 0.24 + (b.confidence - 0.75) * 0.5)).toFixed(2))
        : b.confidence;
    q.aiOverride = { confidence: shown };
    q.sourceConfidence = b.confidence;
    if (b.hint) {
      q.aiOverride.text = [
        '**初步推演与追问**',
        '',
        b.hint,
        '',
        '> 本题暂无一线教师精答。教师的实践性回应会补上这一段，AI 也会随之更新推演。',
      ].join('\n');
    }
    return q;
  });
}

const ALL_QUESTIONS = [...QUESTIONS, ...bankQuestions()];

function buildSeed() {
  return { users: USERS, questions: ALL_QUESTIONS, at };
}

module.exports = { buildSeed, DEMO_PASSWORD: '123456' };

// 发言提示词（单一源，PC / 手机 APK 共用）—— 2026-12-06 从 server/lib/speech-agent.cjs 平移。
//
// 为什么搬到前端：手机 APK 里没有 Node，原生 ConnApi 只负责「把 systemPrompt + userPrompt
// 透传给后端 plugin-llm」；提示词若留在服务端就得再用 Java 抄一份（两份必漂移）。
// 提示词放前端 → 一个文件管所有平台，改文案不用动 Java、PC 也不用重启 8100。
// server/lib/speech-agent.cjs 只剩旧版 index.html 的 /api/conn/agent/speech 在用（遗留入口）。
//
// agent 的边界（设计文档「发言agent」节）：agent 写在本项目（提示词/编排/输出清洗），
// 后端只提供大模型通道（POST /plugin/agentRun { agentName: "plugin-llm" }）。
'use strict';

// 战斗台词的 system 提示词（角色人格 + 世界观 + 输出约束）
export const SPEECH_SYSTEM = [
  '你是文字冒险《{story}》中正在与对手格斗的角色「{name}」。',
  '',
  '# 人设',
  '{persona}',
  '',
  '# 世界观',
  '{world}',
  '',
  '# 说话方式',
  '- 就是这个角色本人在喊话：符合性格与处境，口语化，有情绪。',
  '- 格斗中的短促台词，不是旁白，不是解说，不解释剧情。',
  '- 不要写动作描写、不要写引号、不要任何前缀标签或元说明。',
  '',
  '# 输出',
  '只输出台词本身，一句话，20 字以内。不要 JSON、不要代码围栏、不要多余解释。',
].join('\n');

// 各种场合的 user 提示词。
// 局级三条（2026-12-06 用户拍板「加载中的文案和结算的文案也交给 p1 或者 p2 的角色发言」）：
//   intro = 加载期 P1 入场开场白；face = 揭幕 P2 亮相对峙叫阵（两条文案不同的保证）；
//   win   = 整局结算胜者感言（KOF 惯例：Victory Screen = 胜者台词）。
export const PROMPTS = {
  intro: {
    ask: '生死斗即将开始。',
    want: '一句符合人设与世界观的开场白',
    limit: 20,
    extra: '可以是战前叫阵、宣战、或一句立flag。',
  },
  face: {
    ask: '这一局开始了，你和对手已经在场中亮相对峙。',
    want: '一句符合人设的向对手叫阵',
    limit: 20,
    extra: '要像摆好架势后朝对手喊出的第一句话。',
  },
  random: {
    ask: '战斗正酣。',
    want: '一句随机喊出的战斗台词',
    limit: 16,
    extra: '要像交手时脱口而出的话，不要完整句子。',
  },
  win: {
    ask: '你刚赢下一场生死斗。',
    want: '一句符合人设的庆祝 / 战后感言',
    limit: 24,
    extra: '可以是对胜利的确认、对敌人的评价，或一句决心。',
  },
  // 回合发言（2026-12-05 用户需求：每回合开始/结束都要发言；回合开始时后台预生成，超时走兜底）
  roundStart: {
    ask: '新的一个回合即将开始。',
    want: '一句符合人设的回合开场白',
    limit: 18,
    extra: '要像重新摆好架势时喊出来的，可以针对对手状态。',
  },
  roundEnd: {
    ask: '这一回合刚刚分出胜负，是你赢了。',
    want: '一句符合人设的回合结束感言',
    limit: 18,
    extra: '赢下本回合的口吻：短促、有情绪。',
  },
};

/** 构造一次发言请求的入参（systemPrompt + userPrompt 交给后端 plugin-llm） */
export function buildSpeechRequest({ side, kind, role, storyName, worldText, extraContext }) {
  const persona = buildPersona(role);
  const system = SPEECH_SYSTEM
    .replace('{story}', storyName || '（未命名故事）')
    .replace('{name}', (role && role.name) || '战士')
    .replace('{persona}', persona)
    .replace('{world}', worldText || '（未提供世界观，按角色的处境自由发挥）');

  const p = PROMPTS[kind] || PROMPTS.random;
  const who = side === 'p1' ? '我方' : '对手';
  const user = [
    '【角色】' + (role && role.name || '战士') + '（' + who + '）',
    '【职业】' + ((role && role.profession) || '冒险者'),
    '【当前处境】' + p.ask,
    extraContext ? '【补充上下文】\n' + extraContext : '',
    '',
    '请说一句' + p.want + '，' + p.limit + ' 字以内。' + p.extra,
    '只输出台词本身。',
  ].filter(Boolean).join('\n');

  return {
    aiConfigKey: 'storyMiniGameModel',
    input: { systemPrompt: system, userPrompt: user },
  };
}

/** 角色人设：名称 / 职业 / 描述 / 性格标签 */
export function buildPersona(role) {
  if (!role) return '一个在末世里活下来的格斗者，寡言，眼神冷。';
  const parts = [];
  parts.push('名字：' + (role.name || '无名'));
  if (role.profession) parts.push('职业：' + role.profession);
  if (role.description) parts.push('设定：' + role.description);
  if (role.roleType === 'player') parts.push('身份：故事主角');
  if (Array.isArray(role.skills) && role.skills.length) {
    parts.push('擅长：' + role.skills.slice(0, 5)
      .map((s) => (typeof s === 'string' ? s : (s && (s.name || s.title)) || ''))
      .filter(Boolean).join('、'));
  }
  return parts.join('\n') || '一个在末世里活下来的格斗者。';
}

/** 清理模型输出：剥围栏 / 引号 / 空白，只留台词本身 */
export function cleanLine(text) {
  let t = String(text || '').trim();
  t = t.replace(/^\s*```[a-zA-Z]*\s*/, '').replace(/\s*```\s*$/, '').trim();
  t = t.replace(/^"([\s\S]*)"$/, '$1').trim();
  t = t.replace(/^["'「『](.*)["'」』]$/, '$1').trim();
  // 去掉「角色名：」这类前缀（模型偶尔会带）
  t = t.replace(/^[^：:]{1,12}[：:]\s*/, '').trim();
  // 折叠空白
  t = t.replace(/\s+/g, ' ').trim();
  return t;
}

// 战斗层组合式函数：facebar/AI 徽章/结算链/回合横幅（旧 l.6478-6744 平移）
// DOM 操作走 getElementById（组件常驻渲染，id 全在），行为口径与旧版一致。
import { onTfSignal } from './useCombatBridge.js';
import { shared } from '../state/shared.js';
import { useConnStore } from '../stores/conn.js';
import { useBattleStore } from '../stores/battle.js';
import { usePackStore } from '../stores/pack.js';
import { MUGEN } from './useSelectLogic.js';
import { hydrateImgSrcs } from './useImgSrc.js';
// 回合制换人后 P1 换了角色 → 技能条/法阵图标要跟着换（静态导入：动态 import 在打包后可能丢导出）
import { renderSkills } from './useMoves.js';
import { preloadSpellImgs } from './useSkillFx.js';
// 引擎血条头像覆盖层（盖住引擎自绘的 MUGEN 头像格）：跟头像条同进退，开局/换人一起重绘
import { renderHudAvatars, renderHudAvatarSide, installHudAvatar } from './useHudAvatar.js';

let matchSettled = false;
let settleCleanupDone = false;
let rannT = 0;
// ---- 回合制换人跟踪（2026-12-05 用户实锤：P2 第一个人被打死、第二个人上场，
//      头像条/悬浮头像/技能条仍是第一个人）----
// 口径：turns 模式一回合淘汰败方一人（平局双方各一人）。某方「已丢回合数」就是
// 该方第几个队员在场上（0 起，超出按最后一人——1 人队按 3 条命摊开时恒为同一人）。
// 数据源全是引擎现成信号：TF_OVER（每回合结束必发一次，KO/超时都算）计丢的回合，
// TF_ROUND（第 2 回合起的新回合）时把场上的人换成新队员。首回合不发 TF_ROUND。
let lostRounds = { 1: 0, 2: 0 };
let vnarrT = 0;
let vnarrAdd = 0;

/** 局文案横幅（#vnarr，2026-12-05 用户拍板「局文案显示在结算过场」）：
 *  整场结束后引擎切胜者画面（Victory Screen，enabled=1 time=300 帧≈5s，背景 system.sff g100
 *  两张层叠滚动 + 胜者 9000,2 立绘 + font2 渲染的静态英文 "Winner!"）。本横幅在其文字区
 *  （canvas y≈192/240 → bottom 14%）盖显示本局胜负旁白：
 *    agent/smart 档=beginMatch 预生成缓存（__tfMatchNarr.win/lose），失败回落手写 vsNarr；
 *    handwritten/auto=直接手写 vsNarr。
 *  时机：TF_OVER 后引擎走 over.wintime(45)+win.time(60) 链再切胜者画面 → 经验 ~2.5s 淡入、
 *  4.5s 后收；结算面板由 tf-result 轮询弹出（在其上）会自然盖住。 */
async function showVictoryNarr(winner) {
  try {
    const el = document.getElementById('vnarr');
    if (!el) return;
    const { useSettingsStore } = await import('../stores/settings.js');
    const src = useSettingsStore().battle.narrSource || 'handwritten';
    let text = '';
    if (src === 'agent' || src === 'smart') {
      const mn = window.__tfMatchNarr || {};
      text = (await (winner === 1 ? mn.win : mn.lose)) || '';
    }
    if (!text) {
      text = (await import('./survival.js')).vsNarr(winner === 1 ? 'win' : 'lose') || '';
    }
    if (!text) return;
    el.querySelector('.t').textContent = text;
    el.classList.toggle('lose', winner !== 1);
    clearTimeout(vnarrT);
    clearTimeout(vnarrAdd);
    vnarrAdd = setTimeout(() => el.classList.add('on'), 2500);
    vnarrT = setTimeout(() => el.classList.remove('on'), 2500 + 4500);
  } catch { /* 横幅失败不影响结算 */ }
}

/** [P2-lite 同页重启] 复位本模块的一次性状态（新一局必须重新结算） */
export function resetBattleSession() {
  matchSettled = false;
  settleCleanupDone = false;
  // ★ 2026-12-03 真机实锤：漏重置揭幕一次性锁 → 同页重启后 TF_FIGHT 被
  //   `if (revealBattle._done) return` 挡住 → 「加载中」遮罩永不撤，下一局卡死。
  //   整页 reload 的老链路会重建 JS 世界所以一直没暴露。
  revealBattle._done = false;
  clearTimeout(rannT);
  rannT = 0;
  lostRounds = { 1: 0, 2: 0 };   // 新一局：场上又是各自第 1 个队员
  // 局文案横幅复位（下一局的 Victory Screen 窗口重新判定）
  clearTimeout(vnarrT);
  clearTimeout(vnarrAdd);
  vnarrT = 0;
  const vn = document.getElementById('vnarr');
  if (vn) vn.classList.remove('on', 'lose');
}

export function aiLabel(v) {
  const n = Math.max(0, Math.round(Number(v) || 0));
  const nm = n <= 0 ? '练习' : n <= 1 ? '简单' : n <= 3 ? '一般' : n <= 6 ? '困难' : '地狱';
  return nm + '(' + n + ')';
}

export function showAIBadge(v) {
  const el = document.getElementById('aibad');
  if (!el) return;
  el.innerHTML = '<i>难度</i><b>' + aiLabel(v) + '</b>';
  el.classList.add('on');
  window.__tfAIBadge = aiLabel(v); // 探针观测点
}

/** facebar（旧 l.6516 faceInfo + l.6538 renderFacebar 平移）：
 *  glyph = 故事角色首字 + toonflow 头像（/api/role-avatar，webp 动图）
 *  muglyph = MUGEN 实体头像（/api/portrait，静态 png）
 *  两层叠在一起，头像挂了就盖住首字，挂了露出首字 —— 永不破图。
 *
 *  ★ 2026-12-01 修复（用户实测：战斗里 P2 的名字/头像与选人屏选的不一致）：
 *    原来 P1/P2 的**名字与故事头像**是按 conn.roster.storyChars 的 `side` 查的
 *    （故事绑定时预先分好的 p1/p2），而**实际开打的角色**是选人屏当场选的。
 *    两者不是一回事 → 选人屏选了 A，战斗里显示 B 的名字和 B 的头像。
 *    改成：按 battle.curP1/curP2（= 实际开打的那个）反查故事角色，
 *    查不到就用 charMeta.displayName + /api/portrait 兜底。
 */
function faceInfo(side) {
  const conn = useConnStore();
  const battle = useBattleStore();
  const pack = usePackStore();
  const key = side === 'p1' ? 'p1' : 'p2';
  const charId = side === 'p1' ? (battle.curP1 || '') : (battle.curP2 || '');
  const storyChars = (conn.roster && conn.roster.storyChars) || [];
  // ★ 按【实际开打的 charId】反查故事角色，不再按 side 查
  const c = storyChars.find((x) => x.charId === charId) || null;
  // 名字优先级：故事角色名 → charMeta.displayName → MUGEN 中文名 → 实体 id
  const meta = pack.charMeta && pack.charMeta[charId];
  const m = MUGEN[charId] || { glyph: (charId || '?').slice(0, 1), cn: charId, tag: '' };
  const dispName = c ? c.name
    : (meta && meta.displayName) ? meta.displayName
      : (m.cn !== charId ? m.cn : charId);
  const roleMeta = c ? ((conn.storyRoles || []).find((r) => r.name === c.name) || c) : null;
  let roleSrc = '';
  if (roleMeta && roleMeta.avatarPath) {
    const ava = roleMeta.avatarPath;
    roleSrc = /^data:image/i.test(ava) ? ava
      : '/api/role-avatar/' + ava.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/') + '?v=3';
  }
  const pq = pack.curDir ? '?pack=' + encodeURIComponent(pack.curDir) : '';
  const mugSrc = charId ? '/api/portrait/' + encodeURIComponent(charId) + pq : '';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '"': '&quot;', "'": '&#39;' }[ch]));
  return {
    // data-src + hydrateImgSrcs：原生 APK 下 <img src> 不过 fetch 劫持，
    // 先挂 data-src，由 hydrateImgSrcs 解析成 blob URL 再写回 src
    glyph: esc(dispName.slice(0, 1)) +
      (roleSrc ? '<img data-src="' + esc(roleSrc) + '" alt="" onerror="this.remove()">' : ''),
    muglyph: esc(dispName.slice(0, 1)) +
      (mugSrc ? '<img data-src="' + esc(mugSrc) + '" alt="" onerror="this.remove()">' : ''),
    name: dispName,
    job: (c && c.profession) ? c.profession
      : (meta && meta.profession) ? meta.profession
        : (m.tag || ''),
    ent: (side === 'p1' ? 'P1' : 'P2') + ' · ' + (charId || '?') +
      (dispName && dispName !== charId ? '（' + dispName + '）' : ''),
    rec: c ? c.win + '胜 ' + c.lose + '负' : '',
  };
}

/** 一侧头像条的 HTML（faceInfo 口径；换人时只重绘这一侧） */
function faceHtml(sideCls) {
  const f = faceInfo(sideCls);
  return '<div class="face ' + sideCls + '" data-side="' + sideCls + '"><div class="glyph">' + f.glyph + '</div>' +
    '<div class="muglyph">' + f.muglyph + '</div>' +
    '<div class="nm"><b>' + f.name + (f.job ? '<span class="jb">' + f.job + '</span>' : '') + '</b>' +
    '<i>' + f.ent + '</i></div>' +
    (f.rec ? '<div class="rec">' + f.rec + '</div>' : '') +
    '</div>';
}

export function renderFacebar(p1Id, p2Id) {
  const el = document.getElementById('facebar');
  if (!el) return;
  el.innerHTML = faceHtml('p1') + faceHtml('p2');
  el.classList.add('on');
  // 原生 APK：<img src="/api/..."> 不过 fetch 劫持 → 插入后逐个换成 blob URL
  hydrateImgSrcs(el);
  // 引擎血条左上/右上的头像格同步盖成角色头像（开局 / 同页重开都从这里进）
  renderHudAvatars();
}

/** 只重绘一侧的头像条（回合制换人用：另一侧的头像和 win 高亮都不动） */
export function renderFacebarSide(side) {
  const el = document.getElementById('facebar');
  if (!el) return;
  const cls = side === 1 ? 'p1' : 'p2';
  const old = el.querySelector('.face.' + cls);
  if (!old) { const b = useBattleStore(); renderFacebar(b.curP1, b.curP2); return; }
  old.outerHTML = faceHtml(cls);
  const node = el.querySelector('.face.' + cls);
  if (node) hydrateImgSrcs(node);
  renderHudAvatarSide(side);   // 引擎血条头像格跟着换成新上场的队员
}

/** 回合制换人：把 battle.curP1/curP2 换成「此刻在场上的人」，并刷新跟着它走的 HUD。
 *  curP1/curP2 是头像条 / 悬浮头像 / 技能条 / 菜单招式表 / 台词说话人的共同数据源，
 *  开局后从来没人更新过它 → 第 2 个队员上场后这些全还是第 1 个人。 */
export function applyActiveMembers() {
  const battle = useBattleStore();
  for (const side of [1, 2]) {
    const team = (battle.roster && (side === 1 ? battle.roster.p1 : battle.roster.p2)) || [];
    if (!team.length) continue;
    const id = team[Math.min(lostRounds[side], team.length - 1)];
    const key = side === 1 ? 'curP1' : 'curP2';
    if (!id || battle[key] === id) continue;
    battle[key] = id;
    renderFacebarSide(side);
    // 悬浮头像：摘掉这一侧的节点，下一包 TF_HEAD 到来时按新角色重建
    const ha = document.querySelector('#headav .ha[data-side="' + side + '"]');
    if (ha) ha.remove();
    if (side === 1) {
      const sk = document.getElementById('skills');
      if (sk) sk.dataset.page = '0';
      renderSkills();          // 新角色的技能条（招式未装载会先占位、装载完自动重渲染）
      preloadSpellImgs();      // 法阵图标预热（否则第一次出招时图标还没解完）
    }
  }
  window.__tfActive = { p1: battle.curP1, p2: battle.curP2 }; // 探针观测点
}

export function showResult(msg, winnerSide) {
  const warnEl = document.getElementById('warn');
  if (!warnEl) return;
  warnEl.textContent = msg;
  warnEl.classList.add('on');
  clearTimeout(showResult._t);
  showResult._t = setTimeout(() => warnEl.classList.remove('on'), 8000);
  if (winnerSide) {
    const bar = document.getElementById('facebar');
    if (bar) {
      for (const f of bar.querySelectorAll('.face')) f.classList.remove('win');
      const el = bar.querySelector('.face.' + (winnerSide === 1 ? 'p1' : 'p2'));
      if (el) el.classList.add('win');
    }
  }
}

/** 结算收尾（旧 settleCleanup）：摘头像 + 可选「加载中」过渡 */
export function settleCleanup(showLoading, why) {
  if (!settleCleanupDone) {
    settleCleanupDone = true;
    try {
      const headavEl = document.getElementById('headav');
      if (headavEl) { headavEl.classList.remove('on'); headavEl.innerHTML = ''; }
      window.__tfSettleCleanup = Date.now(); // 探针观测点
    } catch (e) { /* 收尾失败不影响结算流程 */ }
  }
  if (showLoading) {
    try {
      const readyEl = document.getElementById('ready');
      if (readyEl) { readyEl.classList.add('stage2'); readyEl.classList.add('on'); }
      // ★黑匣子：记录「谁挂的加载中」（matchResult=正常结算过渡 / blackDetect=黑屏探测器）
      import('./useBlackbox.js').then(({ bb }) => bb('readyOn', { caller: 'settleCleanup', why: why || '', settled: !!window.__tfMatchSettled, overN: window.__tfOverN || 0, rs: window.__tfRs }));
    } catch (e) { /* 过渡失败不影响结算 */ }
  }
}

function hideRoundAnnounce() {
  const rannEl = document.getElementById('rann');
  if (!rannEl) return;
  clearTimeout(rannT);
  if (!rannEl.classList.contains('on')) return;
  rannEl.classList.add('hide');
  setTimeout(() => rannEl.classList.remove('on', 'hide'), 300);
}

/** TF_OVER → WIN/LOSE/DRAW 横幅（比分自计分） */
export function onTfOver(payload) {
  settleCleanup(false);
  if (matchSettled) return;
  const rannEl = document.getElementById('rann');
  if (!rannEl) return;
  const w = Number((/w=(-?\d+)/.exec(String(payload)) || [])[1] || 0);
  const r = Number((/r=(-?\d+)/.exec(String(payload)) || [])[1] || 0);
  // 回合制计「丢掉的回合」（w 的口径同上方横幅：1=我方 P1 赢、2=对方 P2 赢、0=平）：
  // 我方赢（w=1）→ 对方(P2)减员；对方赢（w=2）→ 我方(P1)减员；平局双方各减员。
  // 到下一个 TF_ROUND 才真正把场上的人换掉（见 applyActiveMembers）。
  if (w === 1) lostRounds[2]++;
  else if (w === 2) lostRounds[1]++;
  else { lostRounds[1]++; lostRounds[2]++; }
  // ★ 2026-12-05 局文案横幅（用户拍板「局文案显示在结算过场」）：整场结束=某方丢满摊命数，
  //   在引擎胜者画面（Victory Screen ≈5s 窗口）盖 "Winner!" 文字区显示本局胜负旁白。
  //   versus 摊命恒 3（kofTeam：1人=3命、2人=2+1、3人=3命）；practice 不摊命=编队人数；
  //   survival 不用横幅（结算面板已有文案）。
  const battle = useBattleStore();
  if (shared.MODE !== 'survival' && w !== 0) {
    const totalEnemy = shared.MODE === 'versus' ? 3 : (((battle.roster && battle.roster.p2) || []).length || 1);
    const totalSelf = shared.MODE === 'versus' ? 3 : (((battle.roster && battle.roster.p1) || []).length || 1);
    if ((w === 1 && lostRounds[2] >= totalEnemy) || (w === 2 && lostRounds[1] >= totalSelf)) {
      showVictoryNarr(w === 1 ? 1 : 2);
    }
  }
  if (w === 1) shared.rannScore[1] = (shared.rannScore[1] || 0) + 1;
  // ★ 2026-12-05 需求③：回合结束发言——显示胜方 roundEnd 预生成缓存（超时/失败走手写兜底）。
  //   整场最后回合也发（气泡与 #vnarr 横幅并存，互不冲突）。
  if (w === 1 || w === 2) {
    import('./useSpeech.js').then(({ showRoundEnd }) => showRoundEnd(w)).catch(() => { });
  }
  else if (w === 2) shared.rannScore[2] = (shared.rannScore[2] || 0) + 1;
  const big = document.getElementById('rann-big');
  const sub = document.getElementById('rann-sub');
  if (big) big.textContent = w === 1 ? 'WIN' : w === 2 ? 'LOSE' : 'DRAW';
  if (sub) sub.textContent = (r ? '回合 ' + r + ' · ' : '') + shared.rannScore[1] + ' : ' + shared.rannScore[2];
  rannEl.classList.remove('lose', 'draw');
  if (w === 2) rannEl.classList.add('lose');
  else if (w === 0) rannEl.classList.add('draw');
  rannEl.classList.remove('hide');
  rannEl.classList.add('on');
  clearTimeout(rannT);
  rannT = setTimeout(hideRoundAnnounce, 2600);
  window.__tfOverN = (window.__tfOverN || 0) + 1;
  window.__tfOverLast = { w, r, at: Date.now() };
}

/** 结算信号（TF_RESULT / tf-result.ini 轮询）：生存胜负都弹结算面板 */
export async function onMatchResult(winner) {
  if (matchSettled) return;
  matchSettled = true;
  window.__tfMatchSettled = winner; // 探针观测点
  settleCleanup(true, 'matchResult');
  // 局文案横幅让位：结算面板即将弹出（面板在其上层，但主动收掉更干净）
  clearTimeout(vnarrT);
  clearTimeout(vnarrAdd);
  const vn = document.getElementById('vnarr');
  if (vn) vn.classList.remove('on');
  const q = new URLSearchParams(location.search);
  const MODE = shared.MODE;
  if (MODE === 'survival') {
    const stage = Number(q.get('stage') || 1);
    // 生存进度保存（旧 l.6646-6659 口径）：best 只升不降；败=保留原关可继续
    const { saveSurvProgress, survAiAt, survStoryKey } = await import('./survivalProgress.js');
    saveSurvProgress(winner === 1 ? stage + 1 : stage, winner === 1);
    const { useSurvEndStore } = await import('../stores/survEnd.js');
    const surv = await import('../stores/surv.js').then((m) => m.useSurvStore());
    const rec = surv.read(survStoryKey());
    const best = (rec && rec.best) || stage;
    // 旁白（survNarr 是 Boss/关卡白优先，无配置给默认文案）；
    // 文案源三态（2026-12-01）：agent 模式旁白走 speech 气泡（agentSay），面板用默认文案
    const { useSettingsStore } = await import('../stores/settings.js');
    const stg = useSettingsStore();
    const stageCfg = (surv.cfg && (function () {
      const bosses = surv.cfg.bosses || {};
      for (const k of ['mini', 'mid', 'final']) {
        const b = bosses[k];
        if (b && Number(b.stage) === stage && b.narrSource) return b.narrSource;
      }
      const s2 = surv.cfg.stages && surv.cfg.stages[String(stage)];
      return (s2 && s2.narrSource) || null;
    })());
    const src = stg.battle.narrSource || 'handwritten';
    // ★ 2026-12-05 加 smart（用户拍板）：生存侧 smart 与 auto 同义——跟随每关 narrSource，
    //   该关写 "agent" 才走 agent，没写=手写文案；对战侧的 smart 在下方 versus 分支直接走 agent。
    const useAgent = src === 'agent' || ((src === 'auto' || src === 'smart') && stageCfg === 'agent');
    let narr = '';
    if (!useAgent) {
      try { narr = (await import('./survival.js')).survNarr(winner === 1 ? 'win' : 'lose') || ''; } catch { /* 无配置 */ }
    }
    const end = useSurvEndStore();
    const retry = {
      mode: 'survival',
      stage,
      ai: Number(q.get('ai') || 3),
      p1: q.get('p1') || '', p1a: q.get('p1a') || '', p1b: q.get('p1b') || '',
      pack: q.get('pack') || '',
      conn: q.get('conn') === '1',
      session: q.get('session') || '',
    };
    if (winner === 1) {
      end.open('win', '生存挑战成功',
        (narr || '生存第 ' + stage + ' 关通过！') + ' · 历史最佳 ' + best + ' 关',
        Object.assign({}, retry, { ai: survAiAt(stage + 1) }));
    } else {
      end.open('lose', '生存挑战失败',
        (narr || '生存中止于第 ' + stage + ' 关') + ' · 历史最佳 ' + best + ' 关',
        retry);
    }
    window.__tfSurvEndShown = Date.now(); // 探针观测点
    // agent 模式：结算旁白走 speech 气泡（胜者侧发言），面板用默认文案
    if (useAgent) {
      const { agentSay } = await import('./useSpeech.js');
      agentSay(winner === 1 ? 'p1' : 'p2', 'win');
    }
    return;
  }
  // 对战 / 练习（2026-12-01 用户扩展需求：三模式统一结算面板）：
  //   败北 → 继续挑战/重新选人/放弃；胜利 → 下一局/选人
  const { useSurvEndStore } = await import('../stores/survEnd.js');
  const end = useSurvEndStore();
  const battle = useBattleStore();
  // ★ 2026-12-05 练习模式回归修复：练习「下一局」重开经 restartEngine 复用 retry.ai——
  //   不刷页开打 URL 没有 ai= 参数，旧默认 3 会把引擎 AI 喂给 P2（站桩被乱打、假人注入失效，
  //   与首局 51968bc「练习难度直取」同根）。练习永远 0；对战取设置页难度（与首局同源，
  //   URL 显式带的 ai= 优先——「继续挑战」等场景保留原值）。
  const { useSettingsStore } = await import('../stores/settings.js');
  const retry = {
    mode: MODE,
    ai: Number(q.get('ai') || (MODE === 'practice' ? 0 : (useSettingsStore().battle.difficulty || 3))),
    p1: q.get('p1') || '', p1a: q.get('p1a') || '', p1b: q.get('p1b') || '',
    p2: q.get('p2') || '', p2a: q.get('p2a') || '', p2b: q.get('p2b') || '',
    conn: q.get('conn') === '1',
    session: q.get('session') || '',
  };
  const title = MODE === 'practice' ? '练习结束' : (winner === 1 ? '对战胜利' : '对战失利');
  // 旁白：文案源三态——agent 模式走 speech 气泡，手写模式用 mapping.versus 旁白
  const stg = useSettingsStore();
  // ★ 2026-12-05 加 smart（用户拍板）：对战/练习没有每关配置可跟，smart=直接 agent 生成
  //  （agent 失败/超时静默 → 结算面板默认文案）；auto 在此维持手写兜底（跟每关配置的语义
  //  对没有每关配置的模式无意义）。
  const _narrSrc = stg.battle.narrSource || 'handwritten';
  const useAgent = _narrSrc === 'agent' || _narrSrc === 'smart';
  let narr = '';
  if (!useAgent) {
    try { narr = (await import('./survival.js')).vsNarr(winner === 1 ? 'win' : 'lose') || ''; } catch { /* 无配置 */ }
  } else {
    // ★ 2026-12-05 局旁白（预生成）：agent/smart 档结算面板显示 narrWin/narrLose 缓存；
    //   预生成失败（null/未发起）→ 落默认文案，胜者台词气泡（agentSay 'win'）保持。
    try {
      const mn = window.__tfMatchNarr || {};
      const t = await (winner === 1 ? mn.win : mn.lose);
      if (t) narr = t;
    } catch { /* 预生成不可用 */ }
  }
  const msg = narr || (winner === 1 ? 'P1 获胜 · 可再来一局或重新选人' : winner === 2 ? 'P2 获胜' : '平局/对局中止');
  end.open(winner === 1 ? 'win' : 'lose', title, msg, retry);
  window.__tfSurvEndShown = Date.now(); // 探针观测点
  if (useAgent) {
    const { agentSay } = await import('./useSpeech.js');
    agentSay(winner === 1 ? 'p1' : 'p2', 'win');
  }
}

/** 装配 TF_* 信号处理器（App 挂载后调一次） */
export function installBattleLayer() {
  onTfSignal('over', onTfOver);
  // TF_ROUND（第 2 回合起的新回合）：收横幅 + 把场上的人换成新队员
  // ★ 2026-12-05 需求③：回合开始发言——先启动后台预生成（roundStart/roundEnd × 双方视角），
  //   再显示回合开始台词（预生成结果回来即显示，15s 超时走手写兜底）。
  onTfSignal('round', () => {
    hideRoundAnnounce();
    window.__tfRoundN = (window.__tfRoundN || 0) + 1;
    applyActiveMembers();
    import('./useSpeech.js').then(({ prefetchRoundSpeech, showRoundStart }) => {
      prefetchRoundSpeech();
      showRoundStart();
    }).catch(() => { });
  });
  onTfSignal('result', (payload) => {
    const v = Number(String(payload).trim());
    if (Number.isFinite(v)) onMatchResult(v);
  });
  onTfSignal('fight', () => {
    // TF_FIGHT → 揭幕（旧 revealBattle 口径：撤 ready 遮罩 → battleIntro）
    revealBattle();
  });
  // 调试钩子（旧 l.6715）：探针可注入一次结算（真机回归「打完一局不黑屏」用）
  window.__tfInjectResult = (w) => onMatchResult(w);
  // 引擎血条头像覆盖层：图片挂了时露出的首字取头像条同口径的显示名
  installHudAvatar({ glyphOf: (side) => faceInfo(side === 1 ? 'p1' : 'p2').name });
}

/** 揭幕唯一入口（旧 revealBattle l.6433）：结算后不再揭幕；battleIntro 只走一次 */
export function revealBattle() {
  if (revealBattle._done) return;
  if (window.__tfMatchSettled) return;
  revealBattle._done = true;
  const readyEl = document.getElementById('ready');
  if (readyEl) readyEl.classList.remove('on');
  // ★黑匣子：揭幕（加载中撤下的唯一入口）——和 readyOn 配对看「加载挂了多久」
  import('./useBlackbox.js').then(({ bb }) => bb('reveal', { settled: !!window.__tfMatchSettled }));
  const canvas = document.getElementById('ikemen-canvas');
  if (canvas) canvas.classList.add('on');
  window.__tfFightReady = true;
  import('./useSpeech.js').then(({ battleIntro }) => battleIntro());
}

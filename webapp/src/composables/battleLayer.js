// 战斗层组合式函数：facebar/AI 徽章/结算链/回合横幅（旧 l.6478-6744 平移）
// DOM 操作走 getElementById（组件常驻渲染，id 全在），行为口径与旧版一致。
import { onTfSignal } from './useCombatBridge.js';
import { shared } from '../state/shared.js';

let matchSettled = false;
let settleCleanupDone = false;
let rannT = 0;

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

/** facebar（简化版：名字/实体/头像，头像走 /api/portrait） */
export function renderFacebar(p1Id, p2Id) {
  const el = document.getElementById('facebar');
  if (!el) return;
  const mk = (id, cls) => {
    const nm = id || '?';
    return '<div class="face ' + cls + '" data-side="' + cls + '"><div class="glyph">' + nm.slice(0, 1) +
      '<img src="/api/portrait/' + encodeURIComponent(nm) + '" alt="" onerror="this.remove()"></div>' +
      '<div class="nm"><b>' + nm + '</b><i>' + cls.toUpperCase() + ' · ' + nm + '</i></div></div>';
  };
  el.innerHTML = mk(p1Id, 'p1') + mk(p2Id, 'p2');
  el.classList.add('on');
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
export function settleCleanup(showLoading) {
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
  if (w === 1) shared.rannScore[1] = (shared.rannScore[1] || 0) + 1;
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

/** 结算信号（TF_RESULT / tf-result.ini 轮询）：生存续关链 / 三选项面板 */
export async function onMatchResult(winner) {
  if (matchSettled) return;
  matchSettled = true;
  window.__tfMatchSettled = winner; // 探针观测点
  settleCleanup(true);
  const q = new URLSearchParams(location.search);
  const MODE = shared.MODE;
  if (MODE === 'survival') {
    const stage = Number(q.get('stage') || 1);
    // 生存进度保存（旧 l.6646-6659 口径）：best 只升不降；败=保留原关可继续
    const { saveSurvProgress } = await import('./survivalProgress.js');
    saveSurvProgress(winner === 1 ? stage + 1 : stage, winner === 1);
    if (winner === 1) {
      // 生存续关链：reload 下一关（ai 已乘系数；编队整队带回）
      const { survAiAt } = await import('./survivalProgress.js');
      const p = new URLSearchParams();
      p.set('mode', 'survival'); p.set('stage', String(stage + 1));
      p.set('ai', String(survAiAt(stage + 1))); // 已乘系数（URL ai 原样恢复会丢难度档）
      for (const [i, k] of ['p1', 'p1a', 'p1b'].entries()) {
        const v = q.get(k);
        if (v) p.set(k, v);
      }
      if (q.get('conn') === '1') { p.set('conn', '1'); if (q.get('session')) p.set('session', q.get('session')); }
      setTimeout(() => { location.href = location.pathname + '?' + p.toString() + '&auto=1'; }, 3000);
      return;
    }
    // 败北 → 三选项面板（用户 2026-11-30 指令：继续挑战 / 重新选人 / 放弃）
    const { useSurvEndStore } = await import('../stores/survEnd.js');
    const surv = await import('../stores/surv.js').then((m) => m.useSurvStore());
    const rec = surv.read((await import('./survivalProgress.js')).survStoryKey());
    const best = (rec && rec.best) || stage;
    const end = useSurvEndStore();
    end.open(
      '生存中止于第 ' + stage + ' 关 · 历史最佳 ' + best + ' 关',
      {
        stage,
        ai: Number(q.get('ai') || 3),
        p1: q.get('p1') || '', p1a: q.get('p1a') || '', p1b: q.get('p1b') || '',
        conn: q.get('conn') === '1',
        session: q.get('session') || '',
      },
    );
    window.__tfSurvEndShown = Date.now(); // 探针观测点
    return;
  }
  // 普通/对战/练习：6s 自动 reload 回选人屏（旧口径）
  setTimeout(() => { location.href = location.pathname + (q.get('conn') === '1' ? '?conn=1' : ''); }, 6000);
}

/** 装配 TF_* 信号处理器（App 挂载后调一次） */
export function installBattleLayer() {
  onTfSignal('over', onTfOver);
  onTfSignal('round', () => { hideRoundAnnounce(); window.__tfRoundN = (window.__tfRoundN || 0) + 1; });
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
}

/** 揭幕唯一入口（旧 revealBattle l.6433）：结算后不再揭幕；battleIntro 只走一次 */
export function revealBattle() {
  if (revealBattle._done) return;
  if (window.__tfMatchSettled) return;
  revealBattle._done = true;
  const readyEl = document.getElementById('ready');
  if (readyEl) readyEl.classList.remove('on');
  const canvas = document.getElementById('ikemen-canvas');
  if (canvas) canvas.classList.add('on');
  window.__tfFightReady = true;
  import('./useSpeech.js').then(({ battleIntro }) => battleIntro());
}

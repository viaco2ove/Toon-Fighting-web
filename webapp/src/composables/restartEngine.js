// [P2-lite 性能优化 2026-12-02] 同页重启引擎（不 reload 页面）
//
// 背景（md/curdesign/ai格斗设计/性能优化/进入战斗界面前的加载时间优化.md）：
//   原实现「一场一进程」——每次生存下一局 / 继续挑战 / 对战再来一局都 location.href
//   整页 reload，把 wasm 编译、VFS manifest、角色 SFF 解码、引擎初始化全部重演一遍
//   （真机实测 48.34s/局）。本模块在**同一页面**内重启引擎：
//     ① 复用已编译的 WebAssembly.Module（实例化毫秒级，省 24MB 重编）
//     ② 复用 vfs.js 内存 contents 缓存（角色/舞台字节已在内存，OpenFile 直接命中）
//     ③ 引擎侧 SFF 懒解码（第二批 P1-2）让重开只解本局用到的精灵
//   预期：续关/下一局从 48s → 数秒级。
//
// 降级兜底：同页重启失败（引擎起不来）→ 退回整页 reload，绝不把玩家卡在黑屏。
import { teardownEngineKeepModule } from './useEngine.js';
import { resetBattleSession } from './battleLayer.js';
import { resetWatchdogSession } from './useWatchdog.js';
import { shared } from '../state/shared.js';
import { useBattleStore } from '../stores/battle.js';

/** 重置各模块的「一次性」状态（它们是模块级变量/全局 latch，不重置会导致新局不结算） */
function resetSessionState() {
  try {
    window.__tfMatchSettled = false;
    window.__tfOverN = 0;
    window.__tfOverLast = null;
    window.__tfRs = 0;
    window.__tfBlackAt = 0;
    window.__tfEngineGone = 0;
    window.__tfWasmInstantiatedFrom = '';
    window.__tfRunErr = '';
    // ★ 2026-12-03：揭幕观测点同整页 reload 口径（reload 后 falsy）——
    //   黑屏探测器在揭幕信号到来前不开始 rs=2 采样
    window.__tfFightReady = false;
  } catch { /* 忽略 */ }
  try { resetBattleSession(); } catch { /* 忽略 */ }
  try { resetWatchdogSession(); } catch { /* 忽略 */ }
  try {
    const b = useBattleStore();
    b.settled = false;
    b.fightReady = false;
    b.rannScore = { 1: 0, 2: 0 };
  } catch { /* 无 store 时忽略 */ }
  try { shared.matchSettled = false; shared.FIGHT_READY = false; } catch { }
}

/**
 * 同页重启引擎。
 * @param {object} o
 *   p1: string[] P1 编队（角色 id）
 *   p2: string[] P2 编队
 *   ai: number 对手 AI 难度（引擎 aiLevel）
 *   p1Ai: number P1 的 AI 难度（生存 AI 闯关；0=人控）
 *   stage: number 生存关卡（仅用于 URL 同步，便于刷新/分享）
 *   mode: string 模式
 * @returns {Promise<boolean>} true=同页重启成功；false=失败需退回 reload
 */
export async function restartEngineInPlace(o = {}) {
  const p1 = (o.p1 || []).filter(Boolean);
  const p2 = (o.p2 || []).filter(Boolean);
  if (!p1.length) return false;
  // [P2-lite 熔断] 连续同页重启过多局后回退整页 reload：
  // wasm 线性内存与 VFS 缓存会随局数累积（同页不释放页面级资源），
  // 长局连闯时 PSS 一路涨到 OOM 边缘；定期整页重载释放全部资源更稳。
  const MAX_SAME_PAGE = 4;
  window.__tfRestartCount = (window.__tfRestartCount || 0) + 1;
  if (window.__tfRestartCount > MAX_SAME_PAGE) {
    console.log('[tf] 同页重启已达上限（' + MAX_SAME_PAGE + ' 局），回退整页 reload 释放内存');
    window.__tfRestartCount = 0;
    return false;
  }
  try {
    // 生存「下一局」不沿用上一关对手 → p2 为空时按 survival.json 重抽编队
    // ★ 必须把 o.stage 显式传进去：此刻 URL 还是上一关（replaceState 在后面），
    //   读旧 URL 会把下一关的对手抽成上一关的 boss/编队（2026-12-03 手机实锤）
    if (!p2.length && o.mode === 'survival') {
      try {
        const { survEnemies } = await import('./survival.js');
        p2.push(...survEnemies(p1, o.stage).map((e) => e.id));
      } catch { /* 重抽失败则保持空（引擎会用兜底） */ }
    }
    if (!p2.length) return false;
    // ① 回收旧引擎实例（保留 wasm Module 供复用）
    teardownEngineKeepModule();
    resetSessionState();

    // ② URL 同步（不 reload，只改地址栏：刷新后仍是对局参数，便于分享/回退）
    const q = new URLSearchParams(location.search);
    if (o.mode) q.set('mode', o.mode);
    if (o.stage != null) q.set('stage', String(o.stage));
    if (o.ai != null) q.set('ai', String(o.ai));
    const put = (base, list) => {
      (list || []).slice(0, 3).forEach((v, i) => {
        const k = i === 0 ? base : base + String.fromCharCode(97 + i - 1);
        if (v) q.set(k, v);
      });
    };
    put('p1', p1);
    put('p2', p2);
    q.set('auto', '1');
    try { history.replaceState(null, '', location.pathname + '?' + q.toString()); } catch { /* 忽略 */ }

    // ③ 同页起新引擎（复用 Module + VFS 内存缓存）
    const { beginMatch } = await import('./beginMatch.js');
    await beginMatch(p1, p2, o.ai != null ? o.ai : 3, o.p1Ai || 0);
    window.__tfRestartAt = Date.now(); // 探针观测点：同页重启完成时刻
    console.log('[tf] 同页重启引擎完成（复用 wasm Module + VFS 内存缓存，第 ' + window.__tfRestartCount + ' 局）');
    // ★黑匣子：同页重启完成留痕
    import('./useBlackbox.js').then(({ bb }) => bb('restart', { round: window.__tfRestartCount, stage: o.stage, p1: p1.join(','), p2: p2.join(','), ai: o.ai }));
    return true;
  } catch (e) {
    console.warn('[tf] 同页重启失败，回退整页 reload', e);
    return false;
  }
}

/** 调试/探针钩子：暴露到 window 便于真机 CDP 实测同页重启耗时 */
if (typeof window !== 'undefined') {
  window.__tfRestartFn = restartEngineInPlace;
}

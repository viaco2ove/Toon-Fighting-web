// 引擎异常面板 store（用户设计 2026-12-02，见 md/bugs/加载中_佐助版_然后就回到了主界面.md）：
//   引擎死亡不再自动 reload 回主界面——
//   能恢复 → 静默回到战斗画面（同编队同关卡，=「继续挑战」静默版）；
//   不能恢复/恢复失败 → 错误界面三选项：恢复战斗 / 重新选人 / 回主界面。
// 编队口径与 survEnd 一致：battle.roster 快照为准（URL 无参是常态）。
import { defineStore } from 'pinia';
import { useBattleStore } from './battle.js';
import { teardownEngine } from '../composables/useEngine.js';
import { shared } from '../state/shared.js';

/** 跳转出口（可被探针替换以拦截 location.href 赋值） */
export function navigate(url) {
  const hook = typeof window !== 'undefined' && window.__tfNavigate;
  if (typeof hook === 'function') { hook(url); return; }
  location.href = url;
}

export const useEngErrStore = defineStore('engErr', {
  state: () => ({
    /** 错误面板是否显示 */
    on: false,
    /** 异常原因（画面已黑屏/渲染上下文丢失/引擎已退出/引擎异常：…） */
    reason: '',
    /** 重开参数 { mode, stage?, ai, p1, p2, conn, session }（同 survEnd.retry 口径） */
    retry: null,
    /** 连续自动恢复次数（≥2 次不再静默重试，直接弹面板）
     *  ★ reload 会重建 Pinia → 用 sessionStorage 跨页面记忆（按会话标签生命周期） */
    autoTries: Number(sessionStorage.getItem('tf-engerr-tries') || 0),
  }),
  actions: {
    open(reason, retry) {
      this.reason = reason || '';
      this.retry = retry || null;
      this.on = true;
      window.__tfEngErr = Date.now(); // 探针观测点
      // ★黑匣子：错误面板打开（= 静默恢复已耗尽）留痕
      import('../composables/useBlackbox.js').then(({ bb }) => bb('engerrOpen', { reason }));
    },
    close() { this.on = false; },

    /** 本局真实编队（与 survEnd._roster 同口径） */
    _roster() {
      const r = this.retry || {};
      const b = useBattleStore();
      const snap = b.roster || null;
      const q = new URLSearchParams(location.search);
      const mode = r.mode || (snap && snap.mode) || shared.MODE || 'versus';
      const p1 = (snap && Array.isArray(snap.p1) && snap.p1.length)
        ? snap.p1.slice()
        : (r.p1 ? String(r.p1).split(',').filter(Boolean) : (q.get('p1') ? [q.get('p1')] : []));
      const p2 = (snap && Array.isArray(snap.p2) && snap.p2.length)
        ? snap.p2.slice()
        : (r.p2 ? String(r.p2).split(',').filter(Boolean) : (q.get('p2') ? [q.get('p2')] : []));
      const ai = (snap && snap.ai != null) ? snap.ai
        : (r.ai != null ? r.ai : (q.get('ai') != null ? Number(q.get('ai')) : (mode === 'practice' ? 0 : 3)));
      // ★ 2026-12-05 练习回归修复：无快照兜底也不能把引擎 AI 喂给练习 P2（假人=前端注入，需人控）。
      return { mode, p1, p2, ai, stage: r.stage };
    },

    /** 恢复战斗（静默）：同编队同关卡同难度重来。成功与否看下一局是否再次 engineGone。
     *  ★ [P2-lite 性能优化] 优先同页重启引擎（复用 wasm Module + VFS 缓存）；
     *    失败回退整页 reload。 */
    async recover() {
      this.on = false;
      this.autoTries++;
      try { sessionStorage.setItem('tf-engerr-tries', String(this.autoTries)); } catch { /* 隐私模式忽略 */ }
      // ★黑匣子：静默恢复留痕
      import('../composables/useBlackbox.js').then(({ bb }) => bb('recover', { try: this.autoTries }));
      const ros = this._roster();
      try {
        const { restartEngineInPlace } = await import('../composables/restartEngine.js');
        const ok = await restartEngineInPlace({
          mode: ros.mode,
          stage: ros.stage,
          ai: ros.ai,
          p1: ros.p1,
          p2: ros.p2,
        });
        if (ok) return;
      } catch (e) {
        console.warn('[tf] 同页重启异常，回退整页 reload', e);
      }
      const q = new URLSearchParams(location.search);
      const p = new URLSearchParams();
      p.set('mode', ros.mode);
      if (ros.mode === 'survival') p.set('stage', String(ros.stage || 1));
      p.set('ai', String(ros.ai));
      const put = (base, list) => {
        (list || []).slice(0, 3).forEach((v, i) => {
          const k = i === 0 ? base : base + String.fromCharCode(97 + i - 1);
          if (v) p.set(k, v);
        });
      };
      put('p1', ros.p1);
      put('p2', ros.p2);
      if (q.get('pack')) p.set('pack', q.get('pack'));
      if (q.get('conn') === '1') { p.set('conn', '1'); if (q.get('session')) p.set('session', q.get('session')); }
      teardownEngine(); // [v3.8.2] 导航前回收旧引擎实例
      navigate(location.pathname + '?' + p.toString() + '&auto=1');
    },

    /** 重新选人：回选人屏（进度保留）；用户主动操作 → 清恢复计数 */
    reshuffle() {
      this.on = false;
      this.autoTries = 0;
      teardownEngine();
      try { sessionStorage.removeItem('tf-engerr-tries'); } catch { }
      const ros = this._roster();
      navigate(location.pathname + '?mode=' + encodeURIComponent(ros.mode)
        + (location.search.includes('conn=1') ? '&conn=1' : ''));
    },

    /** 回主界面；用户主动操作 → 清恢复计数 */
    giveUp() {
      this.on = false;
      this.autoTries = 0;
      teardownEngine();
      try { sessionStorage.removeItem('tf-engerr-tries'); } catch { }
      navigate(location.pathname + (location.search.includes('conn=1') ? '?conn=1' : ''));
    },
  },
});

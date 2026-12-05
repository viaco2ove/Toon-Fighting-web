// 结算面板（用户 2026-12-01 扩展需求：三个模式全都要）：
//   败北：继续挑战（原编队重打）/ 重新选人 / 放弃
//   胜利：下一局（同编队再来一局）/ 选人
//   生存：继续挑战=本关重打、下一局=stage+1 续关
// 两形态都不丢进度/编队。
//
// ★ 关键口径（2026-12-01 bug2 根因修复）：
//   重打**不靠 URL 反查编队**。选人屏开打时 URL 里根本没有 p1/p2 参数，
//   从 location.search 反查只会拿到空串 → 重打变成兜底角色（Lin/Hinako），
//   用户看到的就是「继续挑战→又退出到主界面/换人了」。
//   编队以 battle.roster 快照为准（beginMatch 落盘），URL 只作为兜底。
import { defineStore } from 'pinia';
import { useBattleStore } from './battle.js';
import { useSettingsStore } from './settings.js';
import { teardownEngine } from '../composables/useEngine.js';
import { shared } from '../state/shared.js';
import { survAiAt } from '../composables/survival.js';

/** 跳转出口（可被探针替换以拦截 location.href 赋值） */
export function navigate(url) {
  // window.__tfNavigate 存在时由它接管（探针/自动化用），否则真跳转
  const hook = typeof window !== 'undefined' && window.__tfNavigate;
  if (typeof hook === 'function') { hook(url); return; }
  location.href = url;
}

export const useSurvEndStore = defineStore('survEnd', {
  state: () => ({
    /** 面板是否显示 */
    on: false,
    /** [v3.8] 生存 AI 闯关：自动继续倒数（0=关闭；>0=剩余秒数，UI 显示并倒数） */
    autoIn: 0,
    /** 形态：'lose' 三选项 | 'win' 两选项 */
    kind: 'lose',
    /** 标题（生存挑战失败/对战失利/练习结束…） */
    title: '',
    /** 结算文案 */
    msg: '',
    /** 重打参数 { mode, stage?, ai, p1, p2, conn, session } */
    retry: null,
  }),
  actions: {
    open(kind, title, msg, retry) {
      this.kind = kind === 'win' ? 'win' : 'lose';
      this.title = title || '';
      this.msg = msg || '';
      this.retry = retry || null;
      this.on = true;
      window.__tfSurvendKind = this.kind; // 探针观测点
      this._maybeAutoNext(kind);
    },
    close() { this.on = false; this._stopAuto(); },

    /** [v3.8] 生存 AI 闯关：胜利后 5 秒倒数自动「下一局」；
     *  用户任何面板操作（close/nextStage/continueRetry…）都会 stop；输了不启动 */
    _maybeAutoNext(kind) {
      this._stopAuto();
      if (kind !== 'win') return;
      try {
        if (!useSettingsStore().aiSurvival.on) return;
      } catch { return; }
      this.autoIn = 5;
      this._autoT = setInterval(() => {
        this.autoIn--;
        if (this.autoIn <= 0) { this._stopAuto(); this.nextStage(); }
      }, 1000);
      window.__tfSurvAutoIn = Date.now(); // 探针观测点
    },
    _stopAuto() {
      if (this._autoT) { clearInterval(this._autoT); this._autoT = null; }
      this.autoIn = 0;
    },

    /** 本局真实编队：优先 battle.roster 快照（选人屏开打时 URL 无参），
     *  其次 retry 里的，最后才退回 URL 反查 */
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
        : (r.ai != null ? r.ai : (q.get('ai') != null ? Number(q.get('ai')) : 3));
      return { mode, p1, p2, ai, stage: r.stage };
    },

    /** 重打公共跳转：mode 区分——生存带 stage 链，对战/练习原编队重打；
     *  keepP2=false 用于生存「下一局」：新关卡应重新抽敌/Boss，不沿用上一关 p2
     *  ★ [P2-lite 性能优化 2026-12-02] 优先**同页重启引擎**（复用 wasm Module +
     *    VFS 内存缓存），把「下一局/继续挑战」从整页 reload 的 ~48s 压到数秒；
     *    同页重启失败 → 回退整页 reload（老链路，绝不把玩家卡死）。 */
    async _goto(mode, stage, keepP2 = true) {
      const r = this.retry || {};
      const q = new URLSearchParams(location.search);
      const p = new URLSearchParams();
      p.set('mode', mode);
      if (stage != null) p.set('stage', String(stage));
      const ros = this._roster();
      // ★ 2026-12-05 黑匣子实锤：切关难度原来用 ros.ai（= battle.roster 快照，本局
      //   的 ai）——「下一局」开第 3 关还带第 2 关的难度，关卡难度恒不递增。
      //   改为生存模式按【目标关】用 survAiAt 现算（boss.ai/aiCfg/难度系数唯一真相）。
      const isSurv = mode === 'survival' && stage != null;
      const gotoAi = isSurv ? survAiAt(stage) : ros.ai;
      p.set('ai', String(gotoAi));
      // 编队写回 URL（p1/p1a/p1b + p2/p2a/p2b）——autoStart 直接读这几个键开打
      const put = (base, list) => {
        (list || []).slice(0, 3).forEach((v, i) => {
          const k = i === 0 ? base : base + String.fromCharCode(97 + i - 1);   // p1, p1a, p1b
          if (v) p.set(k, v);
        });
      };
      put('p1', ros.p1);
      if (keepP2) put('p2', ros.p2);
      if (r.pack || q.get('pack')) p.set('pack', r.pack || q.get('pack'));
      if (q.get('conn') === '1') { p.set('conn', '1'); if (q.get('session')) p.set('session', q.get('session')); }

      // —— 同页重启优先 ——
      try {
        const { restartEngineInPlace } = await import('../composables/restartEngine.js');
        let p1Ai = 0;
        try {
          const { useSettingsStore } = await import('./settings.js');
          if (mode === 'survival' && useSettingsStore().aiSurvival.on) p1Ai = useSettingsStore().aiSurvival.level;
        } catch { /* 设置不可用=人控 */ }
        const ok = await restartEngineInPlace({
          mode,
          stage,
          ai: gotoAi,
          p1Ai,
          p1: ros.p1,
          p2: keepP2 ? ros.p2 : [],
        });
        if (ok) return;
      } catch (e) {
        console.warn('[tf] 同页重启异常，回退整页 reload', e);
      }
      teardownEngine(); // [v3.8.2] 导航前回收旧引擎实例（防连局内存峰值被系统杀）
      navigate(location.pathname + '?' + p.toString() + '&auto=1');
    },

    /** [败] 继续挑战：原编队重打本局（生存=本关，锁定同对手） */
    async continueRetry() {
      const ros = this._roster();
      const mode = ros.mode;
      this.close();
      await this._goto(mode, mode === 'survival'
        ? (ros.stage != null ? ros.stage : Number(new URLSearchParams(location.search).get('stage') || 1))
        : null, true);
    },

    /** [胜] 下一局：生存=stage+1 续关（新关卡重抽敌）；对战/练习=同编队再来一局 */
    async nextStage() {
      const ros = this._roster();
      const mode = ros.mode;
      this.close();
      await this._goto(mode, mode === 'survival' ? (ros.stage || 1) + 1 : null, mode !== 'survival');
    },

    /** 重新选人：回选人屏（进度保留） */
    reshuffle() {
      const ros = this._roster();
      const mode = ros.mode;
      this.close();
      navigate(location.pathname + '?mode=' + encodeURIComponent(mode)
        + (location.search.includes('conn=1') ? '&conn=1' : ''));
    },

    /** 放弃：回主界面 */
    giveUp() {
      this.close();
      navigate(location.pathname + (location.search.includes('conn=1') ? '?conn=1' : ''));
    },
  },
});

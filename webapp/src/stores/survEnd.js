// 结算面板（用户 2026-12-01 扩展需求：三个模式全都要）：
//   败北：继续挑战（原参数重打）/ 重新选人 / 放弃
//   胜利：下一局（同参数再来一局）/ 选人
//   生存：继续挑战=本关重打、下一局=stage+1 续关；对战/练习=同参数重打
// 两形态都不丢进度/编队。
import { defineStore } from 'pinia';

export const useSurvEndStore = defineStore('survEnd', {
  state: () => ({
    /** 面板是否显示 */
    on: false,
    /** 形态：'lose' 三选项 | 'win' 两选项 */
    kind: 'lose',
    /** 标题（生存挑战失败/对战失利/练习结束…） */
    title: '',
    /** 结算文案 */
    msg: '',
    /** 重打参数 { mode, stage?, ai, p1, p1a, p1b, p2?, p2a?, p2b?, conn, session } */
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
    },
    close() { this.on = false; },
    /** 重打公共跳转：mode 区分——生存带 stage 链，对战/练习原参数重打 */
    _goto(mode, stage) {
      const r = this.retry || {};
      const q = new URLSearchParams(location.search);
      const p = new URLSearchParams();
      p.set('mode', mode);
      if (stage != null) p.set('stage', String(stage));
      const ai = r.ai != null ? r.ai : (q.get('ai') || 3);
      p.set('ai', String(ai));
      for (const k of ['p1', 'p1a', 'p1b', 'p2', 'p2a', 'p2b']) {
        const v = r[k] !== undefined && r[k] !== '' ? r[k] : q.get(k);
        if (v) p.set(k, v);
      }
      if (r.pack || q.get('pack')) p.set('pack', r.pack || q.get('pack'));
      if (q.get('conn') === '1') { p.set('conn', '1'); if (q.get('session')) p.set('session', q.get('session')); }
      location.href = location.pathname + '?' + p.toString() + '&auto=1';
    },
    /** [败] 继续挑战：原参数重打本局（生存=本关） */
    continueRetry() {
      const r = this.retry || {};
      const mode = r.mode || 'versus';
      this.close();
      this._goto(mode, mode === 'survival' ? (r.stage != null ? r.stage : Number(new URLSearchParams(location.search).get('stage') || 1)) : null);
    },
    /** [胜] 下一局：生存=stage+1 续关；对战/练习=同参数再来一局 */
    nextStage() {
      const r = this.retry || {};
      const mode = r.mode || 'versus';
      this.close();
      this._goto(mode, mode === 'survival' ? (r.stage || 1) + 1 : null);
    },
    /** 重新选人：回选人屏（进度保留） */
    reshuffle() {
      const r = this.retry || {};
      const mode = r.mode || 'versus';
      this.close();
      location.href = location.pathname + '?mode=' + encodeURIComponent(mode) + (location.search.includes('conn=1') ? '&conn=1' : '');
    },
    /** 放弃：回主界面 */
    giveUp() {
      this.close();
      location.href = location.pathname + (location.search.includes('conn=1') ? '?conn=1' : '');
    },
  },
});

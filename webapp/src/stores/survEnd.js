// 生存结算三选项面板（用户 2026-11-30 指令）：
//   败北：继续挑战 / 重新选人 / 放弃（旧版输掉=6s 自动回主界面）
//   胜利：下一局 / 选人（旧版赢了=3s 自动续关 reload）——同一面板双形态
// 两形态都不丢进度：继续/下一局走 ?auto=1 重打，选人/放弃回选人屏或主界面。
import { defineStore } from 'pinia';

export const useSurvEndStore = defineStore('survEnd', {
  state: () => ({
    /** 面板是否显示 */
    on: false,
    /** 形态：'lose' 三选项（继续挑战/重新选人/放弃） | 'win' 两选项（下一局/选人） */
    kind: 'lose',
    /** 结算文案（如「生存第 2 关通过！下一关更强…」） */
    msg: '',
    /** 重打参数：{ stage, ai, p1, p1a, p1b, conn, session } */
    retry: null,
  }),
  actions: {
    open(kind, msg, retry) {
      this.kind = kind === 'win' ? 'win' : 'lose';
      this.msg = msg || '';
      this.retry = retry || null;
      this.on = true;
      window.__tfSurvendKind = this.kind; // 探针观测点
    },
    close() { this.on = false; },
    /** 重打一关的公共跳转：stage=目标关，编队整队带回 */
    _gotoStage(stage) {
      const r = this.retry || {};
      const q = new URLSearchParams(location.search);
      const p = new URLSearchParams();
      p.set('mode', 'survival');
      p.set('stage', String(stage));
      p.set('ai', String(r.ai != null ? r.ai : (q.get('ai') || 3)));
      for (const k of ['p1', 'p1a', 'p1b']) {
        const v = r[k] !== undefined ? r[k] : q.get(k);
        if (v) p.set(k, v);
      }
      if (q.get('conn') === '1') { p.set('conn', '1'); if (q.get('session')) p.set('session', q.get('session')); }
      location.href = location.pathname + '?' + p.toString() + '&auto=1';
    },
    /** [败] 继续挑战：原编队重打本关（reload ?auto=1 同参数） */
    continueRetry() {
      this.close();
      this._gotoStage(this.retry ? this.retry.stage : Number(new URLSearchParams(location.search).get('stage') || 1));
    },
    /** [胜] 下一局：续关链（stage+1，ai 已乘系数） */
    nextStage() {
      const r = this.retry || {};
      this.close();
      this._gotoStage((r.stage || Number(new URLSearchParams(location.search).get('stage') || 1)) + 1);
    },
    /** 重新选人：回生存选人屏（进度保留） */
    reshuffle() {
      this.close();
      location.href = location.pathname + '?mode=survival' + (location.search.includes('conn=1') ? '&conn=1' : '');
    },
    /** 放弃：回主界面（进度保留历史最佳） */
    giveUp() {
      this.close();
      location.href = location.pathname + (location.search.includes('conn=1') ? '?conn=1' : '');
    },
  },
});

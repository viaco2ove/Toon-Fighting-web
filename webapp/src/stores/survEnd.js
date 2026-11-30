// 生存败北结算三选项（用户 2026-11-30 指令「继续挑战 / 重新选人 / 放弃」）：
// 旧版输掉=6s 自动回主界面；新版改为弹面板让玩家选——
//   继续挑战 = 原编队原关卡重打（进度保留）
//   重新选人 = 回生存选人屏（进度保留，可换队员）
//   放弃     = 回主界面（进度保留历史最佳）
import { defineStore } from 'pinia';

export const useSurvEndStore = defineStore('survEnd', {
  state: () => ({
    /** 面板是否显示 */
    on: false,
    /** 结算文案（如「生存中止于第 3 关 · 历史最佳 5 关」） */
    msg: '',
    /** 重打参数：{ stage, ai, p1, p1a, p1b, conn, session } */
    retry: null,
  }),
  actions: {
    open(msg, retry) {
      this.msg = msg || '';
      this.retry = retry || null;
      this.on = true;
    },
    close() { this.on = false; },
    /** 继续挑战：原编队重打本关（reload ?auto=1 同参数） */
    continueRetry() {
      const r = this.retry;
      this.close();
      if (!r) { this.giveUp(); return; }
      const p = new URLSearchParams();
      p.set('mode', 'survival');
      p.set('stage', String(r.stage));
      p.set('ai', String(r.ai));
      for (const [i, k] of ['p1', 'p1a', 'p1b'].entries()) {
        if (r[k]) p.set(k, r[k]);
      }
      if (r.conn) { p.set('conn', '1'); p.set('session', r.session || ''); }
      location.href = location.pathname + '?' + p.toString() + '&auto=1';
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

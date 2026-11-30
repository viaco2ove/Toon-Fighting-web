// 生存模式进度 store：对齐旧版 toonfight:survival-v2 分片口径
// 分片 key = 's:<sessionId>'（联动）| 'p:<packDir>'（离线）| 'default'
import { defineStore } from 'pinia';
import { useConnStore } from './conn.js';
import { usePackStore } from './pack.js';

const SURV_KEY = 'toonfight:survival-v2';

export const useSurvStore = defineStore('surv', {
  state: () => ({
    /** 分片表 { 'p:<dir>': {storyKey, storyName, stage, best, team, pack, ts} } */
    shards: {},
    /** 当前资产集 survival.json（preloadSurvival 拉取后落这里） */
    cfg: null,
    cfgLoaded: false,
    /** 探针观测点要求的敌方编队缓存（配置到达要清，见旧版 l.3816 注释） */
    oppTeam: null,
    oppTeamKey: null,
  }),
  getters: {
    storyKey(state) {
      const conn = useConnStore();
      const pack = usePackStore();
      if (conn.sessionId) return 's:' + conn.sessionId;
      if (pack.cur && pack.cur.dir) return 'p:' + pack.cur.dir;
      return 'default';
    },
    /** 当前分片的进度记录（无则 null） */
    progress(state) {
      const r = state.shards[this.storyKey];
      return r && typeof r === 'object' ? r : null;
    },
  },
  actions: {
    load() {
      try { this.shards = JSON.parse(localStorage.getItem(SURV_KEY) || '{}') || {}; }
      catch { this.shards = {}; }
    },
    /** 读任意分片（continue 链路按 storyKey 直取；无记录返回 null） */
    read(key) {
      const r = this.shards[key];
      return r && typeof r === 'object' ? r : null;
    },
    /** 写分片（合并 + ts 盖时间戳），同步落 localStorage */
    write(key, rec) {
      this.shards[key] = Object.assign({}, this.shards[key], rec, { ts: Date.now() });
      try {
        const all = JSON.parse(localStorage.getItem(SURV_KEY) || '{}');
        all[key] = this.shards[key];
        localStorage.setItem(SURV_KEY, JSON.stringify(all));
      } catch { /* 私密模式 */ }
    },
    clear(key) {
      delete this.shards[key];
      try {
        const all = JSON.parse(localStorage.getItem(SURV_KEY) || '{}');
        delete all[key];
        localStorage.setItem(SURV_KEY, JSON.stringify(all));
      } catch { /* 私密模式 */ }
    },
  },
});

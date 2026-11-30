// 选人屏 store：MODE/phase/slots/POOL 三栏街机两段式状态机
// 从旧 index.html l.3784-4730 平移 —— 状态结构不变（slots 存 POOL key，'?'=随机位）
import { defineStore } from 'pinia';

export const PAGE_SIZE = 6; // 一页 6 个（3×2）

export const useSelectStore = defineStore('select', {
  state: () => ({
    mode: 'versus',          // practice | versus | survival
    teamSize: 1,
    /** 出场位 {p1:[key|null|null], p2:[...]}，值=POOL key 或 '?'→随机 */
    slots: { p1: [null, null, null], p2: [null, null, null] },
    activeSlot: 'p1-0',
    phase: 1,                // 1=我方选人 2=对方选人 3=可开始
    page: 0,
    pageLock: false,
    /** 随机位集合（'1:0' 这种 side:idx）——「？」随机标定，重拳取消 */
    randSlots: [],
    /** 选人池：故事角色优先，否则本地 MUGEN 角色表 */
    pool: [],
  }),
  getters: {
    sideNumOf: (s) => (s.activeSlot.startsWith('p1') ? 1 : 2),
    filled(state) {
      return (side) => {
        const arr = state.slots[side === 1 ? 'p1' : 'p2'];
        for (let i = 0; i < state.teamSize; i++) if (!arr[i]) return false;
        return true;
      };
    },
    locked(state) {
      // 生存 p2 永远锁死（系统随机）
      return (side) => {
        if (state.mode === 'survival' && side === 2) return true;
        if (side === 1) return state.phase >= 2;
        return state.phase >= 3;
      };
    },
  },
  actions: {
    /** 重置选人状态（换模式/重进选人屏时调） */
    reset(mode, teamSize) {
      if (mode) this.mode = mode;
      if (teamSize) this.teamSize = teamSize;
      this.slots = { p1: [null, null, null], p2: [null, null, null] };
      this.activeSlot = 'p1-0';
      this.phase = 1;
      this.page = 0;
      this.pageLock = false;
      this.randSlots = [];
    },
  },
});

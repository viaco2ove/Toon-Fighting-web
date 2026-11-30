// 故事联动 store：对齐旧版 CONN 对象（index.html l.2244）
import { defineStore } from 'pinia';

export const useConnStore = defineStore('conn', {
  state: () => ({
    on: false,          // 后端联通
    sessionId: null,
    storyName: '',
    worldId: 0,
    /** {storyChars:[{name,roleType,side,charId,win,lose,profession}]} */
    roster: null,
    storyRoles: [],
    storyIntro: '',
    user: null,
    backendVersion: '',
  }),
});

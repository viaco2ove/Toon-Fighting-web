// 故事联动 store：对齐旧版 CONN 对象（index.html l.2244）
// saveLastSession/loadLastSession = 上次会话记忆（toonfight:session-v1，key 名不变）
import { defineStore } from 'pinia';

const STORY_KEY = 'toonfight:session-v1';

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
    sessions: null,
    user: null,
    backendVersion: '',
    /** 故事面板状态行（probeConn/openStory 写这里，组件响应式渲染——
     *  命令式写 DOM 会被 Vue 重渲染回滚，2026-11-30 联调实锤） */
    statusText: '检测联动服务…',
    statusCls: 'hint',
  }),
  actions: {
    saveLastSession(sid, storyName) {
      try { localStorage.setItem(STORY_KEY, JSON.stringify({ sessionId: sid, storyName: storyName || '' })); } catch { /* 私密模式 */ }
    },
    loadLastSession() {
      try { return JSON.parse(localStorage.getItem(STORY_KEY) || 'null'); } catch { return null; }
    },
  },
});

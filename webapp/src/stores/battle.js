// 战斗层运行时状态：不持久化，每局 startEngine/beginMatch 重置
import { defineStore } from 'pinia';

export const useBattleStore = defineStore('battle', {
  state: () => ({
    /** 引擎回合画面已立起（TF_FIGHT 收到 / 亮度兜底通过） */
    fightReady: false,
    /** 结算信号 latch（TF_OVER 后置位） */
    settled: false,
    /** 命令桥序号（engineCmdFile 的 seq 单调递增） */
    cmdSeq: 0,
    /** 回合比分 {1: n, 2: n}（#rann 横幅自计分） */
    rannScore: { 1: 0, 2: 0 },
    /** 当前上场角色（curP1/curP2，菜单/换人重打按这取实体） */
    curP1: null,
    curP2: null,
    /** 本局真实编队快照（结算面板「继续挑战/下一局」按这个重打）
     *  —— 不能从 URL 反查：选人屏开打时 URL 里根本没有 p1/p2 参数，
     *  反查只会拿到空串 → 重打变成兜底角色（2026-12-01 用户实锤 bug2） */
    roster: null,
  }),
  actions: {
    /** 记录本局编队（beginMatch 调用） */
    setRoster(r) { this.roster = r || null; },
  },
});

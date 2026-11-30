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
  }),
});

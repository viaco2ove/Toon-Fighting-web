// 全局共享的响应式状态：旧版 IIFE 里的 25 个可变全局按职责收进这里。
// 只放**跨屏共享**的运行时状态；单屏私有的（如选人 phase）留在各自 store。
export const shared = {
  /** 当前模式：practice | versus | survival */
  MODE: 'versus',
  /** 引擎是否已出帧（黑屏自愈/加载条的判据之一） */
  FIGHT_READY: false,
  /** 结算信号（TF_OVER 后 latch） */
  matchSettled: false,
};

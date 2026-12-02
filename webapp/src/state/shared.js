// 全局共享的响应式状态：旧版 IIFE 里的 25 个可变全局按职责收进这里。
// 只放**跨屏共享**的运行时状态；单屏私有的（如选人 phase）留在各自 store。
export const shared = {
  /** 当前模式：practice | versus | survival */
  MODE: 'versus',
  /** 引擎是否已出帧（黑屏自愈/加载条的判据之一） */
  FIGHT_READY: false,
  /** 结算信号（TF_OVER 后 latch） */
  matchSettled: false,
  /** 生存模式当前关卡（2026-12-02 survPick SPA 化新增）：
   *  #survpick 的继续/重新开始经这里把 stage 传给选人屏与开打难度（survAiAt），
   *  不再走 URL reload —— reload 会把 C5 的 wasm 预热产物一起清掉（主链路断预热）。
   *  0 = 未设置（开打难度回落 URL stage 或默认 1）；survPick 写入、beginMatchFromSelect 消费后清零 */
  survStage: 0,
};

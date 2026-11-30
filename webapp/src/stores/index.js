// 状态层：Pinia stores 按旧 IIFE 的 localStorage key 分片
// key 名全部不变（toonfight:*-v1/v2），旧数据平滑续用
export { useSettingsStore } from './settings.js';
export { usePackStore } from './pack.js';
export { useConnStore } from './conn.js';
export { useSurvStore } from './surv.js';
export { useBattleStore } from './battle.js';
export { useSelectStore, PAGE_SIZE } from './select.js';

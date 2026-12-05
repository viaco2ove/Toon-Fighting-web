// 黑匣子（2026-12-05）：把「对局生命周期事件」持久化到 localStorage，
// 用于事后还原「打着打着进加载中」的触发链。
// ★ 定位教训：PLU110 的 logcat 环形缓冲很小（每个 256KB），app 一旦被系统冻结
//   （灭屏 LcdOff）事后 `logcat -d` 里就一条 console 都不剩；而**全量**后台录制
//   `adb logcat -v time > file` 是能录到 Capacitor/Console 的（实测 2.3 万行）——
//   当时误判成「PLU110 console 进不了 logcat」是错的，别再按那个结论排查。
//   黑匣子的价值是：跨页面重载不丢 + 直接给出「谁挂的加载中」，与 logcat 互补。
// 事件：matchStart(开局) / readyOn(挂加载中+调用方) / reveal(揭幕撤加载) /
//       engineGone(自愈触发) / restart(同页重启) / recover / engerrOpen / settle
// 保留最近 60 条；观测点 window.__tfBB() 可读。探针 bbClear() 可清。
const KEY = 'tf-blackbox-v1';

function push(entry) {
  let arr = [];
  try { arr = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { arr = []; }
  arr.push(entry);
  if (arr.length > 60) arr.splice(0, arr.length - 60);
  try { localStorage.setItem(KEY, JSON.stringify(arr)); } catch { /* 私密模式 */ }
  try { window.__tfBBList = arr; } catch { /* */ }
}

/** 记一条事件。tag=事件名，data=补充字段（可含原因/状态快照） */
export function bb(tag, data) {
  const e = { t: Date.now(), tag };
  if (data) Object.assign(e, data);
  push(e);
}

export function bbRead() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}

export function bbClear() {
  try { localStorage.removeItem(KEY); } catch { /* */ }
  try { window.__tfBBList = []; } catch { /* */ }
}

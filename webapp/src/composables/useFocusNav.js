// 焦点导航系统（PS4 式）：摇杆/方向键在 UI 元素间移动焦点，
// 轻腿 = 确定（点击焦点元素），重拳 = 取消（返回上一级）。
//
// 【为什么不用 D-pad】用户选定「复用摇杆导航」：不新增 UI 元素，
//   推上/下 = 焦点上下移，推左/右 = 焦点在「同组内横移」或「调参数」。
//
// 【设计】
//   · 每个屏用 registerFocusables() 声明自己的可聚焦元素（DOM 选择器 + 网格分组）
//   · 焦点用 CSS class '.tfnav-focus' 标记（不用 outline，兼容深色背景）
//   · 方向键在 grid 里按「行优先」找最近元素：上=上一行同列、下=下一行同列、
//     左=同行左邻、右=同行右邻
//   · 轻腿/重拳不是 DOM 事件，而是由摇杆/手柄的按钮映射进来：
//     'a'(轻腿) → 激活焦点元素；'b'/'c'(重拳) → 取消/返回
//
// 【参数调节】可聚焦元素若带 data-tfnav-adjust（值域 min/max/step），
//   左/右在「该元素是 range/number/select」时会调值而不是移动焦点。
import { ref, reactive } from 'vue';

/** 当前焦点索引（-1 = 无焦点） */
export const focusIndex = ref(-1);
/** 当前屏的焦点网格 */
const grid = reactive({
  /** @type {{el: HTMLElement, group: string, row: number, col: number, adjust: object|null}[]} */
  items: [],
  /** 当前屏 id（换屏时清空） */
  screen: '',
  /** 焦点可见（True 时才画高亮） */
  visible: false,
});

/** 焦点高亮 class */
const FOCUS_CLS = 'tfnav-focus';

/** 清理所有焦点标记 */
function clearMarks() {
  for (const it of grid.items) it.el.classList.remove(FOCUS_CLS);
  // ★还要清「历史高亮过的元素」：换屏/换页签后旧元素离开 grid.items，
  //   只清 grid.items 清不到它们 → 页面上残留多个 .tfnav-focus，
  //   document.querySelector('.tfnav-focus') 会取到别的屏的旧元素 → 焦点判定全错位
  for (const el of markedEls) {
    if (el && el.classList) el.classList.remove(FOCUS_CLS);
  }
  markedEls.clear();
}

/** 曾经被高亮的元素（跨屏/跨页签清理用） */
const markedEls = new Set();

/** 应用当前焦点的高亮 */
export function applyFocus() {
  clearMarks();
  const it = grid.items[focusIndex.value];
  if (!it || !grid.visible) return;
  it.el.classList.add(FOCUS_CLS);
  markedEls.add(it.el);
  // 滚动进可视区（选人屏格子多、设置页长）
  try {
    it.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } catch { /* 老浏览器无 scrollIntoView 选项 */ }
}

/** 设置当前屏的焦点网格
 *  @param {string} screen  屏 id（home/select/settings/story/...）
 *  @param {{el:HTMLElement, group?:string, row?:number, col?:number, adjust?:object}[]} items
 *  @param {boolean} visible 是否显示焦点
 */
export function setFocusables(screen, items, visible = true) {
  const changed = grid.screen !== screen;
  // ★必须先清旧数组的高亮（换页签时旧元素会离开 grid.items，
  //   之后 clearMarks() 再也清不到它 → 页面上会残留多个 .tfnav-focus，
  //   querySelector 取到旧的第一个 → 焦点判定全错位）
  clearMarks();
  if (changed) {
    grid.items = [];
    focusIndex.value = -1;
  }
  grid.screen = screen;
  const next = (items || []).filter((x) => x && x.el && x.el.isConnected);
  // 内容变化但屏没变（页签切换 / 列表刷新）：旧焦点元素不在新列表里 → 焦点重置到第一个
  const keepIdx = !changed && focusIndex.value >= 0 && focusIndex.value < next.length
    && grid.items[focusIndex.value] && grid.items[focusIndex.value].el === next[focusIndex.value].el;
  grid.items = next;
  grid.visible = visible;
  if (!keepIdx) focusIndex.value = next.length ? 0 : -1;
  applyFocus();
}

/** 当前屏是否可导航（战斗中不可 —— 战斗用引擎输入） */
// 探针观测点（项目 __tf* 惯例）：当前焦点网格快照
window.__tfFocusState = function () { return JSON.stringify({ screen: grid.screen, n: grid.items.length, idx: focusIndex.value, visible: grid.visible }); };
export function focusEnabled() {
  return grid.visible && grid.items.length > 0;
}

/* ---- 焦点网格栈（2026-12-05）：弹窗打开=push 自己的网格，关闭=pop 恢复底屏网格。
   没有它：弹窗关闭后底屏（如主界面）的网格已被覆盖/清空，方向键/手柄全失灵。 ---- */
const focusStack = [];
/** 压栈并切到新网格（弹窗打开时用） */
export function pushFocusables(screen, items, visible = true) {
  focusStack.push({ screen: grid.screen, items: grid.items.slice(), visible: grid.visible });
  setFocusables(screen, items, visible);
}
/** 出栈并恢复上一层网格（弹窗关闭时用；栈空则清空） */
export function popFocusables() {
  const prev = focusStack.pop();
  if (prev) { setFocusables(prev.screen, prev.items, prev.visible); return; }
  clearMarks();
  grid.items = [];
  grid.screen = '';
  focusIndex.value = -1;
  grid.visible = false;
}

/** 找某方向的下一个焦点元素
 *  @param {'up'|'down'|'left'|'right'} dir
 */
function findNext(dir) {
  const items = grid.items;
  if (!items.length) return -1;
  const cur = items[focusIndex.value];
  if (!cur) return 0;
  let best = -1, bestScore = Infinity;
  for (let i = 0; i < items.length; i++) {
    if (i === focusIndex.value) continue;
    const it = items[i];
    // 同组优先（同一 group 内横移/竖移更符合直觉）
    const sameGroup = it.group === cur.group;
    let dr = it.row - cur.row, dc = it.col - cur.col;
    let score = Infinity;
    // ★距离越近分数越小（越小越优先）：
    //   主方向距离 × 10 + 横向偏差（偏差只作轻罚，不压过主方向）
    //   （曾写成 100-dr*10 → 距离越远分越小 → 一次跳到最远的那一行）
    if (dir === 'up' && dr < 0) score = (-dr) * 10 + Math.abs(dc);
    else if (dir === 'down' && dr > 0) score = dr * 10 + Math.abs(dc);
    else if (dir === 'left' && dc < 0) score = (-dc) * 10 + Math.abs(dr) * 0.5;
    else if (dir === 'right' && dc > 0) score = dc * 10 + Math.abs(dr) * 0.5;
    if (score === Infinity) continue;
    if (!sameGroup) score += 1000; // 跨组惩罚
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}

/** 方向导航（轻推触发一次；持续推时由调用方做重复触发） */
export function navDirection(dir) {
  if (!focusEnabled()) return false;
  const cur = grid.items[focusIndex.value];
  // 焦点元素带 adjust 且左右方向 → 调参数而不是移动焦点
  if ((dir === 'left' || dir === 'right') && cur && cur.adjust) {
    return adjustFocused(dir === 'right' ? 1 : -1);
  }
  const next = findNext(dir);
  if (next < 0) return false;
  focusIndex.value = next;
  applyFocus();
  return true;
}

/** 调节焦点元素的参数（左右） */
export function adjustFocused(delta) {
  const cur = grid.items[focusIndex.value];
  if (!cur || !cur.adjust) return false;
  const a = cur.adjust;
  if (a.kind === 'range' || a.kind === 'number') {
    const min = a.min ?? 0, max = a.max ?? 100, step = a.step ?? 1;
    let v = Number(a.get()) + delta * step;
    if (v < min) v = min;
    if (v > max) v = max;
    a.set(v);
    return true;
  }
  if (a.kind === 'select') {
    const opts = a.options || [];
    if (!opts.length) return false;
    let i = opts.findIndex((o) => String(o) === String(a.get()));
    if (i < 0) i = 0;
    else i = (i + delta + opts.length) % opts.length;
    a.set(opts[i]);
    return true;
  }
  if (a.kind === 'checkbox') {
    a.set(!a.get());
    return true;
  }
  return false;
}

/** 激活焦点元素（轻腿 = 确定） */
export function activateFocused() {
  if (!focusEnabled()) return false;
  const cur = grid.items[focusIndex.value];
  if (!cur) return false;
  // 有 adjust 的元素（如 range）→ 轻腿 = 切换/进入编辑；没有就点它
  if (cur.activate) { cur.activate(); return true; }
  cur.el.click();
  return true;
}

/** 取消（重拳 = 返回/取消）—— 由各屏自己实现
 *  ★按屏注册：多个屏都会 setCancelHandler，用「屏 id → handler」表，
 *     cancelFocused() 只调当前屏的（否则后注册的屏会覆盖别的屏的）。 */
const cancelHandlers = new Map();
export function setCancelHandler(fn, screen = '') {
  if (!screen) { cancelHandler = fn; return; }
  cancelHandlers.set(screen, fn);
}
let cancelHandler = null;
/** 当前屏的取消处理器（未注册屏 id 时回退到全局 handler） */
export function cancelFocused() {
  const h = cancelHandlers.get(grid.screen) || cancelHandler;
  if (h) return h();
  return false;
}

/** 屏幕切换时清焦点 */
export function resetFocusNav() {
  clearMarks();
  grid.items = [];
  grid.screen = '';
  focusIndex.value = -1;
  grid.visible = false;
}

// 探针/调试观测点：当前屏、焦点索引、焦点元素、可聚焦项数
window.__tfFocus = () => ({
  screen: grid.screen,
  index: focusIndex.value,
  visible: grid.visible,
  count: grid.items.length,
  focusedEl: grid.items[focusIndex.value] ? (grid.items[focusIndex.value].el.id || grid.items[focusIndex.value].el.className) : null,
  enabled: focusEnabled(),
});

// 探针/调试观测点：手动触发导航（模拟摇杆推方向）
window.__tfNav = (dir) => {
  const ok = navDirection(dir);
  return {
    ok,
    index: focusIndex.value,
    focusedEl: grid.items[focusIndex.value] ? (grid.items[focusIndex.value].el.id || grid.items[focusIndex.value].el.className) : null,
    items: grid.items.map((it) => ({ id: it.el.id || it.className, group: it.group, row: it.row, col: it.col })),
  };
};

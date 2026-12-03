// 焦点导航系统（PS4 式）：摇杆/方向键在 UI 元素间移动焦点，
// 轻拳 = 确定（点击焦点元素），重拳 = 取消（返回上一级）。
//
// 【为什么不用 D-pad】用户选定「复用摇杆导航」：不新增 UI 元素，
//   推上/下 = 焦点上下移，推左/右 = 焦点在「同组内横移」或「调参数」。
//
// 【设计】
//   · 每个屏用 registerFocusables() 声明自己的可聚焦元素（DOM 选择器 + 网格分组）
//   · 焦点用 CSS class '.tfnav-focus' 标记（不用 outline，兼容深色背景）
//   · 方向键在 grid 里按「行优先」找最近元素：上=上一行同列、下=下一行同列、
//     左=同行左邻、右=同行右邻
//   · 轻拳/重拳不是 DOM 事件，而是由摇杆/手柄的按钮映射进来：
//     'a'(轻拳) → 激活焦点元素；'b'/'c'(重拳) → 取消/返回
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
}

/** 应用当前焦点的高亮 */
export function applyFocus() {
  clearMarks();
  const it = grid.items[focusIndex.value];
  if (!it || !grid.visible) return;
  it.el.classList.add(FOCUS_CLS);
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
  if (grid.screen !== screen) {
    clearMarks();
    grid.items = [];
    focusIndex.value = -1;
  }
  grid.screen = screen;
  grid.items = (items || []).filter((x) => x && x.el && x.el.isConnected);
  grid.visible = visible;
  // 初始焦点 = 第一个元素（没有焦点就等于「不能导航」）
  if (focusIndex.value < 0 && grid.items.length) focusIndex.value = 0;
  // 元素列表变化时按元素引用找回焦点（否则索引会指向别的元素）
  else if (focusIndex.value >= grid.items.length) focusIndex.value = grid.items.length - 1;
  applyFocus();
}

/** 当前屏是否可导航（战斗中不可 —— 战斗用引擎输入） */
export function focusEnabled() {
  return grid.visible && grid.items.length > 0;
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
    if (dir === 'up' && dr < 0) score = -dr * 10 + Math.abs(dc);
    else if (dir === 'down' && dr > 0) score = dr * 10 + Math.abs(dc);
    else if (dir === 'left' && dc < 0) score = -dc * 10 + Math.abs(dr) * 0.5;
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

/** 激活焦点元素（轻拳 = 确定） */
export function activateFocused() {
  if (!focusEnabled()) return false;
  const cur = grid.items[focusIndex.value];
  if (!cur) return false;
  // 有 adjust 的元素（如 range）→ 轻拳 = 切换/进入编辑；没有就点它
  if (cur.activate) { cur.activate(); return true; }
  cur.el.click();
  return true;
}

/** 取消（重拳 = 返回/取消）—— 由各屏自己实现 */
let cancelHandler = null;
export function setCancelHandler(fn) { cancelHandler = fn; }
export function cancelFocused() {
  if (cancelHandler) return cancelHandler();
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

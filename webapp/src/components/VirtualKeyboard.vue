<script setup>
// 虚拟键盘（2026-12-03 用户需求，PS4 式）：
//   · 聚焦任何 <input>/<textarea> 时自动弹出
//   · 输入框始终显示在键盘【上方】不被遮挡
//   · 手机自带键盘被屏蔽（input readonly + inputmode=none）
//   · ★ 真键盘双通道（2026-12-04 用户需求）：readonly 只挡系统软键盘/原生输入，
//     keydown 仍会触发 → 真键盘按键映射进与虚拟键盘同一条 buf 管线
//     （可打印字符/退格/删除/左右/Home/End/Enter=确定/Esc=取消/Ctrl+V 粘贴/Ctrl+C 复制），
//     桌面真键盘、手机蓝牙键盘都可用；IME 组合键不映射
//   · 轻拳/重拳语义：键盘弹出时「确定」= 确认输入并收起，「取消」= 放弃并收起
//
// 实现要点：
//   1. 用 focusin 捕获（捕获阶段）——比每个输入框绑 focus 稳
//   2. 屏蔽系统键盘：readonly + inputmode=none（部分 WebView 单靠 inputmode 仍会弹）
//   3. 位置：fixed 定位到视口底部，输入框用 fixed 定位在键盘顶部上方
//      （用 visualViewport 高度算，手机地址栏收起/键盘弹起都跟随）
//   4. 点击输入框本体 = 放置光标（readonly 输入框允许鼠标点选），同步虚拟光标，不收起
import { ref, onMounted, onBeforeUnmount, nextTick, watch } from 'vue';
import { useAppStore } from '../stores/app.js';

const app = useAppStore();

const kbOn = ref(false);
/** 关闭中标志：防止 close() 触发的重渲染 → focusin → 键盘立刻弹回 */
let closing = false;
/** 当前输入目标 */
const target = ref(null);
/** 目标输入框的当前值（虚拟键盘维护） */
const buf = ref('');
/** 光标位置（末尾） */
const caret = ref(0);
/** 视口高度（键盘弹起时变小） */
const vh = ref(window.innerHeight);

const LOWER = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];
const LOWER_SHIFT = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
];
const shifted = ref(false);

/** 目标输入框的浮动位置（fixed，键盘上方） */
const boxStyle = ref({});

function isTextInput(el) {
  if (!el || !el.tagName) return false;
  const t = el.tagName.toLowerCase();
  if (t !== 'input' && t !== 'textarea') return false;
  const ty = (el.getAttribute('type') || 'text').toLowerCase();
  // 这些类型用系统控件更好（滑块/复选框/颜色…），不接管
  return !['range', 'checkbox', 'radio', 'color', 'file', 'button', 'submit', 'number'].includes(ty);
}

/** 打开键盘 */
function openFor(el) {
  if (!isTextInput(el)) return;
  // ★关闭过程中禁止重开：close() 里 dispatchEvent('input') 会触发 Vue 重渲染，
  //   渲染后输入框可能再次获得焦点 → focusin → 键盘被立刻弹回来（实测「确定」按了不关）
  if (closing) return;
  // ★换目标时还原旧输入框：Tab/点击切换焦点后旧框若留着 readonly，
  //   键盘收起后它永远打不了字（真键盘通道也废）
  if (target.value && target.value !== el) {
    try { target.value.removeAttribute('readonly'); target.value.removeAttribute('inputmode'); } catch { /* */ }
  }
  target.value = el;
  buf.value = el.value || '';
  caret.value = buf.value.length;
  kbOn.value = true;
  shifted.value = false;
  // 屏蔽系统键盘：readonly + 阻止 focus 时的软键盘
  el.setAttribute('readonly', 'readonly');
  el.setAttribute('inputmode', 'none');
  positionBox();
  syncToTarget();
}

/** 关闭键盘（保留/放弃） */
function close(commit) {
  closing = true;
  const el = target.value;
  if (el) {
    el.removeAttribute('readonly');
    el.removeAttribute('inputmode');
    if (commit) {
      el.value = buf.value;
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch { /* Vue 绑定 */ }
      try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch { /* */ }
    }
    try { el.blur(); } catch { /* */ }
  }
  kbOn.value = false;
  target.value = null;
  buf.value = '';
  // 下一帧再放开锁定（等 Vue 重渲染 + blur 生效）
  setTimeout(() => { closing = false; }, 120);
}

/** 把缓冲写回输入框（实时，让 Vue 的 v-model 同步） */
function syncToTarget() {
  const el = target.value;
  if (!el) return;
  el.value = buf.value;
  try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch { /* */ }
}

/** 浮动输入框的位置：视口底部（键盘上方）居中 */
function positionBox() {
  const el = target.value;
  if (!el) { boxStyle.value = {}; return; }
  const r = el.getBoundingClientRect();
  const kbH = kbHeight();
  const top = Math.max(8, vh.value - kbH - (r.height + 10));
  boxStyle.value = {
    top: top + 'px',
    left: Math.max(8, Math.min(window.innerWidth - r.width - 8, r.left)) + 'px',
    width: Math.min(r.width, window.innerWidth - 16) + 'px',
    height: r.height + 'px',
  };
}

/** 虚拟键盘高度（CSS 里是 42vh 左右，这里跟实际元素一致） */
function kbHeight() {
  const el = document.getElementById('vfkb');
  if (!el) return 240;
  const h = el.getBoundingClientRect().height;
  return h || 240;
}

/* ---- 键入动作 ---- */
function type(ch) {
  if (caret.value > buf.value.length) caret.value = buf.value.length;
  buf.value = buf.value.slice(0, caret.value) + ch + buf.value.slice(caret.value);
  caret.value += ch.length;
  syncToTarget();
  positionBox();
}
function backspace() {
  if (caret.value <= 0) return;
  buf.value = buf.value.slice(0, caret.value - 1) + buf.value.slice(caret.value);
  caret.value -= 1;
  syncToTarget();
  positionBox();
}
/** 真键盘 Delete：删光标后一个字符（虚拟键盘只有 ⌫，这是真键盘补的） */
function fwdDelete() {
  if (caret.value >= buf.value.length) return;
  buf.value = buf.value.slice(0, caret.value) + buf.value.slice(caret.value + 1);
  syncToTarget();
  positionBox();
}
function space() { type(' '); }
function clearAll() { buf.value = ''; caret.value = 0; syncToTarget(); positionBox(); }
function moveCaret(d) {
  caret.value = Math.max(0, Math.min(buf.value.length, caret.value + d));
  positionBox();
}

/* ---- 事件接线 ---- */
let onFocusIn = null, onKeyDown = null, onResize = null, onVisualViewport = null, onDocDown = null, onClickCaret = null;

onMounted(() => {
  // 捕获阶段的 focusin：任何 input 聚焦都接管
  onFocusIn = (e) => {
    const el = e.target;
    if (!isTextInput(el)) return;
    // 系统设置里的文本框也接管（服务器地址、账号）
    openFor(el);
  };
  document.addEventListener('focusin', onFocusIn, true);

  // 点击键盘外部 → 收起键盘（提交已输入的内容）；点输入框本体除外（=放置光标）
  onDocDown = (e) => {
    if (!kbOn.value) return;
    const kb = document.getElementById('vfkb');
    const box = document.querySelector('.vfkb-input');
    if (kb && (kb.contains(e.target) || (box && box.contains(e.target)))) return;
    if (target.value && (e.target === target.value || target.value.contains(e.target))) return;
    close(true);
  };
  document.addEventListener('pointerdown', onDocDown, true);

  // ★ 真键盘双通道：readonly 挡的是系统软键盘/原生输入，keydown 仍触发 →
  //   把真键盘按键映射进与虚拟键盘同一条 buf 管线（桌面/手机蓝牙键盘通用）。
  //   只拦映射到的键；Tab/功能键放行（Tab 换焦点由 openFor 清理旧框 readonly）。
  onKeyDown = (e) => {
    if (!kbOn.value) return;
    const el = e.target;
    if (!el || !el.tagName) return;
    const t = el.tagName.toLowerCase();
    if (t !== 'input' && t !== 'textarea') return;
    if (e.isComposing) return; // IME 组合期不映射，避免吞候选键
    const k = e.key;
    const mod = e.ctrlKey || e.metaKey;
    let handled = true;
    if (mod && (k === 'v' || k === 'V')) {
      // readonly 收不到原生 paste → 走剪贴板 API（无权限/失败静默跳过）
      try { navigator.clipboard && navigator.clipboard.readText().then((txt) => { if (txt && kbOn.value) type(txt); }).catch(() => {}); } catch { /* */ }
    } else if (mod && (k === 'c' || k === 'C')) {
      try { navigator.clipboard && navigator.clipboard.writeText(buf.value).catch(() => {}); } catch { /* */ }
    } else if (k === 'Backspace') backspace();
    else if (k === 'Delete') fwdDelete();
    else if (k === 'ArrowLeft') moveCaret(-1);
    else if (k === 'ArrowRight') moveCaret(1);
    else if (k === 'Home') { caret.value = 0; positionBox(); }
    else if (k === 'End') { caret.value = buf.value.length; positionBox(); }
    else if (k === 'Enter') close(true);
    else if (k === 'Escape') close(false);
    else if (k === 'Tab') { close(true); handled = false; } // 提交收起，焦点照常移动
    // 可打印字符（e.key 已含 Shift 大小写）；放行 AltGr(ctrl+alt) 出的字符，拦纯 Ctrl/Meta 组合
    else if (k.length === 1 && !e.metaKey && !(e.ctrlKey && !e.altKey)) type(k);
    else handled = false; // Tab/功能键/其它组合键不拦
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  };
  document.addEventListener('keydown', onKeyDown, true);

  // 点击输入框本体：readonly 输入框允许鼠标放置光标 → 同步虚拟光标（不收起键盘）
  onClickCaret = (e) => {
    if (!kbOn.value || !target.value || e.target !== target.value) return;
    const p = target.value.selectionStart;
    if (typeof p === 'number') { caret.value = p; positionBox(); }
  };
  document.addEventListener('click', onClickCaret, true);

  const onVp = () => {
    vh.value = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    positionBox();
  };
  onVisualViewport = onVp;
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onVp);
  onResize = () => { vh.value = window.innerHeight; positionBox(); };
  window.addEventListener('resize', onResize);
});

onBeforeUnmount(() => {
  document.removeEventListener('focusin', onFocusIn, true);
  if (onDocDown) document.removeEventListener('pointerdown', onDocDown, true);
  document.removeEventListener('keydown', onKeyDown, true);
  if (onClickCaret) document.removeEventListener('click', onClickCaret, true);
  window.removeEventListener('resize', onResize);
  if (window.visualViewport && onVisualViewport) window.visualViewport.removeEventListener('resize', onVisualViewport);
  if (target.value) close(false);
});

watch(() => app.screen, () => { if (kbOn.value && app.screen !== 'settings') close(false); });

// 供外部（虚拟手柄的确定/取消）调用
window.__tfVkbConfirm = () => { if (kbOn.value) { close(true); return true; } return false; };
window.__tfVkbCancel = () => { if (kbOn.value) { close(false); return true; } return false; };
</script>

<template>
  <!-- 浮动输入框（显示在键盘上方，不被遮挡） -->
  <div v-if="kbOn" class="vfkb-input" :style="boxStyle">
    <input
      :value="buf"
      readonly
      tabindex="-1"
      class="vfkb-field"
      @input="buf = $event.target.value; caret = buf.length">
  </div>

  <!-- 虚拟键盘本体 -->
  <div id="vfkb" :class="{ on: kbOn }">
    <div class="vfkb-row vfkb-top">
      <button class="vk vk-shift" :class="{ on: shifted }" @click="shifted = !shifted">⇧</button>
      <div class="vfkb-preview">{{ buf || ' ' }}</div>
      <button class="vk vk-ok" @click="close(true)">确定</button>
      <button class="vk vk-cancel" @click="close(false)">取消</button>
    </div>
    <div v-for="(row, ri) in (shifted ? LOWER_SHIFT : LOWER)" :key="'r' + ri" class="vfkb-row">
      <button v-for="ch in row" :key="ch" class="vk" @click="type(ch)">{{ ch }}</button>
    </div>
    <div class="vfkb-row vfkb-bottom">
      <button class="vk vk-wide" @click="clearAll">清空</button>
      <button class="vk vk-move" @click="moveCaret(-1)">←</button>
      <button class="vk vk-space" @click="space">空格</button>
      <button class="vk vk-move" @click="moveCaret(1)">→</button>
      <button class="vk vk-wide" @click="backspace">⌫</button>
    </div>
    <div class="vfkb-row vfkb-num">
      <button v-for="n in ['1','2','3','4','5','6','7','8','9','0']" :key="'n'+n" class="vk vk-num" @click="type(n)">{{ n }}</button>
      <button class="vk vk-wide" @click="type('-')">-</button>
      <button class="vk vk-wide" @click="type('.')">.</button>
      <button class="vk vk-wide" @click="type('/')">/</button>
      <button class="vk vk-wide" @click="type(':')">:</button>
    </div>
  </div>
</template>

<style scoped>
/* 浮动输入框（键盘上方） */
.vfkb-input{position:fixed;z-index:120;pointer-events:none}
.vfkb-input .vfkb-field{width:100%;height:100%;pointer-events:auto;
  background:rgba(10,12,20,.96);border:2px solid var(--gold);border-radius:8px;
  color:#ffe9e0;font-family:inherit;font-size:15px;padding:0 10px;outline:none}

/* 虚拟键盘 */
#vfkb{position:fixed;left:0;right:0;bottom:0;z-index:118;display:none;
  padding:6px 6px calc(6px + env(safe-area-inset-bottom));
  background:rgba(8,9,14,.97);border-top:1px solid rgba(255,255,255,.14);
  flex-direction:column;gap:5px;touch-action:manipulation}
#vfkb.on{display:flex}
.vfkb-row{display:flex;gap:4px;justify-content:center;flex-wrap:wrap}
.vk{flex:1 1 0;min-width:30px;min-height:40px;padding:8px 2px;border-radius:6px;
  background:#1b2030;border:1px solid #2f3850;color:#ffe9e0;font-family:inherit;
  font-size:15px;font-weight:700;cursor:pointer;-webkit-tap-highlight-color:transparent}
.vk:active{background:#2a3350;border-color:var(--gold)}
.vk.on{background:rgba(255,194,51,.2);border-color:var(--gold)}
.vk-space{flex:3 1 0}
.vk-wide{flex:1.6 1 0;font-size:13px}
.vk-num{flex:1 1 0;font-size:14px}
.vk-move{flex:1 1 0}
.vfkb-top{align-items:center}
.vfkb-preview{flex:1 1 auto;min-width:80px;max-width:46vw;height:34px;line-height:34px;
  padding:0 8px;border-radius:6px;background:#12161f;border:1px solid #2a3346;
  color:#c9b98a;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vk-ok{background:rgba(63,185,80,.18);border-color:#2f7d3c}
.vk-cancel{background:rgba(255,59,48,.15);border-color:#7d2f2c}
.vfkb-num{flex-wrap:wrap}
</style>
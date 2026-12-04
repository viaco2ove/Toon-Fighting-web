// 泛技能按键绑定（2026-12-03 用户需求）：
//   键盘 P1：1/2/3/4 触发技能条 4 个槽位，q = 换组（翻页）
//   键盘 P2：7/8/9/0 触发技能条 4 个槽位，p = 换组
//   手柄：右摇杆上下左右 = 选槽位并触发，R3（右摇杆按下）= 换组
//
// 【为什么键名用 KeyboardEvent.code】与 settingsLabels.js / settings.keys 同口径
//   （'Digit1' / 'KeyQ'），跨键盘布局稳定。
//
// 【手柄部分】浏览器 Gamepad API 的按键是「按下沿」事件（无 keyup），
//   摇杆是模拟量 → 用轴过阈值（±0.5）当「按下沿」，越过时触发一次。
//   技能条的手柄槽位选择：右摇杆上下左右 → 依次循环 4 个槽位
//   （上一格/下一格），R3 → 换组。
import { useSettingsStore } from '../stores/settings.js';
// 手柄泛技能绑定名 → 浏览器索引（按钮名 SDL 槽名反查 + 摇杆轴名 [idx, sign]）
import { ENGINE_TO_BROWSER_BTN, AXIS_TO_ENGINE } from './useGamepad.js';

/** 技能冷却表（与 renderSkills 共用）—— 冷却中的技能不重复触发 */
const CD_UNTIL = new Map();

/** 当前选中的槽位（手柄右摇杆用；键盘直接由按键决定，不改这个） */
let padSlot = 0;

/** 取技能条当前页的技能按钮（DOM 顺序 = 渲染顺序） */
function skillButtons() {
  const root = document.getElementById('skills');
  if (!root) return [];
  return Array.from(root.querySelectorAll('button[data-sname]'));
}

/** 高亮手柄当前选中的槽位（视觉反馈：右摇杆选到哪个） */
function markPadSlot() {
  const btns = skillButtons();
  btns.forEach((b, i) => b.classList.toggle('sksel', i === padSlot));
}

/** 触发第 i 个技能（0..3） */
export function triggerSkillSlot(i) {
  const btns = skillButtons();
  const b = btns[i];
  markPadSlot();
  if (!b || b.disabled) return false;
  b.click();   // 走 renderSkills 里已经绑好的 click（冷却检查 + 指令注入 + 浮字）
  return true;
}

/** 换组（翻页）—— 与技能条上的「🔁换组」按钮同行为 */
export function nextSkillPage() {
  const root = document.getElementById('skills');
  if (!root) return false;
  const t = Array.from(root.querySelectorAll('button')).find((b) => /换组/.test(b.textContent || ''));
  if (!t) return false;
  t.click();
  return true;
}

/* ---------------- 键盘 ---------------- */
let keyBound = false;

export function installSkillKeys() {
  if (keyBound) return;
  keyBound = true;
  document.addEventListener('keydown', onSkillKey, true);
}

function onSkillKey(e) {
  // 只在战斗中生效
  if (!window.__tfEngineStarted) return;
  const st = useSettingsStore();
  const code = e.code;
  // P1
  for (let i = 0; i < 4; i++) {
    if (code === st.skillKeys.p1[i]) {
      e.preventDefault(); e.stopPropagation();
      triggerSkillSlot(i);
      return;
    }
  }
  if (code === st.skillKeys.p1Next) {
    e.preventDefault(); e.stopPropagation();
    nextSkillPage();
    return;
  }
  // P2（本地双人时）
  for (let i = 0; i < 4; i++) {
    if (code === st.skillKeys.p2[i]) {
      e.preventDefault(); e.stopPropagation();
      triggerSkillSlot(i);
      return;
    }
  }
  if (code === st.skillKeys.p2Next) {
    e.preventDefault(); e.stopPropagation();
    nextSkillPage();
    return;
  }
}

/* ---------------- 手柄（2026-12-04 改为可配置绑定）----------------
   读 settings.skillKeys.p1Pad/p1PadNext（P2 用 p2Slot 分配的手柄）：
   4 个槽位各绑一个手柄输入（按钮名或轴名，与手柄页「按键映射」同一名称空间），
   按下沿（按钮 pressed / 轴越过阈值）= 直接触发该槽技能；换组输入 = nextSkillPage。
   旧行为（右摇杆上下循环切槽）废弃——「每输入=一个槽」直触，语义与键盘 1/2/3/4 一致。 */
let padTimer = null;

/** 输入名 → [轴索引, 正负]：'LS_X-' → [0,-1]、'RS_Y+' → [3,+1]（useGamepad AXIS_TO_ENGINE 反查） */
const PAD_AXIS_EDGE = {};
for (const [k, name] of Object.entries(AXIS_TO_ENGINE)) {
  const m = /^(\d)([+-])$/.exec(k);
  if (m) PAD_AXIS_EDGE[name] = [Number(m[1]), m[2] === '-' ? -1 : 1];
}
/** 某输入名在给定手柄上当前是否「按下」 */
function padInputDown(pad, name) {
  if (!name) return false;
  const bi = ENGINE_TO_BROWSER_BTN[name];
  if (bi !== undefined) return !!(pad.buttons && pad.buttons[bi] && pad.buttons[bi].pressed);
  const ax = PAD_AXIS_EDGE[name];
  if (ax) { const v = (pad.axes && pad.axes[ax[0]]) || 0; return v * ax[1] > 0.5; }
  return false;
}

export function installSkillPadWatch() {
  if (padTimer) return;
  const prev = {};   // { 'p<side>_<i>': bool } 边沿记忆
  padTimer = setInterval(() => {
    if (!window.__tfEngineStarted) return;   // 只在战斗中生效
    const st = useSettingsStore();
    if (!st.gamepad || st.gamepad.on === false) return;
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    for (const [side, slotRaw, acts, nextName] of [
      [1, st.gamepad.p1Slot, st.skillKeys.p1Pad, st.skillKeys.p1PadNext],
      [2, st.gamepad.p2Slot, st.skillKeys.p2Pad, st.skillKeys.p2PadNext],
    ]) {
      const slot = Number(slotRaw);
      // P1 未指定槽位时取第一个已连接手柄；P2 没分配手柄（-1）不监听
      const pad = slot >= 0 ? pads[slot]
        : (side === 1 ? pads.find((p) => p && p.connected) : null);
      if (!pad || !pad.buttons) continue;
      for (let i = 0; i < 4; i++) {
        const k = 'p' + side + '_' + i;
        const dn = padInputDown(pad, acts[i]);
        if (dn && !prev[k]) { padSlot = i; triggerSkillSlot(i); }
        prev[k] = dn;
      }
      const kn = 'p' + side + '_N';
      const dnN = padInputDown(pad, nextName);
      if (dnN && !prev[kn]) nextSkillPage();
      prev[kn] = dnN;
    }
  }, 80);
}

export function uninstallSkillPadWatch() {
  if (padTimer) { clearInterval(padTimer); padTimer = null; }
}

/** 供设置页/探针读当前状态 */
export function skillKeyState() {
  const st = useSettingsStore();
  return {
    p1: st.skillKeys.p1.slice(),
    p1Next: st.skillKeys.p1Next,
    p2: st.skillKeys.p2.slice(),
    p2Next: st.skillKeys.p2Next,
    padSlot,
    buttons: skillButtons().map((b) => b.dataset.sname),
  };
}

// 探针/调试观测点
window.__tfSkillKeyState = skillKeyState;

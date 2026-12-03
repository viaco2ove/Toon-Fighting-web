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

/* ---------------- 手柄 ---------------- */
let padTimer = null;
const padPrev = { x: 0, y: 0, r3: false };

/** 右摇杆推上/下 = 上/下一格；推左/右 = 上一组/下一组（翻页）；R3 = 换组 */
export function installSkillPadWatch() {
  if (padTimer) return;
  padTimer = setInterval(() => {
    if (!window.__tfEngineStarted) return;
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    // 找已分配给 P1 的手柄（settings.gamepad.p1Slot）
    const st = useSettingsStore();
    const slot = st.gamepad ? st.gamepad.p1Slot : -1;
    const pad = slot >= 0 ? pads[slot] : pads.find((p) => p && p.connected);
    if (!pad || !pad.axes) return;
    // standard mapping：axes[2]=右摇杆X，axes[3]=右摇杆Y
    const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0;
    const TH = 0.5;
    const prev = padPrev;
    // 上下：切槽位（4 格循环）
    if (ry < -TH && prev.y >= -TH) {
      padSlot = (padSlot + 3) % 4;
      triggerSkillSlot(padSlot);
    } else if (ry > TH && prev.y <= TH) {
      padSlot = (padSlot + 1) % 4;
      triggerSkillSlot(padSlot);
    }
    // 左右：换组
    if ((rx < -TH && prev.x >= -TH) || (rx > TH && prev.x <= TH)) {
      nextSkillPage();
    }
    prev.x = rx; prev.y = ry;
    // R3 = 浏览器按钮索引 11（standard mapping）→ 换组
    const r3 = !!(pad.buttons && pad.buttons[11] && pad.buttons[11].pressed);
    if (r3 && !prev.r3) nextSkillPage();
    prev.r3 = r3;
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

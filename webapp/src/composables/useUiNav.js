// UI 界面导航输入桥（2026-12-04 用户需求：实体手柄 + 键盘能操作界面）
//
// 【现状缺口】焦点导航（useFocusNav）此前只被「虚拟手柄 DOM 事件」消费：
//   摇杆/按钮 pointerdown → navDirection/activateFocused/cancelFocused。
//   真键盘方向键没有任何监听；实体手柄 Gamepad API 只有 useGamepad 的
//   观测轮询（设置页显示用），战斗走引擎原生 [Joystick_PN]——UI 界面没人消费。
//
// 【本模块】非战斗界面把两类输入映射到同一套焦点导航：
//   键盘：方向键=导航，Enter=确定，Esc=取消（输入框聚焦/虚拟键盘弹出/录制
//         键位时不劫持——那些处理者在捕获阶段已 stop，不会漏到这里）
//   手柄：十字键(12-15)+左摇杆=导航（边沿触发+按住 220ms 连发，等效键盘重复率），
//         A(0)/START(9)=确定，B(1)=取消；选人屏优先走 __tfPadSelPress 专属语义
import { useSettingsStore } from '../stores/settings.js';
import { startGamepadWatch, gamepadState } from './useGamepad.js';
import { navDirection, activateFocused, cancelFocused, focusEnabled } from './useFocusNav.js';

const DIR_BTN = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const DIRS = ['up', 'down', 'left', 'right'];
const KEY_DIR = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/** 导航观测点（探针/调试用，项目 window.__tf* 惯例）：最近 N 条输入→导航事件 */
const navLog = [];
window.__tfUiNavLog = navLog;
function logNav(src, what) {
  navLog.push({ t: Date.now(), src, what });
  if (navLog.length > 40) navLog.shift();
}

/** 当前能否劫持输入做界面导航 */
function canNav() {
  // ★ 2026-12-04：生存结算弹窗（#survend）虽是 battle 屏，但引擎已结束，必须可导航
  const survEl = document.getElementById('survend');
  const survOn = !!(survEl && survEl.classList.contains('on'));
  if (window.__tfEngineStarted && !survOn) return false; // 战斗中：键盘归引擎、手柄归引擎原生映射
  if (!focusEnabled()) return false;                    // 本屏没注册焦点元素
  const vfkb = document.getElementById('vfkb');
  if (vfkb && vfkb.classList.contains('on')) return false; // 虚拟键盘打字中（真键盘双通道）
  const ae = document.activeElement;
  if (ae && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)) return false;
  return true;
}

let installed = false;
export function installUiNav() {
  if (installed) return;
  installed = true;

  /* ---- 键盘 ---- */
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!canNav()) return;
    if (KEY_DIR[e.key]) {
      e.preventDefault(); // 拦住页面滚动
      navDirection(KEY_DIR[e.key]);
      logNav('key', KEY_DIR[e.key]);
    } else if (e.key === 'Enter') {
      // activeElement 本身是按钮时交给原生 Enter（避免双触发）
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
      e.preventDefault();
      logNav('key', 'enter');
      activateFocused();
    } else if (e.key === 'Escape') {
      if (cancelFocused()) { e.preventDefault(); logNav('key', 'esc'); }
    }
  });

  /* ---- 实体手柄（Gamepad API 观测轮询的消费端）---- */
  startGamepadWatch(); // 幂等；100ms 刷新 gamepadState.live
  let prevBtns = {};      // {devIndex: [bool]}
  let prevDirs = {};      // {dir: true} 按住状态
  const repT = {};        // 连发定时器
  /** 设备有输入信号（按钮按下或轴偏转）？——多模拟器环境下 index0 常是零状态幽灵设备 */
  function hasSignal(d) {
    return (d.buttons || []).some((b) => b) || (d.axes || []).some((v) => Math.abs(v) > 0.15);
  }
  /** 选 UI 导航用手柄：p1Slot 优先；否则取「有信号」的设备并锁定（信号消失期间保持同一台，
   *  避免按键松开的瞬间跳到另一台设备导致边沿记忆错乱） */
  let lockedIdx = null;
  function pickDev() {
    const live = gamepadState.live || {};
    const st = useSettingsStore();
    const slot = st.gamepad ? Number(st.gamepad.p1Slot) : -1;
    if (slot >= 0 && live[slot]) return { dev: live[slot], idx: String(slot) };
    const scan = () => {
      for (const k of Object.keys(live)) {
        if (hasSignal(live[k])) { lockedIdx = k; return { dev: live[k], idx: k }; }
      }
      return null;
    };
    if (lockedIdx != null && live[lockedIdx]) {
      if (hasSignal(live[lockedIdx])) return { dev: live[lockedIdx], idx: lockedIdx };
      // 锁定台静默：别的台有输入才换锁（松开按键的间隙不跳）
      return scan() || { dev: live[lockedIdx], idx: lockedIdx };
    }
    return scan();
  }
  function fireDir(dir, src) {
    const selEl = document.getElementById('select');
    if (selEl && selEl.classList.contains('on') && window.__tfPadSelPress && window.__tfPadSelPress(dir) === true) return;
    navDirection(dir);
    logNav('pad-' + src, dir);
  }
  setInterval(() => {
    const sel = canNav() && (!useSettingsStore().gamepad || useSettingsStore().gamepad.on !== false) ? pickDev() : null;
    const dev = sel ? sel.dev : null;
    const cur = {};
    const srcOf = {};
    if (dev) {
      const b = dev.buttons || [];
      for (const [bi, dir] of Object.entries(DIR_BTN)) if (b[+bi]) { cur[dir] = true; srcOf[dir] = 'hat-btn'; }
      const ax = dev.axes || [];
      // 摇杆覆盖标记（与十字键同向时优先记摇杆来源）
      if (ax[1] < -0.5) { cur.up = true; srcOf.up = 'stick'; }
      if (ax[1] > 0.5) { cur.down = true; srcOf.down = 'stick'; }
      if (ax[0] < -0.5) { cur.left = true; srcOf.left = 'stick'; }
      if (ax[0] > 0.5) { cur.right = true; srcOf.right = 'stick'; }
    }
    for (const dir of DIRS) {
      if (cur[dir] && !prevDirs[dir]) {
        fireDir(dir, srcOf[dir]);
        clearInterval(repT[dir]);
        repT[dir] = setInterval(() => { if (canNav()) navDirection(dir); }, 220);
      } else if (!cur[dir] && prevDirs[dir]) {
        clearInterval(repT[dir]);
        repT[dir] = 0;
      }
    }
    prevDirs = cur;
    // A/B/START 上升沿（与虚拟手柄导航模式同语义：选人屏先走专属处理）
    if (dev) {
      const idx = sel.idx;
      const pb = prevBtns[idx] || [];
      const press = (i) => dev.buttons[i] && !pb[i];
      const selEl = document.getElementById('select');
      const onSel = selEl && selEl.classList.contains('on');
      if (press(0)) { if (!(onSel && window.__tfPadSelPress && window.__tfPadSelPress('a') === true)) { logNav('pad', 'A'); activateFocused(); } }
      if (press(1)) { if (!(onSel && window.__tfPadSelPress && window.__tfPadSelPress('b') === true)) { logNav('pad', 'B'); cancelFocused(); } }
      if (press(9)) { if (!(onSel && window.__tfPadSelPress && window.__tfPadSelPress('start') === true)) { logNav('pad', 'START'); activateFocused(); } }
      // ★ 2026-12-04 用户需求：设置页 LB/RB（按钮 4/5）= 上/下一页签
      const setEl = document.getElementById('settings');
      if (setEl && setEl.classList.contains('on')) {
        const tabs = [...document.querySelectorAll('#st-tabs button')];
        if (tabs.length) {
          const cur = tabs.findIndex((b) => b.classList.contains('on'));
          if (press(4)) { tabs[(cur - 1 + tabs.length) % tabs.length].click(); logNav('pad', 'LB'); }
          if (press(5)) { tabs[(cur + 1) % tabs.length].click(); logNav('pad', 'RB'); }
        }
      }
      prevBtns[idx] = dev.buttons.slice();
    } else {
      prevBtns = {};
    }
  }, 90);
}

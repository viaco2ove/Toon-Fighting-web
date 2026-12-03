// 手柄管理：枚举 / 惰性唤醒提示 / 按键名映射 / 实时按键反馈
//
// 【关键事实 1】浏览器 Gamepad API 是「惰性枚举」：手柄插着不动时
//   navigator.getGamepads() 全是 null，**动一下摇杆或按任意键才出现**。
//   （2026-12-03 真机实测：Xbox 360 Controller (XInput STANDARD GAMEPAD)，
//     mapping=standard, buttons=17, axes=4；不动 → null，动 → 立刻出现。）
//   → UI 必须给出「动一下手柄」的提示，否则用户以为不支持。
//
// 【关键事实 2】引擎的按钮名不是浏览器索引，而是 SDL 序的名字
//   （input_js.go ButtonToStringLUT）：A/B/X/Y/BACK/HOME/START/LS/RS/LB/RB/
//   DP_U/DP_D/DP_L/DP_R + 轴当按钮 LS_X-/LS_X+/LS_Y-/LS_Y+/LT/RT/RS_*。
//   浏览器 standard mapping 的按钮索引 → SDL 槽 由 sdlOrderToBrowser 决定：
//     SDL槽 = sdlOrderToBrowser.indexOf(浏览器idx)
//   浏览器 idx: 0=A 1=B 2=X 3=Y 4=LB 5=RB 6=LT 7=RT 8=BACK 9=START
//                10=L3 11=R3 12=DP上 13=DP下 14=DP左 15=DP右 16=HOME
//   SDL槽:     0=A 1=B 2=X 3=Y 4=BACK 5=GUID 6=START 7=LS 8=RS 9=LB 10=RB
//                11=DP上 12=DP下 13=DP左 14=DP右
//   → 浏览器 4(LB) 是 SDL 槽 9 → 名字 "LB"；浏览器 9(START) 是 SDL 槽 6 → "START"
//
// 【关键事实 3】引擎原生支持手柄按键映射：user-config.ini 的 [Joystick_PN] 段
//   （config.go:433 → joystickConfig；input.go:239 GetJoystickState 消费）。
//   段格式：Joystick = <槽位>，a/b/c/x/y/z/up/down/left/right/start/d/w = <按钮名>。
//   没写该段时兜底是 KeyConfig{Joy: i-1}（P1→槽0, P2→槽1），
//   但按键名全空 → StringToButtonLUT[""] = 0 → 所有攻击键都落到 A 键。
import { ref, reactive } from 'vue';

// 浏览器 standard mapping 的按钮索引 → 人类可读名（用于 UI 显示）
export const BROWSER_BTN_NAMES = {
  0: 'A（下）', 1: 'B（右）', 2: 'X（左）', 3: 'Y（上）',
  4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT',
  8: 'BACK/SELECT', 9: 'START', 10: 'L3（左摇杆按下）', 11: 'R3（右摇杆按下）',
  12: '十字键↑', 13: '十字键↓', 14: '十字键←', 15: '十字键→', 16: 'HOME',
};

// 浏览器按钮索引 → 引擎 config 里的按钮名（SDL 槽名）
// 由 sdlOrderToBrowser 反推：SDL槽 = sdlOrderToBrowser.indexOf(browserIdx)
export const BROWSER_TO_ENGINE_BTN = {
  0: 'A', 1: 'B', 2: 'X', 3: 'Y',
  4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT',
  8: 'BACK', 9: 'START', 10: 'LS', 11: 'RS',
  12: 'DP_U', 13: 'DP_D', 14: 'DP_L', 15: 'DP_R',
};

// 引擎按钮名 → 浏览器按钮索引（反查，给 UI 显示用）
export const ENGINE_TO_BROWSER_BTN = Object.fromEntries(
  Object.entries(BROWSER_TO_ENGINE_BTN).map(([b, n]) => [n, Number(b)])
);

/** 摇杆轴 → 引擎的轴当按钮名（方向 → 名字）
 *  引擎语义（input.go handleAxisBtn）：LS_Y- = 左摇杆Y负(上)、LS_X- = 左(左)、
 *  LS_X+ = 右、LS_Y+ = 下；RS_* 同理；LT/RT 是扳机轴。 */
export const AXIS_TO_ENGINE = {
  '0-': 'LS_X-', '0+': 'LS_X+', '1-': 'LS_Y-', '1+': 'LS_Y+',
  '2-': 'RS_X-', '2+': 'RS_X+', '3-': 'RS_Y-', '3+': 'RS_Y+',
};

export const gamepadState = reactive({
  /** 已枚举到的设备：[{ index, id, mapping, buttons, axes, connected }] */
  devices: [],
  /** 是否已经至少枚举过一次（用于区分「没插」与「插了但没动」） */
  everSeen: false,
  /** 实时按键：{ [deviceIndex]: { buttons:[bool], axes:[num] } } */
  live: {},
  /** 最近一次按键事件：{ deviceIndex, kind:'btn'|'axis', index, name } */
  lastInput: null,
});

let pollTimer = null;
let listenersInstalled = false;

/** 读一次全部手柄状态 */
function readPads() {
  const out = [];
  if (!navigator.getGamepads) return out;
  const pads = navigator.getGamepads();
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (!p || !p.connected) continue;
    out.push({
      index: i,
      id: p.id,
      mapping: p.mapping || 'unknown',
      buttonCount: p.buttons.length,
      axisCount: p.axes.length,
      hasRumble: !!p.vibrationActuator,
      buttons: p.buttons.map((b) => b.pressed),
      buttonValues: p.buttons.map((b) => b.value),
      axes: Array.from(p.axes),
    });
  }
  return out;
}

/** 比较新旧按键，找出「刚按下」的键（用于录制 + 实时反馈） */
function diffPressed(prev, cur) {
  if (!prev) return null;
  for (let i = 0; i < cur.buttons.length; i++) {
    if (cur.buttons[i] && !prev.buttons[i]) {
      return { kind: 'btn', index: i, name: BROWSER_TO_ENGINE_BTN[i] || ('btn' + i) };
    }
  }
  // 轴：越过阈值才算「按下」（摇杆轻推也算）
  for (let i = 0; i < cur.axes.length; i++) {
    const v = cur.axes[i];
    const pv = prev.axes[i] ?? 0;
    if (Math.abs(v) < 0.5) continue;
    if (Math.abs(pv) < 0.5) {
      const dir = v < 0 ? '-' : '+';
      return { kind: 'axis', index: i, name: AXIS_TO_ENGINE[i + dir] || ('axis' + i) };
    }
  }
  return null;
}

/** 开始轮询手柄（幂等）。有设备时降低频率，空闲时也保持低频以便检测「惰性唤醒」。 */
export function startGamepadWatch() {
  if (pollTimer) return;
  if (!listenersInstalled) {
    listenersInstalled = true;
    window.addEventListener('gamepadconnected', () => { gamepadState.everSeen = true; poll(); });
    window.addEventListener('gamepaddisconnected', () => { poll(); });
  }
  const poll = () => {
    const pads = readPads();
    const prev = gamepadState.live;
    const live = {};
    for (const p of pads) {
      const prevDev = prev ? prev[p.index] : null;
      const hit = diffPressed(prevDev, p);
      if (hit) gamepadState.lastInput = { deviceIndex: p.index, ...hit };
      live[p.index] = { buttons: p.buttons, buttonValues: p.buttonValues, axes: p.axes };
    }
    gamepadState.live = live;
    gamepadState.devices = pads.map((p) => ({
      index: p.index, id: p.id, mapping: p.mapping,
      buttonCount: p.buttonCount, axisCount: p.axisCount, hasRumble: p.hasRumble,
    }));
    if (pads.length) gamepadState.everSeen = true;
  };
  poll();
  // 100ms 一轮：足够捕捉按键按下沿（人手按键最快 ~30ms），又不至于太费
  pollTimer = setInterval(poll, 100);
}

export function stopGamepadWatch() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

/** 设备显示名（去掉厂商前缀噪音，取可读部分） */
export function padDisplayName(p) {
  if (!p) return '';
  let n = String(p.id || '');
  n = n.replace(/\s*\(.*?\)\s*$/, '');          // 去掉尾部括号
  n = n.replace(/^(XInput\s+)?/i, '');
  return (n || String(p.id || '')).trim();
}

/** 是否有手柄（已枚举到的） */
export function hasGamepad() {
  return gamepadState.devices.length > 0;
}

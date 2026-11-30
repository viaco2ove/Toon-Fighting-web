// 虚拟手柄注入组合式函数（旧 index.html l.3652-3783 原样平移）：
// 摇杆八方向（对角双键）+ 六键 data-act 注入，走 settings.keys.p1 反查 + KeyboardEvent
import { useSettingsStore } from '../stores/settings.js';
import { CODE2INI } from './settingsLabels.js';
import { setEngineStarted } from './useCombatBridge.js';

const INI2CODE = (() => {
  const m = {};
  for (const [code, tok] of Object.entries(CODE2INI)) m[tok] = code;
  return m;
})();
export { INI2CODE };

function isTouchDevice() {
  return (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
}
function padVisible() {
  const st = useSettingsStore();
  if (st.pad === 'show') return true;
  if (st.pad === 'hide') return false;
  return isTouchDevice();
}

let engineStartedFlag = false;
export function setPadEngineStarted(v) { engineStartedFlag = v; setEngineStarted(v); }
let selPadOn = true;

/** 注入总入口（原生档走 /api/engine/key，wasm 合成 KeyboardEvent） */
export function injectKey(type, code) {
  if (window.__tfEngineNative) {
    fetch('/api/engine/key', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, down: type === 'keydown' }), keepalive: true,
    }).catch(() => {});
    return;
  }
  document.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
}

/** 手柄/技能条/悬浮球显隐（旧 applyPad 口径） */
export function applyPad() {
  const st = useSettingsStore();
  const padEl = document.getElementById('pad');
  if (!padEl) return;
  const selEl = document.getElementById('select');
  const selOn = !engineStartedFlag && selEl && selEl.classList.contains('on');
  const outside = document.getElementById('home').classList.contains('on')
    || document.getElementById('story').classList.contains('on');
  const inBattle = engineStartedFlag && !outside;
  padEl.classList.toggle('selmode', selOn);
  padEl.classList.toggle('on', selOn ? selPadOn : (inBattle && padVisible() && st.battle.padui));
  const uitog = document.getElementById('uitog');
  if (uitog) uitog.classList.toggle('on', inBattle || selOn);
}

/** 装配手柄事件（App 挂载后调一次） */
export function installPad() {
  const padEl = document.getElementById('pad');
  const selEl = document.getElementById('select');
  const st = useSettingsStore();
  if (!padEl) return;

  function padDispatch(btn, type) {
    const tok = st.keys.p1[btn.dataset.act];
    const code = INI2CODE[tok];
    if (!code) return;
    injectKey(type, code);
  }
  for (const btn of padEl.querySelectorAll('button[data-act]')) {
    btn.addEventListener('pointerdown', (e) => {
      if (!engineStartedFlag && selEl && selEl.classList.contains('on')) {
        e.preventDefault();
        btn.classList.add('pressed');
        setTimeout(() => btn.classList.remove('pressed'), 180);
        // 选人屏键位语义（A=确定 / B、C=取消 / START=开始流程）——
        // 完整版在 SelectScreen 事件接线里（selectStart/lightPunch/heavyPunch）
        window.__tfPadSelPress && window.__tfPadSelPress(btn.dataset.act);
        return;
      }
      if (!engineStartedFlag) return;
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* 无 capture 环境 */ }
      btn.classList.add('pressed');
      padDispatch(btn, 'keydown');
    });
    const release = (e) => {
      if (!btn.classList.contains('pressed')) return;
      if (e.cancelable) e.preventDefault();
      btn.classList.remove('pressed');
      padDispatch(btn, 'keyup');
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // 摇杆：拖动 → 八方向键注入
  const joyEl = document.getElementById('joy');
  const stickEl = document.getElementById('stick');
  const joyDirEl = document.getElementById('joydir');
  const JOY_R = 46, JOY_DEAD = 13;
  const JOY_ACTS = ['up', 'down', 'left', 'right'];
  const JOY_LBL = { up: '↑', down: '↓', left: '←', right: '→' };
  const joyDown = {};
  function joyKey(act, down) {
    if (!!joyDown[act] === !!down) return;
    joyDown[act] = !!down;
    if (!engineStartedFlag) return;
    const tok = st.keys.p1[act];
    const code = tok && INI2CODE[tok];
    if (!code) return;
    injectKey(down ? 'keydown' : 'keyup', code);
  }
  function joyMove(e) {
    const r = joyEl.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > JOY_R) { dx *= JOY_R / d; dy *= JOY_R / d; }
    stickEl.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
    const keys = [];
    if (d >= JOY_DEAD) {
      const a = Math.atan2(-dy, dx) * 180 / Math.PI;
      if (a > 22.5 && a < 157.5) keys.push('up');
      if (a > -157.5 && a < -22.5) keys.push('down');
      if (a > -67.5 && a < 67.5) keys.push('right');
      if (a > 112.5 || a < -112.5) keys.push('left');
    }
    joyDirEl.textContent = keys.map((k) => JOY_LBL[k]).join('+');
    for (const act of JOY_ACTS) joyKey(act, keys.includes(act));
  }
  function joyReset() {
    joyEl.classList.remove('grabbing');
    stickEl.style.transform = '';
    joyDirEl.textContent = '';
    for (const act of JOY_ACTS) joyKey(act, false);
  }
  joyEl.addEventListener('pointerdown', (e) => {
    if (!engineStartedFlag && !(selEl && selEl.classList.contains('on'))) return;
    e.preventDefault();
    try { joyEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    joyEl.classList.add('grabbing');
    joyMove(e);
  });
  joyEl.addEventListener('pointermove', (e) => {
    if (joyEl.hasPointerCapture(e.pointerId)) joyMove(e);
  });
  joyEl.addEventListener('pointerup', joyReset);
  joyEl.addEventListener('pointercancel', joyReset);
  joyEl.addEventListener('lostpointercapture', joyReset);
  joyEl.addEventListener('contextmenu', (e) => e.preventDefault());
  // 切后台/失焦松开所有方向键，避免按键卡死
  window.addEventListener('blur', () => {
    if (JOY_ACTS.some((a) => joyDown[a])) joyReset();
  });
}

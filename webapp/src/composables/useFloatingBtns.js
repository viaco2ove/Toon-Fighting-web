// 悬浮球双钮（旧 index.html l.4737-4865 平移）：
//   #rotbtn  横竖屏切换（点按=切方向；拖动=挪位置，位置记忆 toonfight:rot-v1）
//   #uitog   手柄/技能键显隐（仅战斗/选人屏显示；点按=切 padui 或 selPadOn；
//            拖动=挪位置，位置记忆 toonfight:ui-v1；resize 钳回视口防「转屏后消失」）
import { useSettingsStore } from '../stores/settings.js';
import { applyPad, padOn, toggleSelPad } from './usePadJoy.js';

function toast(msg) {
  const el = document.getElementById('sel-toast');
  if (el) { el.textContent = msg; el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 2000); return; }
  console.log('[tf]', msg);
}

const ROT_KEY = 'toonfight:rot-v1';
const UITOG_KEY = 'toonfight:ui-v1';

/** 通用悬浮件拖动（点按/拖动二合一；位置记忆 localStorage key）。
 *  供 #rotbtn/#uitog 与 FpsOverlay（帧数条）共用 —— 移动阈值 7px 区分点按与拖动。 */
export function attachDrag(el, key, onTap) {
  let drag = null;
  el.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, l: el.offsetLeft, t: el.offsetTop, moved: false };
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* 无 capture 环境 */ }
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 7) return;
    drag.moved = true;
    el.style.left = Math.max(2, Math.min(innerWidth - el.offsetWidth - 2, drag.l + dx)) + 'px';
    el.style.top = Math.max(2, Math.min(innerHeight - el.offsetHeight - 2, drag.t + dy)) + 'px';
    el.style.right = 'auto';
  });
  const up = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (moved) {
      try { localStorage.setItem(key, JSON.stringify({ l: el.style.left, t: el.style.top })); } catch (e) { /* 私密模式 */ }
      return;
    }
    if (onTap) onTap();
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', () => { drag = null; });
}

function clampBtn(el, key) {
  if (el.style.right !== 'auto') return; // 还挂在默认锚点时不会出界
  const w = el.offsetWidth, h = el.offsetHeight;
  const l = parseFloat(el.style.left) || 0;
  const t = parseFloat(el.style.top) || 0;
  const nl = Math.max(2, Math.min(innerWidth - w - 2, l));
  const nt = Math.max(2, Math.min(innerHeight - h - 2, t));
  if (nl === l && nt === t) return;
  el.style.left = nl + 'px';
  el.style.top = nt + 'px';
  try { localStorage.setItem(key, JSON.stringify({ l: el.style.left, t: el.style.top })); } catch (e) { /* 私密模式 */ }
}

/** 横竖屏切换（旧 setOrientation）：原生走插件锁方向；浏览器退回全屏+orientation.lock */
async function setOrientation(o) {
  const cap = window.Capacitor;
  const P = cap && cap.Plugins && cap.Plugins.ScreenOrientation;
  if (P && cap.isNativePlatform && cap.isNativePlatform()) {
    await P.lock({ orientation: o });
    return true;
  }
  try {
    if (!document.fullscreenElement) { try { await document.documentElement.requestFullscreen(); } catch (e) { /* 全屏失败继续 */ } }
    await screen.orientation.lock(o);
    return true;
  } catch (e) { return false; }
}

/** 装配双悬浮球（App 挂载后调一次） */
export function installFloatingBtns() {
  // ---- #rotbtn 横竖屏 ----
  const rotEl = document.getElementById('rotbtn');
  if (!rotEl) return;
  const rotTarget = () => (innerWidth >= innerHeight ? 'portrait' : 'landscape');
  function renderRot() {
    const t = rotTarget();
    rotEl.firstElementChild.textContent = t === 'portrait' ? '⇅' : '⇄';
    rotEl.lastElementChild.textContent = t === 'portrait' ? '竖屏' : '横屏';
  }
  attachDrag(rotEl, ROT_KEY, async () => {
    const target = rotTarget();
    let ok = false;
    try { ok = await setOrientation(target); } catch (e) { /* 锁不了方向 */ }
    toast(ok ? (target === 'landscape' ? '已切横屏' : '已切竖屏') : '此环境锁不了方向（安卓 APK 内可用）');
    setTimeout(renderRot, 400);
  });
  try {
    const p = JSON.parse(localStorage.getItem(ROT_KEY) || 'null');
    if (p && p.l && p.t) { rotEl.style.right = 'auto'; rotEl.style.left = p.l; rotEl.style.top = p.t; }
  } catch (e) { /* 私密模式 */ }
  clampBtn(rotEl, ROT_KEY);
  renderRot();

  // ---- #uitog 手柄显隐 ----
  const uitogEl = document.getElementById('uitog');
  let renderUitog = () => {};
  if (uitogEl) {
    renderUitog = () => {
      const st = useSettingsStore();
      uitogEl.classList.toggle('off', !st.battle.padui);
      uitogEl.lastElementChild.textContent = st.battle.padui ? '手柄' : '隐藏';
    };
    attachDrag(uitogEl, UITOG_KEY, () => {
      const st = useSettingsStore();
      const selEl = document.getElementById('select');
      // 选人屏：切的是选人屏自己的手柄显隐（selPadOn，走 usePadJoy 的 padOn ref）
      if (selEl && selEl.classList.contains('on') && !window.__tfEngineStarted) {
        toggleSelPad();
        toast(padOn.value ? '选人屏手柄已显示' : '选人屏手柄已隐藏');
        return;
      }
      st.battle.padui = !st.battle.padui;
      st.save();
      renderUitog();
      applyPad();
      toast(st.battle.padui ? '手柄与技能键已显示' : '手柄与技能键已隐藏');
    });
    try {
      const p = JSON.parse(localStorage.getItem(UITOG_KEY) || 'null');
      if (p && p.l && p.t) { uitogEl.style.right = 'auto'; uitogEl.style.left = p.l; uitogEl.style.top = p.t; }
    } catch (e) { /* 私密模式 */ }
    clampBtn(uitogEl, UITOG_KEY);
    renderUitog();
  }
  addEventListener('resize', () => { renderRot(); clampBtn(rotEl, ROT_KEY); if (uitogEl) clampBtn(uitogEl, UITOG_KEY); });
}

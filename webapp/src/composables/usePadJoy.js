// 虚拟手柄注入组合式函数（旧 index.html l.3652-3783 原样平移）：
// 摇杆八方向（对角双键）+ 六键 data-act 注入，走 settings.keys.p1 反查 + KeyboardEvent
import { ref } from 'vue';
import { useSettingsStore } from '../stores/settings.js';
import { useAppStore } from '../stores/app.js';
import { CODE2INI } from './settingsLabels.js';
import { setEngineStarted } from './useCombatBridge.js';
import {
  navDirection, activateFocused, cancelFocused, focusEnabled, focusIndex,
} from './useFocusNav.js';

const INI2CODE = (() => {
  const m = {};
  for (const [code, tok] of Object.entries(CODE2INI)) m[tok] = code;
  return m;
})();
export { INI2CODE };

let engineStartedFlag = false;
export function setPadEngineStarted(v) { engineStartedFlag = v; setEngineStarted(v); }

/** ★ 全局虚拟手柄显隐（2026-12-04 用户需求）：
 *    · 全部界面（主界面/故事/选人/设置/战斗）都可显示
 *    · 悬浮球 #uitog 全界面可见，点按=全局显隐切换，可拖动（位置记忆 toonfight:ui-v1）
 *    · 默认显示；设置里显式选「始终隐藏」才默认关（一旦被球切过，以球为准并持久化）
 *    · 旧的「选人屏专用 selPadOn」并入这个全局开关 */
const PADSHOW_KEY = 'toonfight:padshow-v1';
export const padShow = ref((function () {
  try { const v = localStorage.getItem(PADSHOW_KEY); if (v !== null) return v === '1'; } catch { /* 私密模式 */ }
  try { return useSettingsStore().pad !== 'hide'; } catch { return true; }
})());
export function setPadShow(v) {
  padShow.value = !!v;
  try { localStorage.setItem(PADSHOW_KEY, padShow.value ? '1' : '0'); } catch { /* */ }
  applyPad();
}
export function togglePadShow() { setPadShow(!padShow.value); return padShow.value; }

/** 内容页（设置/故事）临时显示手柄：只在当前页有效，离开页面复位（2026-12-05） */
let contentPadOn = false;
export function toggleContentPad() { contentPadOn = !contentPadOn; applyPad(); return contentPadOn; }
export function isContentPadOn() { return contentPadOn; }
/** padtog/兼容导出：padOn 就是全局 padShow（SelectScreen 模板 :class 用——命令式 classList 会被 Vue 回滚） */
export const padOn = padShow;
/** 兼容旧调用名：切的就是全局显隐 */
export function toggleSelPad() { return togglePadShow(); }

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

/** 手柄/技能条/悬浮球显隐（2026-12-04 改：全局 padShow，全部界面可显示） */
export function applyPad() {
  const st = useSettingsStore();
  const padEl = document.getElementById('pad');
  if (!padEl) return;
  const selEl = document.getElementById('select');
  const selOn = !engineStartedFlag && selEl && selEl.classList.contains('on');
  const homeEl = document.getElementById('home');
  const storyEl = document.getElementById('story');
  const setEl = document.getElementById('settings');
  // ★主界面/设置页/故事页也要虚拟手柄（PS4 式导航）——2026-12-03 用户需求
  const navScreen = (homeEl && homeEl.classList.contains('on'))
    || (storyEl && storyEl.classList.contains('on'))
    || (setEl && setEl.classList.contains('on'));
  const outside = (homeEl && homeEl.classList.contains('on'))
    || (storyEl && storyEl.classList.contains('on'));
  // ★ 2026-12-04：生存结算弹窗（#survend）也是「可导航界面」——引擎可能已退出但
  //   屏幕仍是 battle，user 实测弹窗上手柄/虚拟手柄全无效。这里把它当导航屏处理。
  const survEl = document.getElementById('survend');
  const survOn = !!(survEl && survEl.classList.contains('on'));
  const inBattle = engineStartedFlag && !outside && !survOn;
  // ★ 2026-12-05 真机遮挡扫描：设置/故事这类「内容页」上，手柄按钮会压住右侧
  //   控件（实测最高 30%，录制钮/下拉被 A/B 键盖住）→ 内容页默认不显示手柄，
  //   悬浮球仍常驻，点按可临时显示（离开页面自动复位）。主界面内容居中不重叠，照常显示。
  const contentPage = (setEl && setEl.classList.contains('on'))
    || (storyEl && storyEl.classList.contains('on'));
  const homeOn = !!(homeEl && homeEl.classList.contains('on'));
  // 显隐真源=全局 padShow（悬浮球可切，持久化）；战斗里技能条另受 padui 管
  const showPadHere = padShow.value && (
    selOn || survOn || homeOn || (contentPage && contentPadOn) || (inBattle && st.battle.padui));
  padEl.classList.toggle('selmode', selOn);
  padEl.classList.toggle('navmode', survOn || (!engineStartedFlag && (selOn || navScreen)));
  padEl.classList.toggle('on', showPadHere);
  // 技能条显隐（旧 l.3683 口径：战斗中 + 手柄 UI 开 + 该角色有招式才显示）。
  // ★ 2026-12-05 用户实锤：技能条（泛技能按键）也算手柄 UI 的一部分——
  //   悬浮球隐藏手柄时要连它一起藏（键盘 1/2/3/4 快捷键不受影响，只是不显示）。
  const skillsEl = document.getElementById('skills');
  if (skillsEl) {
    // 招式数量不直接问 useMoves（它 import 本文件的 injectKey → 循环依赖），
    // 看技能条自己的内容：有按钮=有招式（renderSkills 已按口径渲染）
    const has = skillsEl.children.length > 0;
    skillsEl.classList.toggle('on', inBattle && padShow.value && st.battle.padui && has);
  }
  // ★悬浮球「手柄/隐藏」：除载入屏外全部界面常驻（2026-12-04 用户需求）
  const uitog = document.getElementById('uitog');
  if (uitog) {
    let onBoot = false;
    try { onBoot = useAppStore().screen === 'boot'; } catch { /* store 未就绪 */ }
    uitog.classList.toggle('on', !onBoot);
  }
}

/** 装配手柄事件（App 挂载后调一次） */
export function installPad() {
  const padEl = document.getElementById('pad');
  const selEl = document.getElementById('select');
  const st = useSettingsStore();
  if (!padEl) return;

  // 显隐响应式驱动（迁移漏项 2026-11-30 实锤）：旧版每次 openSelect/startEngine
  // 都手动调 applyPad()；Vue 版屏幕切换走 store，这里 watch screen 兜住所有路径
  // （选人屏/战斗/回主界面），不再依赖调用方记得调。
  const app = useAppStore();
  let lastScreen = '';
  setInterval(() => {
    if (app.screen !== lastScreen) {
      lastScreen = app.screen;
      // ★ 2026-12-04：回 UI 屏必须复位「引擎已启动」标志（P2-lite 同页重启后
      //   这个 flag 只被 beginMatch 置 true、从没有置 false → 打完一局回主界面/
      //   失败弹窗，虚拟手柄还在往引擎注入按键而不是导航）。
      if (app.screen !== 'battle' && engineStartedFlag) setPadEngineStarted(false);
      contentPadOn = false; // 内容页临时显示随换屏复位
      applyPad();
    }
  }, 200);
  window.__tfApplyPad = applyPad; // 探针/外部观测点

  // 选人屏「🎮 手柄」开关：2026-12-04 起与悬浮球同一个全局开关（padShow）
  const padtogEl = document.getElementById('padtog');
  if (padtogEl) {
    padtogEl.addEventListener('click', () => { togglePadShow(); });
  }

  function padDispatch(btn, type) {
    const tok = st.keys.p1[btn.dataset.act];
    const code = INI2CODE[tok];
    if (!code) return;
    injectKey(type, code);
  }
  for (const btn of padEl.querySelectorAll('button[data-act]')) {
    btn.addEventListener('pointerdown', (e) => {
      // ★导航模式（主界面/选人/设置）：轻拳=确定（激活焦点），重拳=取消（返回）
      //   焦点由各屏通过 setFocusables() 注册
      if (!engineStartedFlag && navMode()) {
        e.preventDefault();
        btn.classList.add('pressed');
        setTimeout(() => btn.classList.remove('pressed'), 180);
        const act = btn.dataset.act;
        // ★只在【选人屏】走 SelectScreen 的专属语义；其它屏（主界面/设置）
        //   必须走通用焦点导航 —— 否则设置页的重拳会被选人屏的回调吞掉（实测不退出）
        const selOn = selEl && selEl.classList.contains('on');
        if (selOn && window.__tfPadSelPress) {
          if (window.__tfPadSelPress(act) === true) return;
        }
        if (act === 'a' || act === 'x') {
          activateFocused();      // 轻拳 = 确定
        } else if (act === 'b' || act === 'c' || act === 'y' || act === 'z') {
          cancelFocused();        // 重拳 = 取消
        }
        return;
      }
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
  // ★非战斗屏（主界面/选人/设置）：推方向 = 焦点导航（PS4 式），不注入方向键；
  //   战斗中：照旧注入方向键给引擎。
  const joyEl = document.getElementById('joy');
  const stickEl = document.getElementById('stick');
  const joyDirEl = document.getElementById('joydir');
  const JOY_R = 46, JOY_DEAD = 13;
  const JOY_ACTS = ['up', 'down', 'left', 'right'];
  const JOY_LBL = { up: '↑', down: '↓', left: '←', right: '→' };
  const joyDown = {};
  /** 导航模式下已触发过的方向（防止长推连发，按边沿触发） */
  const navFired = {};

  /** 当前是否处于「导航模式」（非战斗 + 有可聚焦元素） */
  function navMode() {
    // 生存结算弹窗视为导航界面（引擎可能已退出，弹窗按钮要能用手柄选）
    const survEl = document.getElementById('survend');
    const survOn = !!(survEl && survEl.classList.contains('on'));
    return (survOn || !engineStartedFlag) && focusEnabled();
  }

  function joyKey(act, down) {
    if (navMode()) {
      // 导航模式：方向「边沿」触发一次导航（不看 joyDown 的记忆状态——
      //   战斗→菜单切换时 joyDown 可能残留 true，会把第一次推送吃掉）
      if (down && !navFired[act]) { navFired[act] = true; navDirection(act); }
      if (!down) navFired[act] = false;
      joyDown[act] = !!down;
      return;
    }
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
    // ★导航模式（主界面/选人/设置）：只要有可聚焦元素就能用摇杆导航
    if (!engineStartedFlag && !navMode()) {
      // 选人屏保留旧逻辑（摇杆推方向注入）
      if (!(selEl && selEl.classList.contains('on'))) return;
    }
    e.preventDefault();
    try { joyEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    joyEl.classList.add('grabbing');
    joyMove(e);
  });
  joyEl.addEventListener('pointermove', (e) => {
    // 不用 hasPointerCapture 做守卫：部分环境（合成事件 / 某些 WebView）
    // 拿不到 capture 状态会导致摇杆完全失灵。pointerdown 已 preventDefault，
    // 移动事件只在摇杆上（joyEl 内）才处理即可。
    if (!joyEl.classList.contains('grabbing')) return;
    joyMove(e);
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

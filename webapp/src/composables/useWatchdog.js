// 运行状态监控 + 完整自愈链（旧 index.html l.7308-7419 原样平移）：
// 失焦遮罩 / 按键回显 / 焦点自检 / fps 看门狗 / engineGone 三触发源统一自愈
import { CODE2INI, tokenLabel } from './settingsLabels.js';
import { useSettingsStore } from '../stores/settings.js';
import { settleCleanup } from './battleLayer.js';

let coverOn = false;
let engineGoneDone = false;
let engineStartedFlag = false;
// [P2-lite 同页重启] 黑屏探测状态提升为模块级，供 resetWatchdogSession 复位
let blackRun = 0;
let blackHandled = false;
let blackLastLum = -1;
let blackLastChange = Date.now();

export function setWatchdogEngineStarted(v) { engineStartedFlag = v; window.__tfWatchdogStarted = !!v; }

/** [P2-lite 同页重启] 复位看门狗的一次性状态（新一局允许再次自愈） */
export function resetWatchdogSession() {
  engineGoneDone = false;
  blackRun = 0;
  blackHandled = false;
  blackLastLum = -1;
  blackLastChange = Date.now();
  engineStartedFlag = false;
  window.__tfWatchdogStarted = false;
}

function setCover(on, why) {
  coverOn = on;
  const el = document.getElementById('cover');
  const d = document.getElementById('cover-d');
  if (d && why) d.textContent = why;
  if (el) el.classList.toggle('on', on);
}

/** 装配全部监控（App 挂载后调一次） */
export function installWatchdog() {
  const settings = useSettingsStore();

  // ---- 失焦/切后台 遮罩（窗口遮挡会整体死锁——机制 3） ----
  document.addEventListener('visibilitychange', () => {
    setCover(document.hidden, document.hidden ? '页面已切到后台，浏览器把帧循环压到了 1 帧每秒' : '');
  });
  window.addEventListener('blur', () => {
    if (!engineStartedFlag) return;
    setCover(true, '窗口不在前台，浏览器正在降频，游戏会像卡死');
  });
  window.addEventListener('focus', () => setCover(false));
  const coverEl = document.getElementById('cover');
  if (coverEl) coverEl.addEventListener('click', () => { setCover(false); window.focus(); });
  // 遮罩自愈：页面在后台时 window.focus 事件不会来（浏览器直接降频、渲染卡住），
  // 用户/自动化一旦产生任何输入就应当立刻关掉遮罩 —— 否则遮罩会永久挡住整页，
  // 所有点击都落在 #cover 上（2026-12-01 浏览器自动化实测：Agent Window 在后台
  // → visibilitychange 开遮罩 → 页面 1fps → click 全超时）。
  const dismissCover = () => { if (coverOn) { setCover(false); window.focus(); } };
  document.addEventListener('pointerdown', dismissCover, true);
  document.addEventListener('keydown', dismissCover, true);

  // ---- 按键回显 + 焦点自检 ----
  const P1_ACTION_DESC = {
    up: '↑ 上', down: '↓ 下', left: '← 左', right: '→ 右',
    a: '轻腿 A', b: '中腿 B', c: '重拳 C',
    x: 'X 键', y: 'Y 键', z: 'Z 键', start: '确认 Start', d: '辅助 D', w: '辅助 W',
  };
  const P1_TOKEN_MAP = {};
  for (const [act, tok] of Object.entries(settings.keys.p1)) {
    if (tok && tok !== 'Not used') P1_TOKEN_MAP[tok] = P1_ACTION_DESC[act] || act;
  }
  const echoEl = document.getElementById('keyecho');
  const focusTip = document.getElementById('focusTip');
  let echoTimer = 0;
  document.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const token = CODE2INI[String(e.code || '')];
    const label = tokenLabel(token) || '?';
    const action = token ? P1_TOKEN_MAP[token] : null;
    if (!echoEl) return;
    echoEl.innerHTML =
      '<b class="' + (action ? 'good' : 'bad') + '">' + label + '</b>' +
      '<span>' + (action ? '✓ P1 · ' + action : '✗ 不是 P1 键，引擎不会响应') + '</span>';
    echoEl.classList.add('on');
    clearTimeout(echoTimer);
    echoTimer = setTimeout(() => echoEl.classList.remove('on'), 2400);
  }, true);

  setInterval(() => {
    if (!engineStartedFlag) { if (focusTip) focusTip.classList.remove('on'); return; }
    if (focusTip) focusTip.classList.toggle('on', document.hasFocus() === false);
  }, 1200);

  const canvas = document.getElementById('ikemen-canvas');
  document.addEventListener('mousedown', () => {
    if (focusTip) focusTip.classList.remove('on');
    try { canvas.focus(); } catch (e) { /* 画布未渲染 */ }
  }, true);

  // ---- WebGL 上下文丢失（手机后台切回常见）→ 自愈 ----
  if (canvas) {
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      engineGone('渲染上下文丢失');
    }, false);
  }
  window.__tfEngineGoneFn = engineGone;   // 手动触发自愈链（探针/调试用）
  window.__tfEngineGone = 0;              // 探针观测点：发生时间戳（beginMatch 的 engineGone 也会写）

  // ---- 黑屏 / 冻结探测器（旧 l.7139 canvasBright + l.7179 黑屏探测器 平移） ----
  // 旧版的 fps 看门狗依赖 window.__ikemenEngineFrames —— 引擎从不写这个变量，
  // 那一整段是死代码（旧版也一样）。真正起作用的是【亮度采样】：引擎 os.Exit
  // 会清屏成纯黑，冻结则画面不再变化。判据 = 持续黑 + 画面不再变化（暗场淡入、
  // 超必杀插黑都会短暂变暗但画面还在变，不会误判）。
  const canvasBright = () => {
    try {
      const cv = document.getElementById('ikemen-canvas');
      if (!cv) return -1;
      // WebGL 帧缓冲默认 preserveDrawingBuffer=false → readPixels 读回 0（实测）。
      // 办法：把 canvas 画到一张离屏 2D canvas 上再 getImageData（drawImage 会
      // 触发一次有效的帧快照）。
      if (!canvasBright._c) {
        canvasBright._c = document.createElement('canvas');
        canvasBright._c.width = 16; canvasBright._c.height = 16;
      }
      const c2 = canvasBright._c;
      const g2 = c2.getContext('2d');
      if (!g2) return -1;
      g2.clearRect(0, 0, 16, 16);
      g2.drawImage(cv, (cv.width - 16) >> 1, (cv.height - 16) >> 1, 16, 16, 0, 0, 16, 16);
      const px = g2.getImageData(0, 0, 16, 16).data;
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
      return sum / (px.length / 4);
    } catch (e) { return -1; }
  };
  // [P2-lite] blackRun/blackHandled/blackLastLum/blackLastChange 为模块级（供 resetWatchdogSession 复位）
  setInterval(() => {    if (!engineStartedFlag) return;
    if (window.__tfMatchSettled || blackHandled || engineGoneDone) return;
    if (!window.__tfFightReady) { blackRun = 0; return; }
    // ★ v3 修正（真机实锤：进战斗一会弹佐助加载中然后回主界面）：
    // 回合宣告/KO 定格（rs≠2）画面本来就近乎静止 + 暗场淡入，
    // 「静止+偏暗」在 rs≠2 是常态，不能当黑屏。只在 rs=2（战斗中）采样。
    // rs 从 TF_TL 的 rs= 读（combatfx 每 6 帧打印，挂到 window 供这里读）。
    if (window.__tfRs !== 2) { blackRun = 0; return; }
    const lum = canvasBright();
    if (lum < 0) { blackRun = 0; return; }         // readPixels 失效（采样不可用）不算黑屏
    // 画面还在变化（亮度变了或非纯黑）→ 引擎在动
    if (Math.abs(lum - blackLastLum) > 0.5 || lum >= 25) blackLastChange = Date.now();
    blackLastLum = lum;
    // ★ 2026-12-05 用户复测实锤（「只修了闪屏，打着打着进加载中还在」）：
    //   「画面黑+静止」不足以判死——超必杀暗场/慢镜头演出期间引擎活着（TF_TL
    //   心跳在走）。加「引擎心跳停跳」判据：TF_TL 心跳停 >2s 才允许计入黑屏，
    //   心跳还在的黑场一律是演出，复位 blackRun。
    const heartAt = window.__tfFrameAt || 0;
    const heartDead = !heartAt || (Date.now() - heartAt) > 2000;
    const still = Date.now() - blackLastChange;
    if (lum < 25 && still > 2000 && heartDead) blackRun++; else blackRun = 0;
    if (blackRun >= 8) {   // ★ 4s（原 2s）： darken 类特效/慢镜头的余量
      blackHandled = true;
      console.warn('[tf] rs=2 中画面持续黑且无变化（lum=' + lum.toFixed(0) + '，心跳停跳=' + heartDead + '），挂「加载中」过渡');
      // 盖上加载中过渡（不让玩家盯死黑屏），reload 交给 engineGone 链
      settleCleanup(true, 'blackDetect');
      window.__tfBlackAt = Date.now(); // 探针观测点
      engineGone('画面已黑屏');
    }
  }, 500);

  // ---- 帧率提示（真帧计数：rAF 采样 canvas 绘制次数） ----
  // 引擎不吐帧数（旧版 __ikemenEngineFrames 无人写），这里用 requestAnimationFrame
  // 的回调次数近似 —— wasm 主线程被占时 rAF 也会跟着停，正好当冻结判据。
  let rafFrames = 0, rafLast = Date.now(), fpsWin = [], warnTimer = 0, lowCount = 0;
  const tick = () => {
    rafFrames++;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  setInterval(() => {
    if (!engineStartedFlag) return;
    const now = Date.now();
    const dt = (now - rafLast) / 1000;
    rafLast = now;
    fpsWin.push((rafFrames - (fpsWin.lastFrames || 0)) / dt);
    fpsWin.lastFrames = rafFrames;
    if (fpsWin.length > 6) fpsWin.shift();
    const avg = fpsWin.reduce((a, b) => a + b, 0) / fpsWin.length;
    if (fpsWin.length >= 6 && avg < 25 && !coverOn && document.visibilityState === 'visible') lowCount++;
    else lowCount = 0;
    if (lowCount >= 3 && !window.__tfMatchSettled) {
      const warnEl = document.getElementById('warn');
      if (warnEl) {
        warnEl.textContent = '帧率偏低（约 ' + avg.toFixed(0) + ' 帧 / 秒），把浏览器窗口保持在前台、或换个轻一点的角色';
        warnEl.classList.add('on');
        clearTimeout(warnTimer);
        warnTimer = setTimeout(() => { warnEl.classList.remove('on'); lowCount = 0; }, 8000);
      }
    }
  }, 1000);
}

/** 引擎死亡统一自愈（旧 l.7374 口径）：等 matchSettled，不抢正常结算。
 *  ★ 2026-12-02 真机实锤：等待窗 2.2s 不够——TF_RESULT 链（wasm print 跨块拆分
 *  偶发 miss → vfs 防抖 400ms → 轮询 500ms）在真机最坏 ~4s+，正常结束被当异常，
 *  静默恢复抢跑成「输掉直接下一局没有选项」。改为轮询等待最长 6s：
 *  对局中出现过 KO（__tfOverN>0）的引擎退出是「正常结束」，必须等满；
 *  启动期就死的（无 KO）维持 2.2s 快速恢复。 */
export function engineGone(reason) {
  if (engineGoneDone || !engineStartedFlag) return;
  engineGoneDone = true;
  window.__tfEngineGone = Date.now(); // 探针观测点：发生时间戳
  // ★黑匣子：自愈触发必须留痕（PLU110 console 进不了 logcat，事后只能靠这个还原）
  import('./useBlackbox.js').then(({ bb }) => bb('engineGone', {
    reason, settled: !!window.__tfMatchSettled, overN: window.__tfOverN || 0,
    rs: window.__tfRs, runCalls: window.__tfRunCalls || 0,
  }));
  const hadKover = (window.__tfOverN || 0) > 0;
  // ★ 2026-12-05 用户复测：6s 在慢机（PLU110）+ OPPO 冻结恢复的干扰下不够宽裕，
  //   正常结算被 selfHeal 抢跑成「进加载中直接开新一局」。KO 后的退出等满 10s。
  const totalWait = hadKover ? 10000 : 2200;
  const t0 = Date.now();
  const waitTimer = setInterval(async () => {
    if (window.__tfMatchSettled) {
      clearInterval(waitTimer);
      engineGoneDone = false;
      return;
    }
    if (Date.now() - t0 < totalWait) return;   // 继续等 TF_RESULT 链
    clearInterval(waitTimer);
    await selfHeal(reason);
  }, 300);
  async function selfHeal() {
    // ★ 用户设计（2026-12-02，md/bugs/加载中_佐助版_然后就回到了主界面.md）：
    // 不再自动 reload 回主界面——能恢复就静默恢复战斗（同编队同关卡），
    // 恢复过仍死/无编队快照 → 错误界面三选项（恢复战斗/重新选人/回主界面）。
    try {
      const { useBattleStore } = await import('../stores/battle.js');
      const battle = useBattleStore();
      const hasRoster = battle.roster && Array.isArray(battle.roster.p1) && battle.roster.p1.length;
      const { useEngErrStore } = await import('../stores/engErr.js');
      const err = useEngErrStore();
      if (hasRoster && err.autoTries < 1) {
        console.warn('[tf] engineGone(' + reason + ') → 静默恢复战斗 #' + (err.autoTries + 1));
        err.recover();           // 导航重开同编队（auto=1 直启）
        return;
      }
      err.open(reason, null);    // 错误界面（不再自动 reload）
    } catch (e) {
      // store 不可用（极端）：退回老链路保底
      const warnEl = document.getElementById('warn');
      if (warnEl) {
        warnEl.textContent = reason + '，正在自动重启对局…';
        warnEl.classList.add('on');
      }
      setTimeout(() => location.reload(), 1200);
    }
  }
}
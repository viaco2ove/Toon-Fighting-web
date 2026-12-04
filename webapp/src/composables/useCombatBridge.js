// 引擎桥接组合式函数：TF_* console.log 协议 + save/tf-cmd.ini 命令桥
// 从旧 index.html 原样平移 —— 这是引擎的唯一出站信号路径，不许改行为。
// 注意：console.log 拦截必须在引擎启动前装好（全局单次安装）。
import { reactive } from 'vue';

export const engineState = reactive({
  fightReady: false,
  settled: false,
  headPos: { 1: null, 2: null },
  headCam: { zoom: 1, gw: 320, gh: 240 },
  cmdSeq: 0,
});

// ---- 探针观测点要求的日志环（容量与旧版一致） ----
export const logs = {
  fight: [],
  heal: [],
  dmg: [],
};

let hookInstalled = false;
const handlers = {};

/** 注册 TF_* 信号处理器（组件/组合式函数在 setup 里调）。
 *  返回解绑函数（FpsOverlay 等需要在卸载时退订的调用方用；不卸载可不接）。 */
export function onTfSignal(kind, fn) {
  (handlers[kind] = handlers[kind] || []).push(fn);
  return () => { handlers[kind] = (handlers[kind] || []).filter((f) => f !== fn); };
}

/** 全局安装 console.log 拦截 —— main.js 里 App 挂载前调用一次 */
export function installEngineConsoleHook() {
  if (hookInstalled) return;
  hookInstalled = true;
  const orig = console.log.bind(console);
  console.log = function (...args) {
    try {
      const line = args.map((a) => (typeof a === 'string' ? a : '')).join('');
      const dispatch = (tag, kind) => {
        const i = line.indexOf(tag);
        if (i !== -1) {
          const payload = line.slice(i + tag.length).trim();
          for (const fn of handlers[kind] || []) {
            try { fn(payload); } catch { /* 单个 handler 失败不影响其它 */ }
          }
        }
      };
      dispatch('TF_RESULT:', 'result');
      dispatch('TF_HEAD:', 'head');
      dispatch('TF_HIT:', 'hit');
      dispatch('TF_HEAL:', 'heal');
      dispatch('TF_OVER:', 'over');
      dispatch('TF_FIGHT:', 'fight');
      dispatch('TF_ROUND:', 'round');
      // [C6 帧率专项] TF_TL 时间线（每 6 帧一条，payload 形如 f=123,rs=2,...）
      // —— FpsOverlay 订阅算「逻辑帧率」（f= 帧号差分）；__tfRs 透出仍在下方单独处理
      dispatch('TF_TL:', 'tl');
      // [P3-3] 真实加载阶段进度推进（消除 wasm 编完卡在 100% 干等的观感）
      if (!engineState.fightReady) {
        const setP = (pct, txt) => {
          const bar = document.getElementById('bar');
          const p = document.getElementById('pct');
          const st = document.getElementById('stage-text');
          if (bar) bar.style.width = pct + '%';
          if (p) p.textContent = pct + '%';
          if (st) st.textContent = txt;
        };
        if (line.includes('Check D: We are GOOD')) setP(42, '渲染器就绪，初始化脚本');
        else if (line.includes('Loading module:')) setP(56, '加载战斗模块');
        else if (line.includes('TF_LOADCHAR:')) setP(74, '加载角色资产');
        else if (line.includes('TF_AIPROFILE:')) setP(92, '准备进入舞台');
        else if (line.includes('TF_FIGHT:')) setP(100, '进入战斗');
      }
      // [v3] TF_TL 的 rs=（回合状态）透出到 window：黑屏探测器只在 rs=2（战斗中）
      // 采样——回合宣告/KO 定格（rs!=2）画面静止+偏暗是常态，不是黑屏
      // （真机实锤：进战斗一会弹佐助加载中然后回主界面 = 定格被误判黑屏）。
      const tli = line.indexOf('TF_TL:');
      if (tli !== -1) {
        const rsM = /rs=(\d+)/.exec(line.slice(tli));
        if (rsM) window.__tfRs = Number(rsM[1]);
        // ★引擎心跳：combatfx 每 6 帧打一条 TF_TL——这条时间戳停跳 = 引擎逻辑
        //   真的死了（os.Exit/冻结/上下文丢失）；画面黑但心跳在 = 只是暗场演出。
        //   黑屏探测器（useWatchdog）靠它把「暗场演出」从死亡判据里排除。
        window.__tfFrameAt = Date.now();
      }
    } catch { /* 信号解析失败不影响游戏 */ }
    return orig(...args);
  };
  installResultPolling();
}

// ---- 结算兜底轮询（旧 index.html l.6852-6876 hookVfsResult 原样平移）----
// Vue 迁移静默漏项实锤（2026-12-02 真机）：对战输掉不弹结算面板 →
// engineGone 静默恢复抢跑成「直接下一局」/「对局异常」。
// 根因：wasm print 内容经 wasm_exec 的 outputBuf 跨块拆分，'TF_RESULT:' 前缀
// 在 console 拦截里偶发 miss；旧版的兜底=每 500ms 轮询 vfs 持久化的
// save/tf-result.ini（localStorage，base64），内容变化 → onMatchResult。
const RESULT_LS_KEY = 'ikemen-vfs11:save/tf-result.ini';
let resultBaseline = null;
let pollingInstalled = false;
const b64decode = (b64) => {
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(buf);
};
function installResultPolling() {
  if (pollingInstalled) return;
  pollingInstalled = true;
  try { resultBaseline = localStorage.getItem(RESULT_LS_KEY); } catch { /* 私密模式 */ }
  setInterval(() => {
    let raw = null;
    try { raw = localStorage.getItem(RESULT_LS_KEY); } catch { return; }
    if (!raw || raw === resultBaseline) return;
    resultBaseline = raw;
    try {
      const text = b64decode(raw);
      const m = text.match(/value\s*=\s*"?(-?\d+)"?/);
      if (m) {
        for (const fn of handlers.result || []) {
          try { fn(m[1]); } catch { /* 单个 handler 失败不影响其它 */ }
        }
      }
    } catch { /* 解析失败不影响游戏 */ }
  }, 500);
}

/** 开打时重置轮询基线（防上一场次的 tf-result.ini 触发误结算）——beginMatch 调 */
export function resetResultPolling() {
  try {
    resultBaseline = localStorage.getItem(RESULT_LS_KEY);
  } catch { resultBaseline = null; }
}

// ---- 命令桥：save/tf-cmd.ini 写入（串行队列 + 180ms 间隔，防连发覆盖） ----
let cmdQueue = Promise.resolve();
let engineStartedFlag = false;
export function setEngineStarted(v) { engineStartedFlag = v; }

export function engineCmdFile(obj) {
  cmdQueue = cmdQueue.then(() => new Promise((res) => {
    try {
      const fsx = globalThis.fs;
      if (!fsx || !fsx.constants || !engineStartedFlag) { res(); return; }
      const lines = ['[Cmd]', 'seq=' + (++engineState.cmdSeq)];
      for (const k of Object.keys(obj)) if (obj[k] !== undefined && obj[k] !== null) lines.push(k + '=' + obj[k]);
      const bytes = new TextEncoder().encode(lines.join('\n') + '\n');
      fsx.open('save/tf-cmd.ini', fsx.constants.O_WRONLY | fsx.constants.O_CREAT | fsx.constants.O_TRUNC, 0o644, (e, fd) => {
        if (e || fd == null) { res(); return; }
        fsx.write(fd, bytes, 0, bytes.length, null, () => {
          fsx.close(fd, () => { setTimeout(res, 180); });
        });
      });
    } catch { res(); }
  }));
}

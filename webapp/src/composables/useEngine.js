// 引擎启动组合式函数：wasm 下载/实例化 + Go timer 死锁修复 + 黑屏自愈
// 从旧 index.html 的 startEngine（l.7004-7190）原样平移 —— killGoTimers
// 双保险、TF_FIGHT 揭幕、亮度兜底、黑屏探测器一条不许丢。
//
// 加载链分级（2026-12-02 性能优化，见 md/curdesign/ai格斗设计/性能优化/性能优化.md）：
//   ① C5 预编译：预热层（useEnginePreheat.js）已把 wasm 编译成 Module（用户在
//      主界面/选人屏停留时后台完成）→ 这里同步 new Instance，5~10s 编译时间被掩盖；
//   ② B1 流式：instantiateStreaming 边下载边编译（TransformStream tap 出进度）；
//   ③ 回退：MIME 不对（Capacitor 内置 server 可能不给 application/wasm）或
//      WebView 太老不支持 streaming → 原全量下载 + instantiate 路径兜底。
import { engineState, setEngineStarted } from './useCombatBridge.js';

export function useEngine() {
  // 见旧版 l.7077-7103 注释（2026-11-29 YOU WIN 卡死根因）：
  // 退出后必须清 Go 的 _scheduledTimeouts，否则 wasm_exec 的 while 死循环卡死主线程
  function wrapGo(go) {
    const killGoTimers = () => { try { go._scheduledTimeouts.clear(); } catch { /* 已删实例 */ } };
    const origGoExit = go.exit;
    go.exit = (code) => {
      if (go.exited) {
        killGoTimers();
        try { if (code !== 0) console.warn('exit code:', code); } catch { /* 退出路径别再抛 */ }
        try { go._resolveExitPromise(); } catch { /* 可能已 resolve */ }
        return;
      }
      origGoExit(code);
    };
    const origResume = go._resume.bind(go);
    go._resume = function () { if (go.exited) { killGoTimers(); return; } return origResume(); };
    return go;
  }

  function makeGo(argv) {
    const go = wrapGo(new Go());
    window.__tfGo = go; // 探针观测点
    const gogc = new URLSearchParams(location.search).get('gogc') || '100';
    const memlimit = new URLSearchParams(location.search).get('memlimit') || '800MiB';
    go.env = { GOGC: gogc, GOMEMLIMIT: memlimit };
    go.argv = argv;
    return go;
  }

  async function startEngine(argv, opts = {}) {
    setEngineStarted(true);
    const { onProgress } = opts;
    const go = makeGo(argv);

    // ① 预热层已经编好的 Module（C5）：异步 instantiate 一个已编译 Module 只做
    // 实例化（跳过编译），毫秒级完成。
    // ★ 不能用同步 new WebAssembly.Instance(module, imports)：Chrome 禁止主线程
    // 同步实例化 >8MB 的模块（RangeError，实测 24MB 撞上）——必须走异步 API。
    // ★★ 2026-12-02 真机/PC 实锤：部分 Chromium 上 instantiate(已编译Module, imports)
    // 会 resolve 出 instance=undefined（用户可见「对局异常：Go.run: WebAssembly.Instance
    // expected」面板）——必须校验 instanceof，非法就落回流式/全量路径（HTTP 缓存
    // + V8 code cache 命中下流式也只需 ~1.4s，不会退化）。
    if (typeof WebAssembly !== 'undefined' && window.__tfWasmModule instanceof WebAssembly.Module) {
      onProgress && onProgress(100, '引擎已就绪（预热）');
      try {
        const r = await WebAssembly.instantiate(window.__tfWasmModule, go.importObject);
        const inst = r && r.instance;
        if (inst instanceof WebAssembly.Instance) {
          window.__tfWasmInstantiatedFrom = 'preheat'; // 探针观测点
          console.log('[engine] preheat 分支 instance 校验通过，直接实例化');
          return { go, instance: inst, run: () => go.run(inst) };
        }
        console.warn('[engine] preheat instantiate 返回非法 instance（',
          Object.prototype.toString.call(inst), '），走流式路径'); // 探针观测点
      } catch (e) {
        console.warn('[engine] 预编译实例化失败，走流式/全量路径', e);
        // 预热产物与当前 Go imports 不兼容等异常 → 继续走常规路径
      }
    }

    onProgress && onProgress(32, '下载引擎镜像');
    const res = await fetch('/ikemen.wasm');
    const total = Number(res.headers.get('Content-Length')) || 24 * 1024 * 1024;
    const mime = res.headers.get('Content-Type') || '';

    // ② B1 流式编译：边下载边编译（TransformStream 在管道里 tap 出进度）
    if (res.body && res.body.pipeThrough && typeof WebAssembly.instantiateStreaming === 'function'
      && /application\/wasm/i.test(mime)) {
      try {
        let got = 0;
        const tap = new TransformStream({
          transform(chunk, controller) {
            got += chunk.byteLength;
            onProgress && onProgress(32 + 68 * (got / total), `下载并编译引擎 ${(got / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(0)} MB`);
            controller.enqueue(chunk);
          },
        });
        const tapRes = new Response(res.body.pipeThrough(tap), { headers: res.headers });
        window.__tfWasmInstantiatedFrom = 'streaming'; // 探针观测点
        onProgress && onProgress(100, '边下载边编译引擎');
        const { instance } = await WebAssembly.instantiateStreaming(tapRes, go.importObject);
        console.log('[engine] streaming 分支返回 instance instanceof=',
          instance instanceof WebAssembly.Instance, Object.prototype.toString.call(instance)); // 探针观测
        return { go, instance, run: () => go.run(instance) };
      } catch (e) {
        console.warn('[engine] 流式编译失败，回退全量路径', e);
      }
    }

    // ③ 回退：全量下载 + instantiate（旧路径原样）
    let got = 0;
    const chunks = [];
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); got += value.length;
        onProgress && onProgress(32 + 68 * (got / total), `下载引擎镜像 ${(got / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(0)} MB`);
      }
    } else {
      const buf = await res.arrayBuffer(); chunks.push(new Uint8Array(buf)); got = buf.byteLength;
    }
    const wasmBytes = new Uint8Array(got);
    let at = 0;
    for (const c of chunks) { wasmBytes.set(c, at); at += c.length; }

    onProgress && onProgress(100, '编译并启动引擎');
    window.__tfWasmInstantiatedFrom = 'full'; // 探针观测点
    const { instance } = await WebAssembly.instantiate(wasmBytes, go.importObject);
    console.log('[engine] full 分支返回 instance instanceof=',
      instance instanceof WebAssembly.Instance, Object.prototype.toString.call(instance)); // 探针观测
    return { go, instance, run: () => go.run(instance) };
  }

  return { startEngine, engineState };
}

/** [v3.8.2] 每局结束的引擎回收（真机实锤：生存连闯 8 局在「下一局加载」峰值
 *  被系统回收渲染进程=用户观感闪退回主界面）。
 *  旧实例的 wasm 线性内存是页面内最大单一占用（数百 MB 级），在导航 reload 之前
 *  同步摘除所有引用 + 触发 go.exit（killGoTimers + resolveExit）+ 提示 GC，
 *  把「旧实例+新页面预热 Module」双份叠加的峰值砍掉一份。
 *  ⚠️ 只在真正要离开本页（navigate/reload）前调用一次；幂等。
 *  放本文件（引擎生命周期本家）避免 survEnd→beginMatch→useWatchdog→engErr 循环依赖。 */
export function teardownEngine() {
  if (window.__tfTeardownDone) return;
  window.__tfTeardownDone = Date.now(); // 探针观测点
  try {
    const go = window.__tfGo;
    if (go) {
      try { go.exit && go.exit(0); } catch { /* 已退出 */ }
      try { go._scheduledTimeouts && go._scheduledTimeouts.clear(); } catch { }
      try { go.exited = true; } catch { }
    }
    window.__tfGo = null;
    // 摘预热 Module（24MB 编译产物）：下页会重编（V8 code cache 命中只需 ~1.4s），
    // 本页死前少背一份
    window.__tfWasmModule = null;
    // 引擎会话态引用全清
    window.__tfFightReady = false;
    window.__tfWatchdogStarted = false;
    window.__tfEngineStarted = false;
  } catch { /* 回收失败不影响导航 */ }
  // 尽力触发 GC（Chrome 需 --js-flags；普通环境是 no-op，无损）
  try { window.gc && window.gc(); } catch { }
  console.log('[tf] teardownEngine 完成（旧实例已摘除）');
}

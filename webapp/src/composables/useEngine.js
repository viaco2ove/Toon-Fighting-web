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
      onProgress && onProgress(30, '引擎已就绪（预热命中）');
      try {
        // ★ P0-1 修复：WebAssembly.instantiate(Module, imports) 按标准直接返回 Instance 本身
        // （传 BufferSource 才返回 {module, instance}）；旧代码取 r.instance 导致 100% 拿到 undefined
        const r = await WebAssembly.instantiate(window.__tfWasmModule, go.importObject);
        const inst = r instanceof WebAssembly.Instance ? r : (r && r.instance);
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

    onProgress && onProgress(12, '下载引擎镜像');
    // ★ 2026-12-04 用户实锤「简单如地狱」根因：serve.cjs 对 wasm 用 immutable 缓存，
    //   URL 写死 → 重编 wasm 后浏览器 7 天内继续用旧字节（旧 wasm 的 AI 作弊 bug）。
    //   serve.cjs 在 HTML 注入 __tfWasmVer（wasm mtime+size），这里带 ?v= 破缓存。
    const res = await fetch('/ikemen.wasm' + (window.__tfWasmVer ? '?v=' + encodeURIComponent(window.__tfWasmVer) : ''));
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
            onProgress && onProgress(12 + 20 * (got / total), `下载并编译引擎 ${(got / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(0)} MB`);
            controller.enqueue(chunk);
          },
        });
        const tapRes = new Response(res.body.pipeThrough(tap), { headers: res.headers });
        window.__tfWasmInstantiatedFrom = 'streaming'; // 探针观测点
        onProgress && onProgress(32, '编译并初始化引擎');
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
        onProgress && onProgress(12 + 20 * (got / total), `下载引擎镜像 ${(got / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(0)} MB`);
      }
    } else {
      const buf = await res.arrayBuffer(); chunks.push(new Uint8Array(buf)); got = buf.byteLength;
    }
    const wasmBytes = new Uint8Array(got);
    let at = 0;
    for (const c of chunks) { wasmBytes.set(c, at); at += c.length; }

    onProgress && onProgress(32, '编译并启动引擎');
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
export function teardownEngine(opts = {}) {
  // ★ 2026-12-05 真机实锤（peridot 用户连打多局）：旧幂等闸 `if
  // (window.__tfTeardownDone) return` 是全局一次性——同页第 2 次以后的重启
  // 直接 return，旧引擎实例根本没被杀 → 双实例并行（双份渲染抢 canvas=界面闪、
  // 双份 TF_HEAD 交替驱动=头像乱飞、帧率减半、日志翻倍；旧实例打完 os.Exit 还会
  // 误触 engineGone 自愈=「打着打着进加载中」）。幂等改到 per-go（同一实例只杀一次）。
  window.__tfTeardownDone = Date.now(); // 探针观测点（保留口径：最后一次回收时刻）
  try {
    const go = window.__tfGo;
    if (go && !go.__tfTornDown) {
      go.__tfTornDown = true;
      // [P2-lite] 标记「本次退出是主动回收」：旧实例 go.run() 的 promise 稍后 resolve 时
      // beginMatch 的 .then(() => engineGone(...)) 必须跳过，否则会误判「引擎已退出」
      // 并把刚起来的新一局当成异常拉去自愈（真机第 7 局 engineGone=1 的根因）。
      try { go.__tfManualExit = true; } catch { }
      try { go.exit && go.exit(0); } catch { /* 已退出 */ }
      try { go._scheduledTimeouts && go._scheduledTimeouts.clear(); } catch { }
      try { go.exited = true; } catch { }
      // [P2-lite 内存治理] 旧实例的 wasm 线性内存（数百 MB 级）必须彻底断引用，
      // 否则 Go runtime 的 GC 收不回 → 同页连局 PSS 一路涨（实测 5 局 +124MB）→ OOM 风险。
      // wasm_exec.js 的 exit 里 delete this._inst/_values/... 只清实例侧引用，
      // 宿主侧 go.mem（ArrayBuffer）仍被本对象持有，这里一并摘掉。
      try { go._inst = null; } catch { }
      try { go._values = null; } catch { }
      try { go._goRefCounts = null; } catch { }
      try { go._ids = null; } catch { }
      try { go._idPool = null; } catch { }
      try { go.mem = null; } catch { }
      try { go._pendingEvent = null; } catch { }
    }
    window.__tfGo = null;
    // [P2-lite 同页重启] keepModule=true 时保留已编译 Module（24MB 编译产物）：
    // 同页重启复用它做实例化（毫秒级），省掉一次完整重编；整页导航才摘除。
    if (!opts.keepModule) {
      window.__tfWasmModule = null;
    }
    // 引擎会话态引用全清
    window.__tfFightReady = false;
    window.__tfWatchdogStarted = false;
    window.__tfEngineStarted = false;
  } catch { /* 回收失败不影响导航 */ }
  // 尽力触发 GC（Chrome 需 --js-flags；普通环境是 no-op，无损）
  try { window.gc && window.gc(); } catch { }
  console.log('[tf] teardownEngine 完成（旧实例已摘除' + (opts.keepModule ? '，保留 wasm Module' : '') + '）');
}

/** [P2-lite 同页重启] 回收旧引擎但保留已编译 wasm Module（供同页重启复用） */
export function teardownEngineKeepModule() {
  teardownEngine({ keepModule: true });
}

// 引擎预热（C5，2026-12-02 性能优化，见 md/curdesign/ai格斗设计/性能优化/性能优化.md）：
//   用户在主界面/选人屏停留的几十秒里，后台把 24MB wasm 编译成 WebAssembly.Module
//   存 window.__tfWasmModule。startEngine 优先用它同步 new Instance——
//   下载+编译（真机 8~15s）全部被用户选人/绑角色的操作时间掩盖。
//
//   设计要点：
//   - 只预热一次（preheating 闸防并发）；
//   - MIME 不是 application/wasm（Capacitor 内置 server 可能不认 .wasm）时
//     走 compile(arrayBuffer)——结果同样是 Module，只是没有流式重叠；
//   - 任何失败静默放弃，startEngine 走常规路径兜底（绝不阻塞界面）；
//   - 预热完写 window.__tfWasmPreheatDone（探针观测点）。
export async function preheatWasm() {
  if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') return false;
  if (window.__tfWasmPreheating) return false;
  if (window.__tfWasmModule instanceof WebAssembly.Module) return true;
  window.__tfWasmPreheating = true;
  try {
    // ★ 2026-12-04 与 useEngine 同口径：带 __tfWasmVer 破 immutable 旧缓存
    const res = await fetch('/ikemen.wasm' + (window.__tfWasmVer ? '?v=' + encodeURIComponent(window.__tfWasmVer) : ''));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const mime = res.headers.get('Content-Type') || '';
    let mod = null;
    if (typeof WebAssembly.compileStreaming === 'function' && /application\/wasm/i.test(mime) && res.body) {
      mod = await WebAssembly.compileStreaming(res);
    } else {
      mod = await WebAssembly.compile(await res.arrayBuffer());
    }
    // 编完时引擎可能已经走了流式/全量路径自己起好了——此时没必要再占一份
    // Module 内存（防双份）。写入仍无害，但标记放弃。
    if (window.__tfEngineStarted) return false;
    if (!(mod instanceof WebAssembly.Module)) throw new Error('compile 产物异常');
    window.__tfWasmModule = mod;
    window.__tfWasmPreheatDone = Date.now(); // 探针观测点
    return true;
  } catch (e) {
    console.warn('[preheat] wasm 预热失败（不影响正常启动）', e);
    return false;
  } finally {
    window.__tfWasmPreheating = false;
  }
}

/** App 挂载后 idle 时机调用（不抢首屏资源；老 WebView 无 requestIdleCallback 就退 1.5s 定时器） */
export function schedulePreheat() {
  const fire = () => { preheatWasm(); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fire, { timeout: 4000 });
  else setTimeout(fire, 1500);
}

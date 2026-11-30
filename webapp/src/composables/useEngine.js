// 引擎启动组合式函数：wasm 下载/实例化 + Go timer 死锁修复 + 黑屏自愈
// 从旧 index.html 的 startEngine（l.7004-7190）原样平移 —— killGoTimers
// 双保险、TF_FIGHT 揭幕、亮度兜底、黑屏探测器一条不许丢。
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

  async function startEngine(argv, opts = {}) {
    setEngineStarted(true);
    const { onProgress } = opts;
    onProgress && onProgress(32, '下载引擎镜像');
    const res = await fetch('/ikemen.wasm');
    const total = Number(res.headers.get('Content-Length')) || 24 * 1024 * 1024;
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
    const go = wrapGo(new Go());
    window.__tfGo = go; // 探针观测点
    const gogc = new URLSearchParams(location.search).get('gogc') || '100';
    const memlimit = new URLSearchParams(location.search).get('memlimit') || '800MiB';
    go.env = { GOGC: gogc, GOMEMLIMIT: memlimit };
    go.argv = argv;
    const { instance } = await WebAssembly.instantiate(wasmBytes, go.importObject);
    return { go, instance, run: () => go.run(instance) };
  }

  return { startEngine, engineState };
}

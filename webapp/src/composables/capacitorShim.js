// Capacitor fetch shim（旧 index.html l.1602-1631 原样平移）：
// 手机 APK 内 webview 没有同源 API 服务端，把 /api/* 与资产集文件（/packs/*）
// 的 fetch 重写到原生 MCP 服务（127.0.0.1:7073）。PC 浏览器（非原生）直接返回。
export function installCapacitorFetchShim() {
  try {
    const cap = window.Capacitor;
    if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;
    function base() {
      try { return localStorage.getItem('tf-mcp-base') || 'http://127.0.0.1:7073'; }
      catch (e) { return 'http://127.0.0.1:7073'; }
    }
    const orig = window.fetch;
    if (!orig) return;
    window.fetch = function (input, init) {
      try {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (/^(?:\.\/|\/)?(api\/|packs\/)/.test(url)) {
          const abs = base() + '/' + url.replace(/^\.\//, '').replace(/^\//, '');
          if (typeof input === 'string') return orig.call(this, abs, init);
          input = new Request(abs, input);
        }
      } catch (e) { /* 重写失败按原样发 */ }
      return orig.call(this, input, init);
    };
  } catch (e) { /* 非原生环境 */ }
}

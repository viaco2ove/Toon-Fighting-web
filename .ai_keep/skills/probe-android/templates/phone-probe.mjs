// 真机（PLU110 / peridot）探针骨架 —— 复制后只改【断言区】
//   熄屏防护 → 重启 APK → socket 自愈发现（新旧并存逐个探测）→ evalJs 断言 + screencap → 状态还原
// 前置：adb devices 确认 serial（部署机在 peridot 5c9e982 与 PLU110 3B65CS012RH00000 间切换）
// 用法: node .cache/<你的探针>.mjs
import { execSync } from 'child_process';

const ROOT = 'D:/Users/viaco/tools/Toonflow-game/Toonflow-game-plugin-ex/Toon-Fighting-web';
const SHOTS = ROOT + '/.cache/shots-<主题>';
const PKG = 'com.viaco.toonfighting';

let ws = null; const pending = new Map(); let seq = 0;
function wire(w) { w.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } }); }
function send(method, params = {}, t = 8000) {
  return new Promise((res, rej) => { const id = ++seq; pending.set(id, (m) => {
    if (m.error) rej(new Error(m.error.message));
    else if (m.result && m.result.exceptionDetails) rej(new Error('page-exception'));
    else res(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + method)); } }, t); });
}
async function evalJs(expr, t) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, t);
  return r.result && r.result.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = [], fail = [];
function check(name, cond, detail = '') { (cond ? ok : fail).push(name); console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? '  [' + detail + ']' : ''}`); }
const shot = (name) => { execSync(`adb exec-out screencap -p > "${SHOTS}/${name}.png"`); };  // exec-out 才二进制安全

/** socket 自愈发现：devtools socket 每次重启都变且新旧并存 → 倒序逐个 forward+fetch 探测 */
async function connectFresh(retries = 3) {
  for (let i = 0; ; i++) {
    try {
      const out = execSync('adb shell cat /proc/net/unix 2>nul', { encoding: 'utf8' });
      const socks = [...new Set([...out.matchAll(/@?(webview_devtools_remote_[0-9a-zA-Z]+)/g)].map((m) => m[1]))];
      if (!socks.length) throw new Error('no socket');
      let page = null;
      for (const sock of socks.reverse()) {
        try {
          try { execSync('adb forward --remove tcp:9332'); } catch { }
          execSync(`adb forward tcp:9332 localabstract:${sock}`);
          const list = await (await fetch('http://127.0.0.1:9332/json', { signal: AbortSignal.timeout(6000) })).json();
          page = list.find((x) => x.type === 'page');
          if (page) break;
        } catch { }
      }
      if (!page) throw new Error('no page');
      if (ws) { try { ws.close(); } catch { } }
      ws = new WebSocket(page.webSocketDebuggerUrl);
      wire(ws);
      await new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('ws timeout')), 8000); ws.on('open', () => { clearTimeout(to); res(); }); ws.on('error', (e) => { clearTimeout(to); rej(e); }); });
      return page.url;
    } catch (e) {
      if (i >= retries) throw e;
      await sleep(3000);
    }
  }
}

// ---- 熄屏防护 + 重启 APK ----
try { execSync('adb shell settings put system screen_off_timeout 600000'); execSync('adb shell svc power stayon usb'); } catch { }
try { execSync('adb shell input keyevent KEYCODE_WAKEUP'); execSync('adb shell input swipe 500 1500 500 600 200'); } catch { }
execSync(`adb shell am force-stop ${PKG}`);
await sleep(1200);
execSync(`adb shell am start -n ${PKG}/.MainActivity`);
await sleep(9000);
await connectFresh();
await sleep(2500);

// ========【断言区：只改这里】========
// · 可见性用 getClientRects().length（offsetParent 在 WebView fixed 容器内恒 null）
// · 命中测试用 elementFromPoint（层级/遮挡的最硬判据）
// · 前置状态用 window.__tf* 观测点模拟
const a1 = await evalJs(`(function(){
  return JSON.stringify({ /* ... */ });
})()`);
console.log('[A1]', a1);
let j1 = {}; try { j1 = JSON.parse(a1); } catch { }
check('A1. 示例断言名', j1.x === true, a1);
shot('a1-evidence');
// ========【断言区结束】========

console.log(`\n== RESULT: ${ok.length} pass / ${fail.length} fail ==`);
try { ws.close(); } catch { }
execSync(`adb shell am force-stop ${PKG}`);
try { execSync('adb shell settings put system screen_off_timeout 30000'); } catch { }
try { execSync('adb shell svc power stayon false'); } catch { }
try { execSync('adb forward --remove tcp:9332'); } catch { }
process.exit(fail.length ? 1 : 0);

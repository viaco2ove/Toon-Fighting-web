// PC headless 探针骨架 —— 复制后只改【断言区】
//   自起 serve.cjs 8105 → 无窗口 Chrome 单实例 → 裸 CDP（Node 22 内建 WebSocket）
//   → evalJs 断言 + 截图 → RESULT → 全量清理（端口/浏览器/serve/profile）
// 用法: node .cache/<你的探针>.mjs
import { spawn, execSync } from 'child_process';
import { rmSync } from 'fs';

const CHROME = 'C:/Program Files (x86)/Microsoft/Edge/Application/edge.exe'; // 或 Chrome：C:/Users/viaco/AppData/Local/Google/Chrome/Application/chrome.exe
const ROOT = 'D:/Users/viaco/tools/Toonflow-game/Toonflow-game-plugin-ex/Toon-Fighting-web';
const PROFILE = ROOT + '/.cache/hk-' + Date.now();
const PORT = 9391; const BASE = 'http://localhost:8105';

function killPort(port) {
  try { const out = execSync(`netstat -ano | findstr :${port} | findstr LISTENING`, { encoding: 'utf8' });
    for (const p of [...new Set(out.trim().split('\n').map((l) => l.trim().split(/\s+/).pop()).filter((x) => /^\d+$/.test(x)))]) { try { execSync(`taskkill /F /T /PID ${p}`, { stdio: 'ignore' }); } catch { } } } catch { }
}
killPort(PORT); killPort(8105);
await new Promise((r) => setTimeout(r, 500));
const serve = spawn('node', ['serve.cjs', '8105'], { cwd: ROOT, stdio: 'ignore', detached: true });
for (let i = 0; i < 20; i++) { try { await fetch(BASE + '/', { signal: AbortSignal.timeout(1200) }); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
const browser = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--remote-allow-origins=*',   // ★Chrome 111+ 拒绝带 Origin 的第三方 WS（Node 内建 WebSocket 必带 Origin；ws 库不发所以老脚本没踩）
  '--window-size=924,413',   // 手机横屏 CSS 尺寸；竖屏场景换 412x732
  '--no-first-run', `${BASE}/dist/index.html`], { stdio: 'ignore', detached: true });

// ---- 裸 CDP 三保险：/json 重试 + ws open 超时 + send 超时 ----
// ★Node 内建 WebSocket 是 undici EventTarget：没有 .on()，必须 addEventListener
//   （.on 会抛 TypeError 被重试 catch 吞掉，症状=反复「connecting」永不成功）
let ws = null; const pending = new Map(); let seq = 0;
function wire(w) { w.addEventListener('message', (ev) => { const m = JSON.parse(String(ev.data)); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } }); }
function send(method, params = {}, t = 8000) {
  return new Promise((res, rej) => { const id = ++seq; pending.set(id, (m) => { m.error ? rej(new Error(m.error.message)) : res(m.result); });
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
async function key(k, vk) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(160);
}

for (let i = 0; i < 30; i++) {
  try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json`, { signal: AbortSignal.timeout(2000) })).json();
    const page = list.find((x) => x.type === 'page');
    if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); wire(ws); await new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('ws')), 6000); ws.addEventListener('open', () => { clearTimeout(to); res(); }); ws.addEventListener('error', (e) => { clearTimeout(to); rej(new Error('ws ' + (e && e.message || ''))); }); }); break; } } catch { }
  await sleep(1000);
}
for (let i = 0; i < 30; i++) { if (await evalJs(`!!document.getElementById('boot')`)) break; await sleep(500); }
await sleep(4500);   // 等 Vue 挂载 + 主界面就绪

// ========【断言区：只改这里】========
// 姿势：前置状态用 window.__tf* 观测点模拟；「肉眼可见」的结论配截图。
await evalJs(`(function(){ /* 预置状态 */ return 1 })()`);
await sleep(500);
const a1 = await evalJs(`(function(){
  return JSON.stringify({ /* 读 DOM/类名/几何/观测点 */ });
})()`);
console.log('[A1]', a1);
let j1 = {}; try { j1 = JSON.parse(a1); } catch { }
check('A1. 示例断言名', j1.x === true, a1);
// 截图留证：
// const shot = await send('Page.captureScreenshot', { format: 'png' });
// (await import('fs')).writeFileSync(ROOT + '/.cache/shots-xxx/xxx.png', Buffer.from(shot.data, 'base64'));
// ========【断言区结束】========

console.log(`\n== RESULT: ${ok.length} pass / ${fail.length} fail ==`);
killPort(PORT); killPort(8105);
try { execSync(`taskkill /F /T /PID ${browser.pid}`, { stdio: 'ignore' }); } catch { }
try { execSync(`taskkill /F /T /PID ${serve.pid}`, { stdio: 'ignore' }); } catch { }
try { rmSync(PROFILE, { recursive: true, force: true }); } catch { }
process.exit(fail.length ? 1 : 0);

// 获取手机（Toon-Fighting APK）相关信息：USB/WiFi 连接、设备参数、手机 IP、
// app 安装/运行状态、MCP 端口与服务状态。**数据线连接的设备优先**。
//
// 跑: node .zcode/skills/h5-app-device-info/templates/device-info.mjs [--json]
// 环境变量: ADB_SERIAL（指定设备）、ADB_PATH（指定 adb）、MCP_PORT（跳过 prefs 探测的起始端口）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const APP = 'com.viaco.toonfighting';
const JSON_ONLY = process.argv.includes('--json');
const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { } };

// ---------- adb ----------
function adbPath() {
  if (process.env.ADB_PATH) return process.env.ADB_PATH;
  try {
    const lp = fs.readFileSync('android_h5/android/local.properties', 'utf8');
    const m = /^\s*sdk\.dir\s*=\s*(.+)\s*$/m.exec(lp);
    if (m) {
      const sdk = m[1].trim().replace(/\\(.)/g, '$1').replace(/\\/g, '/');
      const cand = sdk + '/platform-tools/adb.exe';
      if (fs.existsSync(cand)) return cand;
    }
  } catch { }
  return 'adb';
}
const ADB = adbPath();
function adb(args, opts = {}) {
  return execFileSync(ADB, process.env.ADB_SERIAL ? ['-s', process.env.ADB_SERIAL, ...args] : args,
    { encoding: 'utf8', timeout: opts.timeout || 15000, stdio: ['ignore', 'pipe', 'pipe'] })
    .replace(/\r/g, '');
}

// ---------- ① 设备清单（USB 优先） ----------
function pickDevice() {
  const out = adb(['devices', '-l'], { timeout: 20000 });
  // 注意：`devices -l` 列间是空格对齐（plain 版才是 tab）；state ∈ device/offline/unauthorized/…
  const rows = out.split('\n').filter((l) => /^\S+\s+(device|offline|unauthorized|recovery|sideload)(\s|$)/.test(l));
  const devs = rows.map((l) => {
    const [serial, state, ...rest] = l.split(/\s+/);
    // ip:port 形态 = 网络 adb；其余都按有线/本地（部分机型的 -l 行没有 usb: 标记）
    const transport = /^[\d.]+:\d+$/.test(serial) ? 'wifi' : 'usb';
    return { serial, state, transport };
  });
  let chosen = null, why = '';
  if (process.env.ADB_SERIAL) {
    chosen = devs.find((d) => d.serial === process.env.ADB_SERIAL && d.state === 'device');
    why = chosen ? 'ADB_SERIAL 指定' : 'ADB_SERIAL 指定的设备不在 device 状态';
  } else {
    chosen = devs.find((d) => d.state === 'device' && d.transport === 'usb')
      || devs.find((d) => d.state === 'device');
    why = chosen ? (chosen.transport === 'usb' ? 'USB 数据线连接' : '仅 WiFi/网络 adb，无 USB 设备') : '无 device 状态的设备';
  }
  return { devs, chosen, why };
}

// ---------- ② 设备参数 ----------
function deviceProps(serial) {
  const props = {};
  try {
    const dump = adb(['shell', 'getprop']);
    for (const m of dump.matchAll(/\[([\w.]+)\]:\s*\[(.*?)\]/g)) props[m[1]] = m[2];
  } catch { }
  return {
    model: props['ro.product.model'] || null,
    brand: props['ro.product.brand'] || null,
    android: props['ro.build.version.release'] || null,
    sdk: Number(props['ro.build.version.sdk'] || 0) || null,
    abi: props['ro.product.cpu.abi'] || null,
  };
}

// ---------- ③ 手机 IP（wlan 系；USB 也取——它就是 WiFi 直连的 PHONE_HOST 候选） ----------
function phoneIps() {
  const ips = [];
  try {
    const dump = adb(['shell', 'ip', '-4', 'addr', 'show']);
    let cur = null;
    for (const line of dump.split('\n')) {
      const mIf = /^\d+:\s*([\w.@]+)[:@]/.exec(line.trim());
      if (mIf) cur = mIf[1];
      const mIp = /inet\s+([\d.]+)/.exec(line);
      if (mIp && cur && /wlan|ap|eth/.test(cur) && !/^127\./.test(mIp[1])) ips.push({ if: cur, ip: mIp[1] });
    }
  } catch { }
  if (!ips.length) {
    try {   // 兜底：ip route 里的 src
      const dump = adb(['shell', 'ip', 'route']);
      const m = /\bsrc\s+([\d.]+)/.exec(dump);
      if (m) ips.push({ if: 'route', ip: m[1] });
    } catch { }
  }
  return ips;
}

// ---------- ④ app 状态 ----------
function appInfo() {
  const out = { installed: false, versionName: null, versionCode: null, pid: null, foreground: null, debuggable: null };
  try {
    const pm = adb(['shell', 'pm', 'path', APP]);
    out.installed = /base\.apk/.test(pm);
  } catch { }
  if (!out.installed) return out;
  try {
    const dump = adb(['shell', 'dumpsys', 'package', APP]);
    const v = /versionName=([\w.\-]+)/.exec(dump); out.versionName = v ? v[1] : null;
    const c = /versionCode=(\d+)/.exec(dump); out.versionCode = c ? Number(c[1]) : null;
    out.debuggable = /pkgFlags=\[[^\]]*DEBUGGABLE/.test(dump);
  } catch { }
  try {
    const pid = adb(['shell', 'pidof', APP]).trim();
    out.pid = pid ? Number(pid.split(/\s+/)[0]) : null;
  } catch { }
  try {
    const act = adb(['shell', 'dumpsys', 'activity', 'activities']);
    // Android 16 键名/布局有变，多 key 兜底；best-effort，取不到就 null
    const line = (/mResumedActivity:[^\n]*/.exec(act) || /topResumedActivity=[^\n]*/.exec(act) || [''])[0];
    const m = /([\w.]+\/[\w.$]+)/.exec(line.split('{')[1] || line);
    if (m) out.foreground = m[1].startsWith(APP);
  } catch { }
  return out;
}

// ---------- ⑤ MCP 端口与服务状态 ----------
function prefsMcp() {
  // debug 包可 run-as 直读 SharedPreferences；release 读不到 → 回默认值探测
  try {
    const xml = adb(['shell', 'run-as', APP, 'cat', 'shared_prefs/toon_mcp.xml'], { timeout: 10000 });
    const int = (k) => { const m = new RegExp(`name="${k}">(\\d+)`).exec(xml); return m ? Number(m[1]) : null; };
    const bool = (k) => { const m = new RegExp(`name="${k}">(true|false)`).exec(xml); return m ? m[1] === 'true' : null; };
    const enabled = bool('enabled'), port = int('port');
    const from = (enabled === null && port === null)
      ? 'prefs 存在但键未落盘（用户没改过设置 = 默认值生效）'
      : 'run-as prefs';
    return { enabled, port, from };
  } catch {
    return { enabled: null, port: null, from: '读不到（release 包或未配置）' };
  }
}
function probeMcp(port) {
  const base = `http://127.0.0.1:${port}`;
  try {
    adb(['forward', `tcp:${port}`, `tcp:${port}`], { timeout: 10000 });
  } catch { }
  // /health 快探
  let health = false;
  try {
    const r = execFileSync(process.execPath, ['-e',
      `fetch('${base}/health',{signal:AbortSignal.timeout(4000)}).then(r=>r.text()).then(t=>console.log(t)).catch(()=>process.exit(1))`],
      { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'pipe'] });
    health = Boolean(r && r.trim());
  } catch { }
  // JSON-RPC ping + get_config
  let config = null;
  const rpc = (method, params) => execFileSync(process.execPath, ['-e', `
    const body = JSON.stringify({jsonrpc:"2.0", id:1, method:${JSON.stringify(method)}, params:${JSON.stringify(params || {})}});
    fetch('${base}/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body,signal:AbortSignal.timeout(15000)})
      .then(r=>r.json()).then(j=>console.log(JSON.stringify(j))).catch(()=>process.exit(1));`],
    { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const r = JSON.parse(rpc('ping'));
    if (r && r.result !== undefined) {
      try {
        const rc = JSON.parse(rpc('tools/call', { name: 'get_config', arguments: {} }));
        const c = (rc.result && rc.result.content || []).map((x) => x.text || '').join('');
        config = JSON.parse(c);
      } catch { }
    }
  } catch { }
  return { health, config };
}

// ---------- 汇总 ----------
const sel = pickDevice();
const info = {
  adb: { path: ADB, serial: process.env.ADB_SERIAL || (sel.chosen && sel.chosen.serial) || null },
  devices: sel.devs, chosen: sel.chosen && sel.chosen.serial, chooseReason: sel.why,
  device: sel.chosen && sel.chosen.state === 'device' ? deviceProps(sel.chosen.serial) : null,
  phoneIps: sel.chosen && sel.chosen.state === 'device' ? phoneIps() : [],
  app: sel.chosen && sel.chosen.state === 'device' ? appInfo() : { installed: false, note: '无可用设备' },
  mcp: null,
};
if (info.app.installed && info.app.pid) {
  const prefs = prefsMcp();
  const candidates = [...new Set([process.env.MCP_PORT, prefs.port, 7073].filter(Boolean))];
  for (const p of candidates) {
    const r = probeMcp(Number(p));
    if (r.health || r.config) {
      info.mcp = { port: Number(p), reachable: true, health: r.health, prefs, config: r.config };
      break;
    }
    info.mcp = { port: Number(p), reachable: false, prefs, config: null };
  }
  if (!info.mcp.reachable) {
    sleepSync(1500);
    const retry = probeMcp(info.mcp.port);
    if (retry.health || retry.config) info.mcp = { ...retry, port: info.mcp.port, reachable: true, prefs: info.mcp.prefs };
  }
}

// ---------- 输出 ----------
if (JSON_ONLY) {
  console.log(JSON.stringify(info, null, 1));
} else {
  console.log('== 设备 ==');
  for (const d of info.devices) console.log(`  ${d.serial}  ${d.state}${d.transport === 'wifi' ? '  (wifi)' : ''}${d.serial === info.chosen ? '  ← 已选' : ''}`);
  if (!info.chosen) console.log('  ' + info.chooseReason);
  if (info.device) console.log(`  型号: ${info.device.brand || ''} ${info.device.model || ''}  Android ${info.device.android || '?'} (SDK ${info.device.sdk || '?'})  ${info.device.abi || ''}`);
  console.log('== 手机 IP（WiFi 直连候选 PHONE_HOST）==');
  for (const it of info.phoneIps) console.log(`  ${it.if}: ${it.ip}`);
  if (!info.phoneIps.length) console.log('  （没取到 wlan IP——屏幕未亮/未连 WiFi/设备不可用）');
  console.log('== App ' + APP + ' ==');
  if (info.app.installed) {
    console.log(`  已安装 v${info.app.versionName || '?'}(code ${info.app.versionCode || '?'}) debuggable=${info.app.debuggable}`);
    console.log(`  进程: ${info.app.pid ? '运行中 pid=' + info.app.pid : '未运行'}` + (info.app.foreground === null ? '' : info.app.foreground ? '（前台）' : '（后台）'));
  } else console.log('  未安装');
  console.log('== MCP ==');
  if (info.mcp) {
    console.log(`  端口候选: ${info.mcp.port}  可达: ${info.mcp.reachable ? '✓' : '✗'}  /health: ${info.mcp.health ? '✓' : '✗'}`);
    console.log(`  prefs(toon_mcp): ${JSON.stringify(info.mcp.prefs)}`);
    if (info.mcp.config) {
      const c = info.mcp.config;
      console.log(`  get_config: enabled=${c.enabled} port=${c.port} backendUrl=${c.backendUrl || ''} user=${c.user || ''} loggedIn=${c.loggedIn}`);
      console.log(`  当前绑定: packId=${c.boundPackId || ''} sessionId=${c.boundSessionId || ''}`);
    }
  } else console.log('  app 未运行/未安装，MCP 未探测');
  if (info.phoneIps.length && info.mcp && info.mcp.reachable) {
    console.log('\nWiFi 直连（同网段时）：PHONE_HOST=' + (info.phoneIps[0] && info.phoneIps[0].ip) + ' MCP_PORT=' + info.mcp.port);
  }
}

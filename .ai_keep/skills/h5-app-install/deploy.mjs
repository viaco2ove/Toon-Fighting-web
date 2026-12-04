// 一键把站点打包成 APK 并更新部署到手机（Capacitor 7 工程）。
//
// 流水线（顺序不能变，漏任何一步手机就会跑到旧版）：
//   ⓪ npm run build (webapp/)        Vue 前端 → 仓库根 dist/   ★漏了=装旧界面（见下方 ⓪ 说明）
//   ① node sync.mjs                 仓库根 → android_h5/www/
//   ② npx cap sync android          www/ → android/app/src/main/assets/public/  ★漏了=旧UI
//   ③ gradlew.bat assembleDebug     需 JDK 21（PATH 的 java 1.8 编不过 AGP 8.7.2）
//   ④ adb install -r -t <apk>
//   ⑤ am force-stop + am start      重启到新版
//   ⑥ adb forward + GET /health     验收（MCP 健康检查）
//   ⑦ 版本核对                    打包层 dist/ 文件名 vs APK 内 + lastUpdateTime
//
// 用法:
//   node .zcode/skills/h5-app-install/deploy.mjs [--build] [--skip-build] [--skip-launch] [--skip-test] [--device <serial>]
//
// 详见同目录 SKILL.md（含踩坑记录）。
'use strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// ---------- 参数 ----------
const args = process.argv.slice(2);
// --device 没传时 indexOf 返回 -1，直接 +1 会用到 args[0]（如 --skip-build）
// 当设备号，导致 adb 报 "device '--skip-build' not found"。这里显式判一下。
const deviceIdx = args.indexOf('--device');
const opt = {
  build: !args.includes('--skip-build'),
  launch: !args.includes('--skip-launch'),
  test: !args.includes('--skip-test'),
  forceBuild: args.includes('--build'),   // 显式强制重建 Vue 前端
  device: (deviceIdx >= 0 && args[deviceIdx + 1]) ? args[deviceIdx + 1] : '',
};
if (args.includes('--help') || args.includes('-h')) {
  console.log('用法: node deploy.mjs [--build] [--skip-build] [--skip-launch] [--skip-test] [--device <serial>]');
  console.log('  --build       强制重新构建 Vue 前端（默认：源码比 dist/ 新时才自动构建）');
  console.log('  --skip-build  跳过 Vue 构建 + sync + gradle，只安装现有 APK');
  process.exit(0);
}

// ---------- 路径与环境 ----------
const HERE = path.dirname(fileURLToPath(import.meta.url));
// HERE = <根>/.zcode/skills/h5-app-install → 上跳 3 级到项目根
const ROOT = path.resolve(HERE, '..', '..', '..');
const H5 = path.join(ROOT, 'android_h5');
const ANDROID = path.join(H5, 'android');
const APK = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const WEBAPP = path.join(ROOT, 'webapp');
const DIST = path.join(ROOT, 'dist');
const PKG = 'com.viaco.toonfighting';
const FWD_HOST = 17073;   // 经 adb forward 的本地口（别用 7073，避免与本机服务冲突）
const MCP_PORT = 7073;

// JDK 21：PATH 里的 java 1.8 编不过 AGP 8.7.2
const JAVA_HOME = process.env.JAVA_H5_JDK
  || 'D:\\Users\\viaco\\.jdks\\jdk-21.0.10+7';
const javaBin = path.join(JAVA_HOME, 'bin', 'java.exe');
if (!fs.existsSync(javaBin)) {
  fail('找不到 JDK 21：' + JAVA_HOME + '\n  装 JDK 21 后可用环境变量 JAVA_H5_JDK 指定。');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(msg) {
  console.error('\n✗ 部署中止：' + msg);
  process.exit(1);
}

function run(cmd, cmdArgs, cwd, label, { shell = process.platform === 'win32' } = {}) {
  const t0 = Date.now();
  console.log('· ' + (label || cmd) + ' …');
  const r = spawnSync(cmd, cmdArgs, {
    cwd,
    env: { ...process.env, JAVA_HOME },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell,
    windowsHide: true,
  });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  if (r.status !== 0 || r.error) {
    if (r.error) console.error('spawn error: ' + (r.error.stack || r.error));
    console.error(out.split('\n').slice(-25).join('\n'));
    fail((label || cmd) + ' 退出码 ' + r.status);
  }
  console.log('  ✓ ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  return out;
}

function adb(cmdArgs, { allowFail = false } = {}) {
  const a = opt.device ? ['-s', opt.device, ...cmdArgs] : cmdArgs;
  const r = spawnSync('adb', a, { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0 && !allowFail) {
    fail('adb ' + cmdArgs.join(' ') + ' 失败：' + ((r.stderr || r.stdout || '').trim().slice(0, 300)));
  }
  return ((r.stdout || '') + '') .trim();
}

async function waitDevice() {
  // 最多等 90s —— USB 偶发掉线（deploy.mjs 不处理 MSYS 路径转换，spawn 直调无此问题）
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const out = adb(['devices'], { allowFail: true });
    const lines = out.split('\n').slice(1).filter((l) => /\tdevice$/.test(l.trim()));
    if (lines.length === 1) return lines[0].split('\t')[0];
    if (lines.length > 1 && !opt.device) {
      fail('连了多台设备，用 --device <serial> 指定：\n' + lines.join('\n'));
    }
    if (lines.length === 1) return lines[0].split('\t')[0];
    process.stdout.write('  等待设备…\n');
    await sleep(4000);
  }
  fail('90s 内没有可用设备（adb devices 为空）。检查 USB / 授权弹窗。');
}

// ---------- ⓪ Vue 前端构建 ----------
// 为什么要单独一步：sync.mjs 只把**已存在的** dist/ 拷进 www/，它不编译。
// Vue 迁移后界面全在 webapp/ → dist/，改了 webapp/src 却没重新 build，
// 手机上跑的就是旧 bundle（2026-12-03 实测：源码 mtime 比 dist/ 新 34 分钟，
// 而 deploy 全绿，看着像成功了 —— 装出来仍是旧 UI）。
//
// 两种触发：
//   · 显式 --build → 无条件重新构建
//   · 默认（自动）  → 源码比 dist/ 新才构建（增量，省时间且不会漏）
function newestMtime(dir, skip) {
  // 目录内最新的源文件 mtime（毫秒）；目录不存在返回 0
  let newest = 0;
  const walk = (d) => {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (skip && skip.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(vue|js|css|json|html)$/.test(e.name)) continue;
      let st;
      try { st = fs.statSync(p); } catch { continue; }
      if (st.mtimeMs > newest) newest = st.mtimeMs;
    }
  };
  walk(dir);
  return newest;
}

function distMtime() {
  // dist/ 产物里最新的 mtime
  let newest = 0;
  const walk = (d) => {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      try { newest = Math.max(newest, fs.statSync(p).mtimeMs); } catch { /* 忽略 */ }
    }
  };
  walk(DIST);
  return newest;
}

function buildWebapp(label) {
  const t0 = Date.now();
  console.log('· ' + label + ' …');
  // 在 webapp/ 里跑 npm run build（vite build，outDir=../dist）
  // 用 node 直跑 vite 的 js 入口，不经 shell —— npx.cmd 在部分机器上会吞参数
  const viteBin = path.join(WEBAPP, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(viteBin)) {
    fail('找不到 webapp 的 vite：' + viteBin + '\n  先在 webapp/ 跑 npm install。');
  }
  const r = spawnSync(process.execPath, [viteBin, 'build'], {
    cwd: WEBAPP,
    env: { ...process.env, JAVA_HOME },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: false,
    windowsHide: true,
  });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  if (r.status !== 0 || r.error) {
    if (r.error) console.error('spawn error: ' + (r.error.stack || r.error));
    console.error(out.split('\n').slice(-25).join('\n'));
    fail('Vue 构建失败（退出码 ' + r.status + '）');
  }
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    fail('构建结束但 dist/index.html 不存在：' + DIST);
  }
  console.log('  ✓ ' + ((Date.now() - t0) / 1000).toFixed(1) + 's → dist/');
}

// ---------- 主流程 ----------
(async () => {
  const t0 = Date.now();
  const serial = await waitDevice();
  console.log('== 部署 Toon-Fighting 到 ' + serial + ' ==\n');

  if (opt.build) {
    // ⓪ Vue 前端构建：源码比 dist/ 新就重建（这是「装上去还是旧界面」的根因防线）
    const srcNewest = newestMtime(path.join(WEBAPP, 'src'));
    const cfgNewest = newestMtime(WEBAPP, new Set(['node_modules']));
    const srcMax = Math.max(srcNewest, cfgNewest);
    const distT = distMtime();
    const stale = !fs.existsSync(path.join(DIST, 'index.html')) || srcMax > distT;
    if (opt.forceBuild) {
      buildWebapp('⓪ Vue 构建（webapp/ → dist/）[强制]');
    } else if (stale) {
      console.log('· ⓪ Vue 构建：源码比 dist/ 新（源码 ' + new Date(srcMax).toISOString().slice(11, 19)
        + ' > 产物 ' + (distT ? new Date(distT).toISOString().slice(11, 19) : '无') + '）');
      buildWebapp('⓪ Vue 构建（webapp/ → dist/）');
    } else {
      console.log('· ⓪ Vue 构建：dist/ 已是最新，跳过（要强制重建加 --build）');
    }

    // ① sync.mjs：仓库根 → www/（node 直跑，不经 shell —— .mjs 与 cmd 的
    //    文件关联在部分机器上会把参数吞掉导致 status null）
    run(process.execPath, ['sync.mjs'], H5, '① sync.mjs（仓库根 → www/）', { shell: false });
    // ② cap sync：www/ → assets/public/（★ 漏了 = 手机旧 UI，历史踩过）
    run('npx.cmd', ['cap', 'sync', 'android'], H5, '② cap sync（www → assets/public）★');
    // ③ gradle assembleDebug
    run('gradlew.bat', ['assembleDebug'], ANDROID, '③ gradlew assembleDebug（JDK 21）');
    if (!fs.existsSync(APK)) fail('APK 没生成：' + APK);
  } else {
    if (!fs.existsSync(APK)) fail('--skip-build 但 APK 不存在：' + APK);
    console.log('· 跳过构建，用现有 APK：' + APK);
  }

  // ④ 安装（Failure [-99] 偶发，-t 重试一次）
  console.log('· ④ adb install …');
  let out = adb(['install', '-r', '-t', APK], { allowFail: true });
  if (!/Success/.test(out)) {
    console.log('  首次安装失败（' + out.slice(0, 80) + '），重试一次…');
    await sleep(2000);
    out = adb(['install', '-r', '-t', APK]);
  }
  console.log('  ✓ ' + out.slice(0, 40));

  // ⑤ 重启到新版
  if (opt.launch) {
    adb(['shell', 'am', 'force-stop', PKG], { allowFail: true });
    await sleep(1200);
    adb(['shell', 'am', 'start', '-n', PKG + '/.MainActivity'], { allowFail: true });
    console.log('· ⑤ 已启动 app（引擎加载 wasm 需几秒）');
    await sleep(8000);
  }

  // ⑥ MCP 健康检查（纯原生，不依赖 webview ready）
  if (opt.test) {
    adb(['forward', 'tcp:' + FWD_HOST, 'tcp:' + MCP_PORT], { allowFail: true });
    let health = null;
    for (let i = 0; i < 10; i++) {
      try {
        const r = await fetch('http://127.0.0.1:' + FWD_HOST + '/health', { signal: AbortSignal.timeout(5000) });
        health = await r.json();
        if (health && health.ok) break;
      } catch { /* app 还没起来，重试 */ }
      await sleep(1500);
    }
    if (health && health.ok) {
      console.log('· ⑥ MCP 健康检查 ✓  端口 ' + health.port + ' · 工具 ' + health.tools + ' 个 · 已装资产集 ' + health.packs);
    } else {
      console.log('· ⑥ MCP 健康检查 ✗（/health 不可达）—— app 可能没起或端口被改，先看设置 → MCP 服务');
      process.exitCode = 2;
    }
  }

  // ⑦ 版本核对（打包层 + 安装层）：确认手机上的确实是刚构建的这份
  //   2026-12-03 教训：deploy 全绿但装的是旧 bundle，必须自动核对而不是靠人肉 grep
  if (opt.build) {
    const localDist = fs.readdirSync(path.join(DIST, 'assets'))
      .filter((f) => /^index-.*\.js$/.test(f));
    const assetDir = path.join(ANDROID, 'app', 'src', 'main', 'assets', 'public', 'dist', 'assets');
    const packed = fs.existsSync(assetDir) ? fs.readdirSync(assetDir) : [];
    const same = localDist.length > 0 && localDist.every((f) => packed.includes(f));
    console.log('· ⑦ 版本核对 ' + (same ? '✓' : '✗')
      + ' 打包层 dist/index-' + (localDist[0] || '?').replace(/^index-/, '').replace(/\.js$/, '')
      + (same ? ' = 已进 APK' : ' ≠ APK 内 ' + (packed.filter((f) => /^index-.*\.js$/.test(f)).join(',') || '无')));
    if (!same) {
      console.error('  ✗ 打包层不一致 —— cap sync 可能没生效，或 dist/ 在 sync 之后被改过。');
      process.exitCode = 3;
    }
    const upd = adb(['shell', 'dumpsys', 'package', PKG], { allowFail: true });
    const m = /lastUpdateTime=([^\s]+)/.exec(upd);
    console.log('    安装层 lastUpdateTime=' + (m ? m[1] : '未读到'));
  }

  console.log('\n== 部署完成，总耗时 ' + ((Date.now() - t0) / 1000).toFixed(1) + 's ==');
  console.log('MCP 地址（同一 WiFi 下的 agent 可连）：http://<手机IP>:' + MCP_PORT + '/mcp');
  console.log('调试通道：adb forward tcp:' + FWD_HOST + ' tcp:' + MCP_PORT + ' → http://127.0.0.1:' + FWD_HOST + '/mcp');
})().catch((e) => fail(e && e.stack || String(e)));

// 把站点文件同步进 Capacitor 的 webDir（www/），再由 npx cap sync 打进 APK。
// APK 是本地私有安装，不是公开分发，所以 ikemen-fs 全量（含 chars/stages）都打包进去。
// 用法：node sync.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));       // android_h5/
const root = path.resolve(here, '..');                            // 项目根
const www = path.join(here, 'www');

// 站点必需文件（仓库根）。ff-decode.js 是浏览器端 SFF/AIR 解码器（选人屏
// 实体头像/立绘/站立动画的离线兜底），漏掉它手机上就只剩文字占位头像。
// assets/ui/johnny-walk.png 是战斗载入条「强尼走路」的 6 帧序列图（漏了=加载条里强尼消失）。
// assets/ui/sasuke-run.png 是二阶段过渡的「Q版佐助疾跑」6 帧序列图；
// assets/ui/load-bg-neon.jpg（img_8 霓虹雨夜）= 进战斗加载背景；
// assets/ui/load-bg.jpg（img_12 海岛海战）= 结算→回选人/下一局的二阶段过渡背景。
const rootFiles = ['index.html', 'vfs.js', 'ff-decode.js', 'wasm_exec.js', 'ikemen.wasm',
  'assets/ui/johnny-walk.png', 'assets/ui/sasuke-run.png', 'assets/ui/load-bg.jpg',
  'assets/ui/load-bg-neon.jpg'];

// Vue dist/：webapp/ 构建产物（index.html + assets/*）。存在则整目录进 APK，
// Capacitor 的 webDir server 会按 /dist/index.html 服务（serve.cjs 同口径 dist 优先）。
const distDir = path.join(root, 'dist');
const hasDist = fs.existsSync(path.join(distDir, 'index.html'));
// ikemen-fs 内排除的目录/文件（不需要进 APK 的开发产物）
const vfsExclude = new Set(['.bak']);

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });

let n = 0, bytes = 0;
function copy(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      if (vfsExclude.has(name)) continue;
      if (name.endsWith('.bak') || name.includes('.bak.')) continue;
      copy(path.join(src, name), path.join(dest, name));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });   // 根清单里的带子目录文件（assets/ui/…）
    fs.copyFileSync(src, dest);
    n++; bytes += st.size;
  }
}

for (const f of rootFiles) {
  const src = path.join(root, f);
  // Vue 迁移后根 index.html 不再存在（入口在 dist/），此处跳过缺失的 index.html；
  // 其余必需文件（vfs/wasm/ff-decode 等）仍然硬失败。
  if (!fs.existsSync(src)) {
    if (f === 'index.html' && fs.existsSync(path.join(root, 'dist', 'index.html'))) {
      console.log('[sync] 跳过根 index.html（Vue dist 入口模式）');
      continue;
    }
    console.error('缺少 ' + f + ' —— 在项目根找不到，先补齐再同步'); process.exit(1);
  }
  copy(src, path.join(www, f));
}
copy(path.join(root, 'ikemen-fs'), path.join(www, 'ikemen-fs'));

// Vue dist/ 构建产物：存在则拷进 www/dist/（APK 内 dist 优先路由同 serve.cjs 口径）
if (hasDist) {
  copy(distDir, path.join(www, 'dist'));
  // APK 入口跳转 stub：Vue 版功能追平后默认走 dist/index.html（回退=删掉这段 stub 重跑 sync）。
  // 客户端 location.replace 而不是 server.url —— Capacitor 的 server.url 指向
  // https://localhost/dist/... 真机实测 ERR_CONNECTION_REFUSED（2026-11-30）。
  fs.writeFileSync(path.join(www, 'index.html'),
    '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">' +
    '<title>TOON·FIGHTING</title>' +
    '<script>location.replace("./dist/index.html" + location.hash);</script>' +
    '</head><body></body></html>');
  console.log('[dist] Vue 构建产物已同步 → www/dist/，APK 入口已指向 dist/index.html');
}

console.log(`sync 完成: ${n} 个文件, ${(bytes / 1048576).toFixed(1)} MB → www/`);

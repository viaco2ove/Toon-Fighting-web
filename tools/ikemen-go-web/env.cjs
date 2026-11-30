// 读取 tools/ikemen-go-web/.env —— 引擎路径集中配置，两个脚本共用
//
// .env 格式（KEY=VALUE，# 注释，支持引号）：
//   ENGINE=D:/.../Toon-WebMUGEN-2.0/ikemen-go-web   引擎源码仓根
//   source_dir=D:/.../ikemen-go-web/                 引擎源码目录（可指向 ENGINE/src）
//   replaced_with=D:/.../tools/ikemen-go-web/patches/ overlay 补丁目录
//
// 优先级：环境变量 > .env 文件 > 内置默认值。
// 路径统一转成绝对路径并去掉尾部分隔符，避免 Windows/Posix 混写。
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const ENV_FILE = process.env.ENGINE_ENV_FILE || path.join(HERE, '.env');

function parseEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

const fileEnv = parseEnv(ENV_FILE);

// 归一化：转绝对路径、去尾分隔符
function abs(p, fallbackBase) {
  if (!p) return '';
  let s = p.replace(/\\/g, '/');
  if (!path.isAbsolute(s)) s = path.resolve(fallbackBase || HERE, s).replace(/\\/g, '/');
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

// ---- 对外暴露的配置 ----
const config = {
  envFile: ENV_FILE,
  envFileExists: fs.existsSync(ENV_FILE),
  /** 引擎源码仓根（bin/ 在它下面） */
  ENGINE: abs(process.env.ENGINE || fileEnv.ENGINE || fileEnv.source_dir, HERE),
  /** 引擎源码目录（src/ 的父目录） */
  SOURCE_DIR: abs(process.env.source_dir || fileEnv.source_dir || fileEnv.ENGINE, HERE),
  /** overlay 补丁目录 */
  PATCHES_DIR: abs(process.env.replaced_with || fileEnv.replaced_with || path.join(HERE, 'patches'), HERE),
  /** Go 安装根 */
  GO_DIR: abs(process.env.GO_DIR || 'D:/Go', HERE),
  /** overlay.json 输出位置 */
  OVERLAY_JSON: abs(process.env.OVERLAY_JSON || path.join(HERE, 'overlay.json'), HERE),
};

module.exports = config;

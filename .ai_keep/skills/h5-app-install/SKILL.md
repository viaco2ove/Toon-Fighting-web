---
name: h5-app-install
description: 把 Toon-Fighting-web 站点打包成 Android APK 并更新部署到手机（Capacitor 7 工程）。当用户要求「装到手机 / 更新手机上的 app / 部署 APK / 打 APK 包 / h5 安装到手机」时使用。核心是五步流水线：Vue 构建 → sync.mjs → npx cap sync android → gradlew assembleDebug → adb install，任何一步漏掉（尤其 cap sync 和 Vue 构建）都会让手机跑到旧版界面。
---

# h5-app-install（APK 更新部署到手机）

## Purpose

把仓库根的 web 站点（index.html / vfs.js / wasm + ikemen-fs 兜底层）打包进
Capacitor 7 Android 工程并安装到手机。装完 app 自带：

- **兜底层**（ikemen-fs/file/chars 的通用角色，只读）
- **原生 MCP 服务**（默认 `0.0.0.0:7073`，同一 WiFi 下的 agent 可连）
- **资产集仓库**（`files/packs/`，资产集是**独立安装到手机的数据**，不在 APK 里）

## 快速用法（推荐：一键脚本）

```powershell
node .zcode/skills/h5-app-install/deploy.mjs
```

脚本按顺序做完全部五步 + 启动 + MCP 健康检查 + 版本核对，任何一步失败即中止并报出原因。
选项：

| 选项 | 作用 |
|---|---|
| `--build` | 强制重新构建 Vue 前端（默认：源码比 dist/ 新时才自动构建） |
| `--skip-build` | 跳过 Vue 构建 + sync + gradle，只安装现有 APK |
| `--skip-launch` | 装完不启动 app |
| `--skip-test` | 装完不做 MCP 健康检查 |
| `--device <serial>` | 多设备时指定（默认取唯一那台） |

## 流水线（deploy.mjs 做了什么，手动跑也要按这个顺序）

```
⓪ npm run build (webapp/)        webapp/src → 仓库根 dist/         ★必做（漏=装旧界面）
① node sync.mjs                  仓库根 → android_h5/www/（排除 *.bak）
② npx cap sync android           www/ → android/app/src/main/assets/public/   ★必做
③ gradlew.bat assembleDebug      需 JDK 21（PATH 里的 java 1.8 编不过 AGP 8.7.2）
④ adb install -r -t app-debug.apk
⑤ am force-stop + am start       重启到新版
⑥ adb forward + GET /health      MCP 健康检查（纯原生，不依赖 webview ready）
⑦ 版本核对                       打包层 dist/ 文件名 vs APK 内 + lastUpdateTime
```

**★ 第 ⓪ 步是 2026-12-03 补的坑**：`sync.mjs` 只把**已存在的** `dist/` 拷进
`www/`，它**不编译**。Vue 迁移后界面全在 `webapp/` → `dist/`，改了 `webapp/src`
却没重新 build，手机上跑的就是旧 bundle —— 而 deploy 全绿、看着像成功了。
实测那次源码 mtime 比 `dist/` 新 34 分钟，装出来仍是旧 UI。
脚本现在会自动比对 `webapp/src` 与 `dist/` 的 mtime：源码更新就重建，
已最新就跳过（省时间）。

**★ 第 ② 步是历史上真实踩过的坑**：只跑 `sync.mjs` 时 `www/` 是新的，但
gradle 打包的是 `assets/public/` —— 那是 `cap sync` 的产物。漏掉它，
**APK 里的界面就是很久以前的版本**，而且手机上怎么看都是旧 UI、本地文件却明明改过。
产品代码里依赖 webview 侧的每个新函数（如 `window.__tfMcpCall`）都会报「不存在」。

## Verification（装完必查）

```powershell
adb devices                                  # 设备在列
adb shell pidof com.viaco.toonfighting       # app 进程活着
adb forward tcp:17073 tcp:7073
curl http://127.0.0.1:17073/health           # {"ok":true,"port":7073,...}
```

health 返回 `tools:13`（MCP 工具数）与 `packs:N`（已装资产集数）。
部署 MCP 相关改动后，再走一次真实 MCP 调用（经 forward 的 POST /mcp）确认
webview 桥接的工具（`get_current_asset_pack` 等）返回结构化结果而不是 `{}`。

### 版本核对三层法（**装完必做**，别只看健康检查）

「装成功了」≠「装的是最新版」。deploy 走完必须确认手机跑的就是刚构建的 bundle：

```powershell
# ① 打包层：APK 内的 dist 文件名 == 本地 dist/ 的文件名
unzip -l android_h5/android/app/build/outputs/apk/debug/app-debug.apk | grep "assets/public/dist"
ls dist/assets/

# ② 安装层：手机上装的是不是这个 APK（哈希全等 = 同一个文件）
adb pull "$(adb shell pm path com.viaco.toonfighting | sed 's/package://')" .cache/device.apk
md5sum .cache/device.apk android_h5/android/app/build/outputs/apk/debug/app-debug.apk

# ③ 运行层：真机 WebView 实际加载了哪个 bundle（唯一能证明「跑起来是新版」的一层）
adb shell pidof com.viaco.toonfighting
adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>
curl -s http://127.0.0.1:9333/json/list   # → page 的 url
#   再用 CDP evaluate：Array.from(document.scripts).map(s=>s.src.split('/').pop())
```

三层齐了还不对 = 布局/逻辑问题（转 `h5-app-responsive`）；某一层不对 = 部署问题。
deploy.mjs 第 ⑦ 步自动做打包层 + 安装层核对，**运行层要手动或走 h5-app-debug**。

界面版本不对的快查：`adb shell dumpsys package com.viaco.toonfighting | grep lastUpdateTime`
—— 若早于你改代码的时间，就是装了旧包（回去查第 ⓪ 或第 ② 步）。

## 踩坑记录（都是实测踩过的）

1. **漏 `npm run build`（Vue 构建）→ 手机上是旧界面**（2026-12-03 实测，★ 最高频）。
   `sync.mjs` 只拷**已存在的** `dist/`，不编译；改了 `webapp/src` 不 build 就同步，
   手机跑的是旧 bundle，而 deploy 全绿看着像成功。deploy.mjs 已内置自动构建 +
   mtime 比对（源码比 dist/ 新才重建）。
2. **漏 `npx cap sync android` → 手机上是旧界面**（★ 次高频）。只跑 `sync.mjs` 时
   `www/` 是新的，但 gradle 打包的是 `assets/public/` —— 那是 `cap sync` 的产物。
3. **JDK 版本**：PATH 里的 `java 1.8` 编不过 AGP 8.7.2，必须
   `JAVA_HOME=D:\Users\viaco\.jdks\jdk-21.0.10+7`。deploy.mjs 已内置（可用环境变量覆盖）。
4. **Git Bash 路径转换**：`adb push x /data/local/tmp/` 会被 MSYS 翻译成
   `C:/Program Files/Git/data/...` → 失败。命令前加 `MSYS_NO_PATHCONV=1`。
   deploy.mjs 用 spawn 直调 adb，不受影响。
5. **`Failure [-99]`**：`adb install -r` 偶发失败，加 `-t`（允许 test 包）重试即可。
6. **USB 连接不稳**：设备可能中途掉线（logcat -d 卡死、install 报 no devices）。
   等 `adb devices` 出现 `device$` 再继续；`adb kill-server && adb start-server`
   可解假死。deploy.mjs 内置最多 90s 的等设备循环。
7. **logcat 卡死**：设备不稳时 `adb logcat -d` 可能永久挂起 —— 外面套
   `timeout 15`（Git Bash）或用 `-t 200` 限行数。
8. **首次安装 MCC 健康检查失败**：MCP 服务在 Activity load() 即启动，但
   webview 引擎加载 24MB wasm 期间主线程忙，桥接类 MCP 调用（走 evaluateJavascript）
   要等页面 ready —— 健康检查只打 `/health`（纯原生），桥接工具留给人工/MCP 验证。
9. **`npx.cmd` 会吞参数**：`npx cap sync android` 在部分机器上参数被吞导致
   status=null。deploy.mjs 里 Vue 构建用 `node webapp/node_modules/vite/bin/vite.js`
   直调（不经 shell），`cap sync` 仍用 `npx.cmd`（实测稳定）。
10. **探针自造的「功能坏了」假象**：脚本化拖拽从视口角落往内拖时，
    `attachDrag` 的 2px 边界钳制会把位移吃掉 → 探针报「拖动失效」其实功能正常。
    判别方法：把元素挪到视口中间再拖；或用同样手法测 `#rotbtn`/`#uitog`
    —— 同样表现 = 钳制设计，不是新功能独有 bug。

## Notes

1. APK 是私有侧载不分发，资产集**不进 APK**（373MB 级数据装进手机的
   `files/packs/`，通过 MCP 的 `install_asset_pack` 工具或后续 UI 安装）。
2. `android/local.properties` 被 .gitignore（换机器要重写 sdk.dir）；
   `www/`、`android/app/build/` 同样不入库。
3. MCP 服务默认启用、端口 7073；系统设置 →「MCP 服务」可关/改端口/配后端/登录。
4. 引擎 wasm 24MB + 兜底层 → APK 约 88MB；`sync.mjs` 排除 `*.bak*`。
5. 改了 `android/` 平台源码（Java/manifest/gradle）也走同一条流水线，
   cap sync 不会覆盖平台代码。
6. Vue 构建产物带内容哈希文件名（`index-<hash>.js`），所以「打包层文件名一致」
   等价于「产物完全一致」—— 比对比 mtime 更可靠。
7. 装完真机调试见 `h5-app-debug` 技能（CDP over adb forward）；
   资产集推送到手机见 `h5-app-up-collections`。

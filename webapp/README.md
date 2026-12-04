# webapp —— Toon-Fighting 前端（Vue 3 + Vite）

界面源码都在这个目录。构建产物输出到**仓库根 `dist/`**（不是 `webapp/dist/`）。

> 本目录不参与引擎侧资产的编译：`ikemen.wasm` / `ikemen-fs/` / `assets/ui/` 都不进 bundle，
> 它们由仓库根的 `serve.cjs`（PC）或 Capacitor 的 `webDir`（手机 APK）直出。

---

## 快速开始

```bash
cd webapp
npm install          # 首次必做（vite / @vitejs/plugin-vue 在 devDependencies）
npm run dev          # vite dev server（默认 5173，/api 代理到 127.0.0.1:8105）
npm run build        # 构建到 ../dist/
```

日常开发建议 **dev server + serve.cjs 并行**：

```bash
# 终端 1：引擎 + BFF（把 /api 代理给 vite dev server 用）
node serve.cjs 8105 --conn

# 终端 2：前端热更新
cd webapp && npm run dev
```

生产/联调路径不需要两个终端 —— 让 `serve.cjs` 自己打包：

```bash
node serve.cjs 8201 --conn --build     # 启动前强制重编 Vue
node serve.cjs 8201 --conn --build-if  # 只在 webapp/src 比 dist/ 新时才编（省时间，推荐）
```

`serve.cjs` 访问 `/` 时 302 跳到 `/dist/index.html`（dist 优先；`dist/` 不存在时才回落到根 `index.html`）。

---

## 目录结构

```
webapp/
├── index.html          页面外壳（Vite 入口）
├── vite.config.js      构建配置：base './'、outDir '../dist'、envDir 仓库根
├── package.json        scripts: dev / build
└── src/
    ├── main.js         应用入口：装 shim/拦截器 → 挂载 Vue → 挂载后装 DOM 依赖的模块
    ├── App.vue         根组件：所有屏常驻，显隐靠 appStore.screen → :class="{on}"
    ├── style.css       全局样式（94KB，承接旧版 index.html 的 CSS）
    ├── state/
    │   └── shared.js  跨屏共享的运行时状态（旧 IIFE 的 25 个可变全局按职责收拢）
    ├── stores/       Pinia：app / battle / conn / pack / select / settings / surv / survEnd / survPick / engErr
    ├── components/   界面屏与浮层（Home/Select/BattleHud/Settings/Story/VirtualPad/VirtualKeyboard/BootScreen/…）
    └── composables/  行为层（引擎生命周期、战斗桥、手柄、导航、看门狗、语音…）
```

### 分层约定

| 层 | 位置 | 职责 |
|---|---|---|
| 状态 | `state/shared.js` + `stores/` | 响应式状态。`shared` 只放**跨屏共享**的运行时量（`MODE`/`FIGHT_READY`/`matchSettled`/`survStage`），单屏私有的留在各自 store |
| 界面 | `components/` | 只做渲染与事件派发，不直接碰引擎 |
| 行为 | `composables/` | 引擎生命周期、DOM 装配、事件监听、跨屏调度 |

`composables/` 里的函数多为 `install*()` 形式（`installPad` / `installUiNav` / `installWatchdog`…），
在 `main.js` 里**挂载后**调用 —— 它们需要组件渲染出的 DOM。

---

## 引擎桥（Vue ↔ Ikemen GO）

引擎侧通过 `console.log` 输出 `TF_*` 标记行，前端拦截 `console` 读取：

| 标记 | 含义 |
|---|---|
| `TF_HEAD` | 角色坐标（悬浮头像定位） |
| `TF_ROUND` / `TF_OVER` | 回合开始 / 结算 |
| `TF_HIT` / `TF_BUFF_MS` | 命中事件 / 帧数统计 |
| `TF_LOADCHAR` / `TF_FIGHT` / `TF_RESULT` | 载入 / 开打 / 结算 |
| `TF_VOICE` / `TF_TL` / `TF_DASHFIRE` / `TF_HEAL` | 语音 / 时间线 / 冲刺火焰 / 治疗 |

核心全局量（`window.*`）：

- `__tfGo` —— 当前引擎实例（**同页重启时会被替换**，判「实例是否被换掉」用这个）
- `__tfMatchSettled` —— 结算 latch，自愈链靠它识别「正常打完」
- `__tfFightReady` / `__tfEngineGone` / `__tfRunErr` —— 引擎健康探针
- `__tfVfsBase` —— dist 页面在 `/dist/` 下时，vfs 兜底层要指回站点根

---

## 本地存储（localStorage）

key 名**全部沿用旧版**，旧数据平滑续用：

| key | 内容 |
|---|---|
| `toonfight:settings-v1` | 系统设置全量（分辨率/滤镜/音量/键位/画质档…） |
| `toonfight:pack-v1` | 绑定的资产集 |
| `toonfight:session-v1` | 上次会话记忆（story） |
| `toonfight:survival-v2` | 生存模式进度 |
| `toonfight:fpspos-v1` | 帧数条位置 |
| `toonfight:rot-v1` / `toonfight:ui-v1` | 悬浮球位置 / 显隐态 |

设置项在开打前被渲染成 `save/user-config.ini` 注入引擎（`user-config.ini` 必须**先于** `ikemenVfsInit`
注入 —— overlay 在 VFS init 内部装载）。

---

## 两种宿主

同一份 bundle 跑在两个宿主里，差异由 shim 吸收：

**PC 浏览器** —— `serve.cjs` 提供 `/api/*` 与静态资源；`installCapacitorFetchShim()` 检测不到
`window.Capacitor` 就直接返回，fetch 走同源。

**手机 APK（Capacitor 7）** —— webview 里没有同源 API 服务端，`installCapacitorFetchShim()` 把
`/api/*` 和 `/packs/*` 的 fetch 重写到原生 MCP 服务 `http://127.0.0.1:7073`
（base 可用 `localStorage['tf-mcp-base']` 覆盖）。

打包 APK 的完整流水线（**第 ⓪ 步漏了手机上就是旧界面**）：

```bash
cd webapp && npm run build                      # ⓪ Vue 构建 → 仓库根 dist/
cd ../android_h5 && npm run apk:debug            # ① sync.mjs ② cap sync ③ gradlew
```

或用一键脚本（自动比对 mtime、按需重建、带 MCP 健康检查与版本核对）：

```powershell
node .zcode/skills/h5-app-install/deploy.mjs
```

---

## 构建配置要点（vite.config.js）

- `base: './'` —— 产物用相对路径引用，APK 的 `file://` 与 `serve.cjs` 两种宿主都能走
- `outDir: '../dist'`、`emptyOutDir: true` —— 产物落在**仓库根** `dist/`（`dist/` 在 `.gitignore` 里，不进版本库）
- `envDir: 仓库根` —— `VITE_APP_VERSION` 优先读仓库根 `.env`，缺省用**仓库根** `package.json` 的 `version`（不是 `webapp/` 的）
- `assetsInlineLimit: 4096` —— 小图内联，大的留在 `assets/`

---

## 注意事项

- **所有屏常驻 DOM**：旧版 CSS/探针按 `getElementById` + `classList` 控显隐。
  用 `v-if` 条件渲染会让元素从 DOM 消失，探针与引擎桥接全挂 ——
  所以显隐一律走 `appStore.screen` → `:class="{on}"`。
- **不要在 `main.js` 挂载前装 DOM 依赖的模块**：`installPad` / `installUiNav` / `installPackPick`
  等要等组件渲染出 DOM。
- **改了 `webapp/src` 不重新 build = 旧界面**：改完记得 `npm run build`，或用 `serve.cjs --build-if`。
- **引擎 vendor 不打包**：`ff-decode.js` / `vfs.js` / `wasm_exec.js` 在 `index.html` 里以普通
  `<script>` 引入（不是 `type="module"`），路径是**站点根绝对路径** —— dist 页面在 `/dist/` 下，
  相对路径会错位。
- 调试与开发的工程规范见仓库根 [AGENTS.md](../AGENTS.md) 与 [CLAUDE.md](../CLAUDE.md)。

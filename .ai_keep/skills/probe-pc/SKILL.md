---
name: probe-pc
description: Toon-Fighting-web PC 探针技能——headless 浏览器（单实例无窗口 Chrome/Edge）自动执行断言并截图取证，不抢用户桌面焦点。Use when 验证 DOM/焦点导航/显隐/几何/设置面板类行为，或需要在 PC 上跑轻量战斗断言（引擎标志位级）。真机（Android WebView）专属行为用 probe-android 技能。
---

# probe-pc

## Purpose

PC 侧验证的默认手段：无窗口 Chrome（headless），不弹窗、不抢焦点、不影响用户用电脑。自动起 serve、开页面、模拟点击/键盘/虚拟手柄、读 DOM 与 `window.__tf*` 观测点、断言 + 截图。约 30s 一轮。

## Input

必填：
1. **断言清单**——每条可观测：类名/DOM id/几何/`window.__tf*` 观测点值。写不出可观测判据的需求先反问。
2. 页面入口——默认 `/dist/index.html`；战斗类断言用 `?auto=1&mode=practice&ai=0` 直启（双方人控，无结算跳转干扰）。

可选：
3. 服务参数（模板自起 `serve.cjs 8105`；8100 是用户常驻端口绝不可占）。

## Process

1. 设计断言（先于写脚本）：每条一个用户可感知行为，命名 `T1. xxx`；前置状态用观测点模拟（如 `window.__tfSurvPickStore.on=true`），「肉眼可见」结论配 `Page.captureScreenshot`。
2. 复制 `templates/pc-headless-probe.mjs`，只改【断言区】。
3. 运行：截图到 `.cache/shots-<主题>/`（从项目根跑，相对 CWD）。
4. 结束看 `== RESULT: n pass / m fail ==`，exit code 非 0 = 有 FAIL。
5. 清理（模板已含）：killPort(CDP+8105) + kill 浏览器/serve PID + rmSync profile。

## Output

| 产物 | 位置 |
| --- | --- |
| 断言结果（PASS/FAIL 明细） | 控制台 |
| 截图证据 | `.cache/shots-<主题>/*.png` |
| 探针脚本本体 | `.cache/`（用完可归档 `_trash_bin`） |

## Reference Templates

- [templates/pc-headless-probe.mjs](templates/pc-headless-probe.mjs)：PC 无窗口探针骨架（自起 serve + Chrome + 裸 CDP + 断言 + 清理）

## Examples

- [examples.md](examples.md)：技能条跟随手柄显隐（4/4，含真开局的战斗断言 + 三张截图）。

## Notes —— PC 坑清单（每条实测踩过）

**窗口卫生（用户明令）**
- 一次只起一个实例；profile 用 `Date.now()` 独立目录，结束 `taskkill /F /T /PID` + `rmSync`；绝不批量起窗口（会把用户电脑拖死）；清理按 PID/profile 名过滤，**不要误杀用户自己开着的浏览器**。
- `--window-size` 用真机 CSS 尺寸（横屏 `924,413` / 竖屏 `412,732`）才能复现遮挡/断点行为。

**CDP 连接（Node 22 内建 WebSocket 两个坑，2026-12-05 实锤）**
- ①浏览器必须加 `--remote-allow-origins=*`：Chrome 111+ 拒绝带 Origin 头的第三方 WS——undici 必发 Origin；旧 `ws` 库不发 Origin 所以老脚本没这坑。
- ②内建 WebSocket 是 **undici EventTarget，没有 `.on()`**（那是 EventEmitter 的方法），必须 `addEventListener('open'/'message')`——`.on` 抛 TypeError 被重试 catch 吞掉，症状=反复打印 connecting 永不成功。
- 裸 CDP 三保险：`/json` 轮询重试、ws open 超时、send 每条带超时（模板已含）。
- 起 Chrome 前先 killPort 清 CDP 端口残留（旧实例会让 /json 列出死页面）。

**页面与引擎**
- 页面加载前注入的钩子必须 `Page.addScriptToEvaluateOnNewDocument`；source 是模板字符串时 `\d` 会被外层转义吃掉——用 `split().join()` 代替正则。
- 等待顺序：`/json` 出 page → `#boot` 存在 → 再 sleep 数秒等 Vue 挂载。
- 引擎错误 = native alert 堵死 JS 线程、所有 eval 超时：先 `Page.enable` 并监听 `javascriptDialogOpening` 自动 accept。
- **headless 真跑引擎的风险**：窗口被遮挡/后台 → 停 rAF → wasm 忙等冻结。PC headless 引擎能起来（实测 `__tfEngineStarted` 几秒内置位、练习局可断言），但**别在 headless 里长跑对局**（位移/连击类走 probe-android 真机或用户实机）。
- 键盘注入两条路：`Input.dispatchKeyEvent` 对页面 UI 有效；但 wasm 引擎只认页面内 `dispatchEvent(new KeyboardEvent({code}))`——原生 CDP 按键进不了引擎。
- 悬浮球 `#uitog` 等可拖动控件用「同坐标 down→up→click」三连，避免被拖动逻辑吃掉。
- 可见性判定统一用 `el.getClientRects().length`（与真机同一口径，防桌面/真机分叉）。
- 命令行传中文按 ANSI 码页编码会烂——带中文的页面写入走 evalJs 注入 JSON，不走 argv。
- 真机（触屏/层级实拍/WebView 特有行为）用 **probe-android** 技能。

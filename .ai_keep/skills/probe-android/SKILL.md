---
name: probe-android
description: Toon-Fighting-web 真机探针技能——通过 adb + Android WebView devtools socket 在 PLU110/peridot 上自动执行断言并截图取证。Use when 验证必须在真机上做的行为：触屏/虚拟手柄实操、层级与遮挡实拍、Android WebView 特有行为（offsetParent 为 null、熄屏挂起、GL 上下文丢失）、APK 内真实资产链路。PC 浏览器侧的验证用 probe-pc 技能。
---

# probe-android

## Purpose

真机专属验证：Android WebView 的行为和桌面浏览器不一致（可见性判定、触屏、后台挂起），凡是「桌面过了真机挂」类问题，只有真机探针能给出证据。AI 没有手——探针就是手和眼：自动重启 APK、解锁屏幕、注入指针事件、读 DOM 与 `window.__tf*` 观测点、`screencap` 实拍。

## Input

必填：
1. **断言清单**——每条可观测：类名/DOM id/几何相交/`elementFromPoint` 命中/观测点值。
2. **目标设备**——先 `adb devices` 确认 serial（部署机在 peridot 5c9e982 与 PLU110 3B65CS012RH00000 之间随插拔切换，动手前必确认）。

可选：
3. 预置状态（观测点模拟弹窗等）。
4. APK 内资产前置（h5-app-up-collections 推送后验证）。

## Process

1. 设计断言（先于写脚本）：每条一个用户可感知行为，命名 `S1. xxx`；「肉眼可见」结论必配 `screencap`。
2. 复制 `templates/phone-probe.mjs`，只改【断言区】。
3. 运行：输出截图到 `.cache/shots-<主题>/`（从项目根跑，相对 CWD）。
4. 结束看 `== RESULT: n pass / m fail ==`，exit code 非 0 = 有 FAIL。
5. 清理（模板已含）：force-stop + 还原 `screen_off_timeout 30000` + `stayon false` + `forward --remove`。

## Output

| 产物 | 位置 |
| --- | --- |
| 断言结果（PASS/FAIL 明细） | 控制台 |
| 真机实拍截图 | `.cache/shots-<主题>/*.png` |
| 探针脚本本体 | `.cache/`（用完可归档 `_trash_bin`） |

## Reference Templates

- [templates/phone-probe.mjs](templates/phone-probe.mjs)：真机骨架（熄屏防护 + socket 自愈发现 + screencap + 状态还原）

## Examples

- [examples.md](examples.md)：生存弹窗「手柄可见+可操作」真机验证（S1 层级命中 / S2 摇杆移焦点 / S3 A 键关弹窗）。

## Notes —— 真机坑清单（每条实测踩过）

**连接**
- devtools socket 每次重启 APK 都变且新旧并存：`/proc/net/unix` 枚举后**倒序逐个** `forward --remove` → forward → fetch `/json` 探测，活者才用（模板 connectFresh 已实现）；forward 前必须 remove 旧规则（死 forward 让新页面连到旧 socket）。
- `adb shell screencap -p` 走 shell 管道有 CRLF 损坏，必须 `adb exec-out screencap -p`。
- 重装 APK 后旧 socket 全死：connectFresh 带重试自愈。

**熄屏与挂起**
- 熄屏 = WebView 挂起（eval 全 ERR + screencap 是锁屏画面）：前置 `settings put system screen_off_timeout 600000` + `svc power stayon usb` + `KEYCODE_WAKEUP` + swipe 解锁；结束**必须还原**（30000 + stayon false）。
- 手机后台切回可能 GL 上下文丢失（黑屏）——那是引擎自愈链的职责，探针只需重连；判真黑屏必须 screencap（CDP 拍 WebGL 可能空帧）。

**WebView 与引擎**
- 可见性判定**禁止 `offsetParent`**（fixed 容器内恒 null，桌面正常——桌面过了真机挂的经典根因），用 `el.getClientRects().length`。
- 层级/遮挡最硬判据 = `elementFromPoint` 中心命中 + `getComputedStyle().zIndex`。
- 引擎 wasm 独占主线程：PLU110 对局中 `Runtime.evaluate` 必超时且 `/json` 也会死——**WS 必须开打前建立**；标准姿势=「开打前注入钩子、结束后读数」。
- 引擎错误 = native alert 堵死 JS 线程：先 `Page.enable` 并监听 `javascriptDialogOpening` 自动 accept，报错全文在 `params.message`。
- `roundState<2` 时注入键被吃、`ai=1` 时 P1 注入键被 AI 吃——对局断言等 `TF_TL` 的 `rs>=2`，位移类用 `ai=0`；采样前先判活局。
- 惰性枚举：手柄/设备首次出现不吃边沿——探针发「按-松-按」三段。

**杂项**
- 命令行传中文按 ANSI 码页编码会烂——带中文的页面写入走 evalJs 注入 JSON，不走 argv。
- APK 内 JS 与 dist 是否同构建 = 比 `unzip -l` 文件名 hash（`adb shell unzip -p` 有 CRLF 转换，md5 对比假阳差）。
- PC 浏览器侧验证（DOM/焦点/显隐/轻量战斗）用 **probe-pc** 技能，别把真机探针当默认手段（真机要重启 APK + 恢复设置，成本高）。

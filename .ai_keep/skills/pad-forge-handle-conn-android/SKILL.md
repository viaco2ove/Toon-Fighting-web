---
name: pad-forge-handle-conn-android
description: 用安卓手机充当 PC 虚拟手柄（手机网页手柄 → HIDMaestro → XInput），无需实体手柄。当用户说"用手机当手柄""手机网页手柄""手机做游戏手柄""没手柄怎么调试""adb reverse 转发手柄"，或需要在格斗/模拟器游戏里临时获得一个真实 XInput 设备时使用。覆盖虚拟手柄创建、手机页面、USB 转发、真机验收全链路。
---

# pad-forge-handle-conn-android

## Purpose

在没有实体手柄的情况下，把**安卓手机变成 PC 上的 Xbox 360 手柄**，供游戏或网页 `navigator.getGamepads()` 使用。

链路是：手机浏览器页面（摇杆/按键） → WebSocket → PC 端 PowerShell 服务 → HIDMaestro SDK `SubmitState` → 系统真实 XInput 设备。

相比键盘映射方案，它保留了模拟量（摇杆连续值、扳机 0-255）和横屏双拇指手感；相比 PadForge 界面指派方案，它绕开了「拖拽不落盘」的不确定性，直接调 SDK。

**判据**：目标程序读的是 XInput / Gamepad API，且手边有安卓机 + USB 线。若目标只认键盘，用 `pad-forge-handle-conn` 的键盘桥接模板即可。

## Input

必填：

1. **HIDMaestro SDK 目录**：含 `HIDMaestro.Core.dll`，例如 `C:\Users\viaco\Apps\HIDMaestro`。没有先跑 `pad-forge-install`。
2. **安卓手机 + USB 数据线**，开启「USB 调试」，`adb devices` 能看到设备。

可选：

3. **端口**：默认 `8765`。
4. **手柄型号 profile**：默认 `xbox-360-wired`。可用 `xbox-series-xs-bt` 等，需先确认 SDK 里有该 id。
5. **identityKey**：同一台机器上区分多个虚拟手柄，默认 `web-pad`。

## Process

### Step 1 — 确认前置

1. `Test-Path <SDK>\HIDMaestro.Core.dll`
2. `& adb devices` 有且只有一个 `device` 状态行
3. `Get-PnpDevice | ? FriendlyName -match 'Xbox'` 能查到驱动节点（说明驱动已装）

验收：三项全过。驱动没装就去 `pad-forge-install`，别在这里硬试。

### Step 2 — 放置文件

把 `templates/pad-web-server.ps1` 与 `templates/pad-handle.html` 放在**同一目录**（或页面在服务脚本的上一级，脚本会自动向上找一层）。`launch-mobile-pad.cmd` 放服务脚本同目录。

版本化交付时建议 `pad/android/` 与 `pad/keyboard/` 分开，页面留在 `pad/` 根：服务端会自动回退找上一级，不必为了路径把页面复制两份。

### Step 3 — 启动 PC 端服务

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\pad-web-server.ps1
```

参数：`-Port 8765`、`-Profile xbox-360-wired`、`-IdentityKey web-pad`、`-Lan`（监听 `http://+:port/`，供同网段设备）、`-NoSelfElevate`（已在提权 shell 里时用）。

**这一步会弹一次 UAC**，必须提权，否则 `CreateController` 抛 ownership claim 异常。验收：日志出现「监听」与手柄创建成功，`Get-PnpDevice` 多出一个 Xbox 360 节点。

### Step 4 — 建立 USB 转发

```powershell
& adb reverse tcp:8765 tcp:8765
& adb reverse --list
```

验收：`--list` 里有 `UsbFfs tcp:8765 tcp:8765`。

用 `adb reverse` 而不是局域网 IP：不用开防火墙、不受 WiFi 隔离影响、延迟稳定在 10ms 内。

### Step 5 — 手机打开页面

```powershell
& adb shell am start -a android.intent.action.VIEW -d "http://127.0.0.1:8765/pad-handle.html"
```

验收：页面顶栏变绿显示「已连接 · N ms」，N 通常 < 20。

### Step 6 — 真机验收

三选一或全做：

- **看数值**：页面 `pad-test.html` 同源打开，`navigator.getGamepads()` 应列出 `Xbox 360 Controller`，`mapping=standard`
- **截屏取证**：`adb shell screencap -p /sdcard/s.png` + `adb pull`，确认横屏布局、连接状态（参考 `templates/phone-shot-reference.png`）
- **端到端注入**：断开手机，用 WebSocket 客户端直连服务端发 `{"type":"state","lx":-1,"ly":1,...}`，看 XInput 读数

## Output

| 文件 | 说明 |
| --- | --- |
| `pad-web-server.ps1` | PC 端：建虚拟手柄 + HTTP 供页面 + WebSocket 收状态 |
| `pad-handle.html` | 手机页面：双摇杆/方向键/ABXY/LB/RB/LT/RT/BACK/START |
| `launch-mobile-pad.cmd` | 一键：起服务 → adb reverse → 手机开页面 |
| `pad-web.log` | 运行日志，含连接/断开/空闲超时 |

## Reference Templates

- [templates/pad-web-server.ps1](templates/pad-web-server.ps1)：服务端，已修好页面路径回退与 WebSocket 单帧约束
- [templates/pad-handle.html](templates/pad-handle.html)：手机页面，15KB 单文件，无外部依赖
- [templates/launch-mobile-pad.cmd](templates/launch-mobile-pad.cmd)：三段式一键启动
- [templates/phone-shot-reference.png](templates/phone-shot-reference.png)：真机验收截图参考

## Examples

见 [examples.md](examples.md)：Toon-Fighting-web 项目从零做到真机「已连接 9 ms」的完整过程。

## Notes

### 必须遵守的四条硬约束

1. **创建手柄必须提权**。非提权会抛 `HIDMaestro could not take its ownership claim: ... Run the program elevated.`。脚本内做了自提权，别随手加 `-NoSelfElevate`。
2. **轴范围是 0~1，不是 -1~1，且 Y 轴反向**。直接用 `HMGamepadStateHelpers.StandardAxes()`，不要手搓字典。传 -1~1 会让静止摇杆顶到角落（实测 `LX=-32768 LY=32767`）。正确换算：`ax = 0.5 + v * 0.5`，`ay = 0.5 - v * 0.5`。
3. **`AcceptWebSocketAsync($null)` 会报错**。PowerShell 把 `$null` 传成空字符串：`The value cannot be an empty string ... (Parameter 'subProtocol')`。必须传 `[NullString]::Value`。
4. **不能并发 `ReceiveAsync`**。超时后重新发起会报 `There is already one outstanding 'ReceiveAsync' call` 并反复踢连接。正确做法：**持有未完成的 task**，超时只 `continue` 不重发；拿到帧后先取内容再续接下一帧。

### 设计取舍

- **单客户端**：只服务一个连接。多客户端广播会让 `SubmitState` 跨线程提交，风险大于收益。手机连着时 PC 浏览器再开这个页面会被上一个连接挡住，10 秒后空闲踢出。
- **10 秒空闲看门狗**：页面每 1 秒 ping，服务端回 pong 并刷新 `lastBeat`。超时即断开并归位，专门处理 USB 拔掉造成的半开连接。
- **页面失焦释放所有键**：`visibilitychange` / `blur` 时清空状态，避免切后台后摇杆卡在某个方向导致角色自己跑。
- **断线 3 秒自动重连**：手机锁屏解锁、切 APP 回来不用手动刷新。
- **状态变化才提交**：客户端算好变化再发，服务端也做签名比对，避免 60Hz 空转。

### 文件放置易踩的坑

服务端按 `$PSScriptRoot` 找 `pad-handle.html`。若脚本被收进子目录（如 `android/`）而页面留在上级，**未修版会 404**。本模板已加回退：先找脚本同目录，再找上一级，都没有才报错。改动脚本位置后重启一次即可。

### 与其他技能的关系

- `pad-forge-install`：装 PadForge / HIDMaestro 驱动
- `pad-forge-handle-conn`：PadForge 指派路线 + 键盘桥接路线
- `pad-forge-handle-operation`：PadForge 界面自动化
- 本技能：**绕开 PadForge，手机网页 → SDK 直连**

### 停止服务

关闭服务端 PowerShell 窗口，或删 `%TEMP%\padweb.stop` 触发优雅退出（会先归位摇杆再释放控制器）。
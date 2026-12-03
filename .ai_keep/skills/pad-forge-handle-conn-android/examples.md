# Examples — pad-forge-handle-conn-android

## 案例：Toon-Fighting-web 无手柄真机验收（2026-12-03）

### Input

- 目标：在 `Toon-Fighting-web` 里调试手柄输入，但手边没有实体手柄
- 环境：Windows 11 家庭中文版，Secure Boot=True，PowerShell 7.6.4 / .NET 10.0.10
- 已有：HIDMaestro SDK v2.4.2（`C:\Users\viaco\Apps\HIDMaestro`），驱动已进驱动存储
- 设备：安卓真机 `3B65CS012RH00000`，USB 连接，USB 调试已开
- 项目目录：`D:\Users\viaco\tools\Toonflow-game\...\tools\small-tool\pad\`

### 走过的三条路，两条死

| 路线 | 结果 | 原因 |
| --- | --- | --- |
| PadForge 界面指派 | ✗ | 芯片开关、拖拽都有正向视觉反馈，但 `PadForge.xml` 的 `DeviceSlotConfigs` 始终为 `[]`，从不落盘 |
| PadForge 内置 HIDMaestro 2.3.0 | ✗ | 缺 `.cat` 签名目录，Secure Boot=True 下 `pnputil` 报「第三方 INF 不包含数字签名信息」 |
| 直连 HIDMaestro SDK | ✓ | 换官方 2.4.2 + .NET 10 Desktop Runtime，`HIDMaestroTest.exe emulate xbox-360-wired` 触发自签名即可 |

结论：**PadForge 在本机不可靠，直接调 SDK。** 这也是本技能存在的前提。

### 联调中修掉的四个真 bug

**1. 摇杆静止顶到左上角**

现象：页面没碰，`pad-test.html` 报 `LX=-32768 LY=32767`。

原因：按 -1~1 传值，但 SDK 轴域是 0~1、0.5 居中，且 Y 轴方向相反。

修法：统一走 `HMGamepadStateHelpers.StandardAxes()`，换算 `ax=0.5+v*0.5`、`ay=0.5-v*0.5`。

```powershell
$axes = [HIDMaestro.HMGamepadStateHelpers]::StandardAxes($profile, $lx, $ly, $rx, $ry, $lt, $rt)
```

**2. WebSocket 握手直接报错**

```
The value cannot be an empty string. (Parameter 'subProtocol')
```

原因：`AcceptWebSocketAsync($null)` 里的 `$null` 被绑成空字符串。

修法：`$ws = $ctx.AcceptWebSocketAsync([NullString]::Value, $ts).Result`

**3. 连接被反复踢**

```
There is already one outstanding 'ReceiveAsync' call
```

原因：`ReceiveAsync` 超时后回到循环开头又发起一次，前一个 task 还挂着。

修法：把 task 提到循环外持有；超时只 `continue`，不再发起。

```powershell
$rt = $ws.ReceiveAsync($seg, $ct)          # 只在首次或拿到帧后续接
while ($true) {
    if (-not $rt.Wait(1000)) { continue }   # 超时：不重发
    $r = $rt.Result
    if ($r.Count -gt 0) { $fragment = [Text.Encoding]::UTF8.GetString($buf, 0, $r.Count) }
    $rt = $ws.ReceiveAsync($seg, $ct)       # 取完内容立刻续接
}
```

**4. 服务脚本搬进子目录后页面 404**

现象：文件被整理进 `android/`、`keyboard/` 后，重启服务找不到 `pad-handle.html`。

原因：`$htmlPath = Join-Path $scriptDir 'pad-handle.html'` 写死了同目录。

修法：依次在脚本目录、上一级找，命中即用。模板已内置，不用改。

### Output

| 文件 | 大小 |
| --- | --- |
| `pad-handle.html` | 15.2 KB（单文件，无外部依赖） |
| `pad-web-server.ps1` | 11.7 KB |
| `启动手机手柄.cmd` | 1.2 KB |
| `phone-shot.png` | 319.9 KB（真机截图） |

### 验收数据

**真机**：手机打开 `http://127.0.0.1:8765/pad-handle.html`，顶栏显示 **已连接 · 9 ms**，稳定连接超过 10 秒未被看门狗踢。

**驱动侧**：`pad-test.html` 显示 `✅ 检测到手柄：Xbox 360 Controller (XInput STANDARD GAMEPAD) | mapping=standard`。

**状态注入**（脚本模拟手机发报文）：

| 输入 | XInput 读数 |
| --- | --- |
| A | `btn=0x1000` |
| 左上摇杆 | `LX=-32768 LY=32767` |
| 复合 | `btn=0x3001 RX=16383 RT=255` |
| 松开 | 全部归零 |

**真实触摸**（桌面浏览器 CDP 触摸事件驱动页面）：拖左摇杆页面显示 `-0.71, 0.71`，手柄读到 `LX=-23200 LY=23133`；点 A → `0x1000`；连点 5 次无卡顿。

### 关键设计点

1. **`adb reverse` 而非局域网 IP**：不用开防火墙、不受 WiFi 隔离影响，RTT 稳定 9~15ms。
2. **单客户端 + 10 秒空闲看门狗**：页面每秒 ping，超时断开归位，专治 USB 拔出后的半开连接。
3. **页面失焦释放所有键**：切后台不会留下卡住的摇杆。
4. **断线 3 秒自动重连**：锁屏解锁不用手动刷新。
5. **变更才提交**：客户端算差分、服务端比签名，避免 60Hz 空转烧 CPU。

### 复用清单

下次同场景只需：

1. 把 `templates/` 三个文件放进目标目录
2. `launch-mobile-pad.cmd` 双击（确认一次 UAC）
3. 手机自动弹出页面，等顶栏变绿

`pad-handle.html` 的按键布局是横屏双拇指设计，改键位只需动页面里的坐标表；服务端协议不用动。
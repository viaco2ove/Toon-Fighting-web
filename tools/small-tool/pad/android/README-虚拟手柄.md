# 无实体手柄调试方案（虚拟手柄 · 键盘 / 手机）

手上没有实体手柄时，用**键盘**或**安卓手机**产生一个 Windows 认为"真实"的 Xbox 360 手柄，供 `../pad-test.html` 和 Toon-Fighting-web 调试输入。

底层是 HIDMaestro 的虚拟设备驱动（PadForge 也用它），这里直接调 SDK，不依赖 PadForge 的界面配置。

## 文件一览

| 文件 | 作用 |
| --- | --- |
| `../pad-test.html` | 手柄检测页 |
| **键盘模式** | |
| `启动虚拟手柄.cmd` | 双击启动键盘桥接（会弹一次 UAC） |
| `virt-pad-bridge.ps1` | 键盘 → 虚拟手柄主程序 |
| `virt-pad-bridge.config.json` | 键位配置，首次运行自动生成，改完即生效 |
| **手机模式** | |
| `启动手机手柄.cmd` | 一键：起服务 → USB 转发 → 手机上打开页面 |
| `pad-web-server.ps1` | PC 端：创建虚拟手柄 + HTTP/WebSocket 服务 |
| `../pad-handle.html` | 手机端页面：双摇杆 + 方向键 + ABXY + 肩键 + 扳机 |
| `pad-lab.ps1` | 备用：命令式创建任意 profile 的手柄，用于对比测试 |
| `virtpad.log` / `pad-web.log` | 运行日志 |

---

# 一、键盘模式

## 默认键位

| 手柄 | 键盘 |
| --- | --- |
| 左摇杆 | `W` `A` `S` `D` |
| 右摇杆 | `↑` `↓` `←` `→` |
| A / B / X / Y | `J` / `K` / `U` / `I` |
| LB / RB | `Q` / `E` |
| LT / RT | 无 / `空格` |
| BACK / START | `Tab` / `Enter` |
| L3 / R3 | `Shift` / `Ctrl` |

退出：按 `Esc`，或创建文件 `%TEMP%\virtpad.stop`。

## 用法

1. 双击 `启动虚拟手柄.cmd`，UAC 点"是"
2. 日志出现 `已创建虚拟手柄` 即就绪
3. 打开 `../pad-test.html`，页面显示 **✅ 检测到手柄**，按 `J` 看 A 键亮起
4. 结束后按 `Esc`，虚拟手柄从系统移除

## 改键位

编辑 `virt-pad-bridge.config.json`，保存即生效（每秒检查修改时间）：

```json
{
  "leftStick":  { "up": "W", "down": "S", "left": "A", "right": "D" },
  "rightStick": { "up": "Up", "down": "Down", "left": "Left", "right": "Right" },
  "buttons":    { "A": "J", "B": "K", "X": "U", "Y": "I" },
  "triggers":   { "leftTrigger": null, "rightTrigger": "Space" },
  "rateHz": 120,
  "stopKey": "Escape"
}
```

键名支持：`A`–`Z`、`0`–`9`、`Space`、`Enter`、`Tab`、`Shift`、`Ctrl`、`Alt`、`Esc`、`Up`/`Down`/`Left`/`Right`、`F1`–`F12`、`Num0`–`Num9`、`Comma`、`Period`、`Slash`、`Semicolon`、`Quote`、`Minus`、`Equals`、`LBracket`、`RBracket`、`Backslash`、`Backquote`。

---

# 二、手机模式（USB 直连，无需 root）

手机浏览器当手柄，输入走 USB 数据线（`adb reverse`），不进局域网、不过 WiFi、不用开防火墙。

## 用法

1. 手机 USB 连电脑，打开「开发者选项 → USB 调试」
2. 双击 `启动手机手柄.cmd`，UAC 点"是"
3. 手机上自动弹出浏览器打开手柄页面，顶栏变绿 `已连接` 即可操作

手动三步：

```powershell
pwsh -NoProfile -File .\pad-web-server.ps1          # 1) 起服务（提权）
adb reverse tcp:8765 tcp:8765                        # 2) USB 转发
# 3) 手机打开 http://127.0.0.1:8765/pad-handle.html
```

局域网模式（同 WiFi）：

```powershell
pwsh -NoProfile -File .\pad-web-server.ps1 -Lan
# 手机打开 http://<PC的局域网IP>:8765/pad-handle.html
```

## 页面元素

- 左右摇杆：按住拖动，松手自动回中，12% 死区
- 方向键：四向可同时按，自动组合斜向（Hat）
- ABXY、LB/RB、LT/RT、BACK/START
- 顶栏：连接状态、往返延迟 RTT、当前按下项
- 断线 3 秒自动重连；切后台/失焦自动释放所有按键，避免摇杆卡住

## 注意

- **服务端同时只服务一个客户端**：手机接管期间 PC 浏览器打不开这个页面（切换客户端时旧连接 10 秒后被空闲看门狗踢掉）
- 虚拟手柄只在服务端运行时存在，关掉即从系统移除
- **键盘模式和手机模式可以同时开**，各占一个 XInput 槽：键盘管按键、手机管摇杆，最接近实体手柄
- 实测 USB 转发 RTT 约 9 ms

---

# 常见问题

**页面显示"未检测到手柄"**
- 确认服务端/桥接进程还在（日志有周期性输出）
- 浏览器启动过早时首次 `getGamepads()` 可能返回空：刷新页面，或等一次设备变更

**UAC 每次都要点**
HIDMaestro 的 ownership claim 要求管理员令牌，无法绕过。

**为什么不直接用 PadForge**
PadForge 6.0.1 的设备指派在本机不落盘（`PadForge.xml` 的 `DeviceSlotConfigs` 始终为空，界面的芯片高亮/拖拽吸附都是假反馈），槽位一直停在"冷却"，不产生虚拟设备。SDK 直连绕开这层 UI，行为确定。

**XOutput 呢**
XOutput 只读实体 DirectInput/XInput 设备，源码没有键盘钩子，无实体手柄时完全不可用（仓库 2024-12 已归档）。

**换成实体手柄**
直接插上即可，实体手柄与虚拟手柄可共存，各占一个 XInput 槽。
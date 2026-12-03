# 无实体手柄调试方案（虚拟手柄）

手上没有实体手柄时，用键盘产生一个 Windows 认为"真实"的 Xbox 360 手柄，供 `pad-test.html` 和 Toon-Fighting-web 调试输入。

底层是 HIDMaestro 的虚拟设备驱动（PadForge 也用它），但这里直接调 SDK，不依赖 PadForge 的界面配置。

## 文件

| 文件 | 作用 |
| --- | --- |
| `启动虚拟手柄.cmd` | 双击启动（会弹一次 UAC） |
| `virt-pad-bridge.ps1` | 主程序：创建虚拟手柄 + 键盘转换 |
| `virt-pad-bridge.config.json` | 键位配置，改完自动生效，不用重启 |
| `pad-lab.ps1` | 备用：命令式创建任意 profile 的手柄，用于对比测试 |
| `virtpad.log` | 运行日志 |
| `pad-test.html` | 检测页面 |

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

## 怎么用

1. 双击 `启动虚拟手柄.cmd`，在 UAC 弹窗点"是"
2. 看到日志出现 `已创建虚拟手柄` 即可
3. 打开 `pad-test.html`，页面变成 **✅ 检测到手柄**，按 `J` 看 A 键亮起
4. 调试结束后按 `Esc`，虚拟手柄会从系统里移除

## 改键位

编辑 `virt-pad-bridge.config.json`，保存即生效（脚本每秒检查一次修改时间）：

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

## 换成实体手柄时

直接插实体手柄即可，两者可以共存：实体手柄占一个 XInput 槽，虚拟手柄占另一个，页面会同时列出。
不需要虚拟手柄时按 `Esc` 退出，或在任务管理器结束那个 `pwsh` 进程。

## 常见问题

**页面显示"未检测到手柄"**
- 确认桥接进程还在（日志有 30 秒一次的心跳）
- 刚启动时浏览器可能需要一次设备变更才刷新列表：刷新页面即可
- 某些浏览器实例启动过早时会拿不到设备，重开页面即可

**UAC 每次都要点**
脚本必须提权（HIDMaestro 的 ownership claim 要求管理员令牌），无法绕过。

**为什么不直接用 PadForge**
PadForge 6.0.1 的设备指派在本机不落盘（`PadForge.xml` 的 `DeviceSlotConfigs` 始终为空，界面给的芯片高亮/拖拽吸附都是假反馈），所以槽位一直停在"冷却"，不产生虚拟设备。SDK 直连绕开了这层 UI，行为确定。

**XOutput 呢**
XOutput 只读实体 DirectInput/XInput 设备，源码里没有键盘钩子，没有实体手柄时完全不可用（仓库 2024-12 已归档）。
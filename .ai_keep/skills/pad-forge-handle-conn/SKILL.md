---
name: pad-forge-handle-conn
description: 在 PadForge 里把输入设备（键盘、鼠标、实体手柄）指派给已有槽位并建立至少一条映射，让槽位从"冷却"变成真正运行、虚拟手柄能被游戏和网页检测到。Use when the user asks to 指派设备、连接手柄、设备页选中键盘、槽位显示未映射设备、PadForge 映射不出来、网页 getGamepads 检测不到虚拟手柄。
---

# pad-forge-handle-conn

## Purpose

槽位建好、驱动装好，手柄依然不生成——因为 PadForge 的引擎只驱动"被指派了输入设备的槽位"。本技能负责把输入源接上槽位，并做完映射，让它真的产出输入信号。

这是整条链路里最容易"看起来成功、实际没落盘"的一步：界面会给视觉反馈（芯片高亮、拖拽吸附），但 `PadForge.xml` 的 `DeviceSlotConfigs` 仍然是空的。

## Input

必须提供：

1. PadForge 已提权运行、有至少一个槽位（见 `pad-forge-handle-new`）
2. HIDMaestro 驱动已就绪（见 `pad-forge-install`）
3. 输入设备：实体手柄，或**键盘/鼠标**（仅 Xbox 及 Xbox 变体槽位支持键鼠；PS/Nintendo/MIDI 槽位不吃键盘）

可选：

4. 映射档案（默认用内置空白档案，先建一条 A 键映射即可打通链路）
5. 目标页面 / 游戏（用于最终验收，如 `pad-test.html`）

## Process

### Step 1 — 确认设备页能看到输入源

设备页（`Nav_Devices`）应列出：

- 键盘类条目，包括聚合项 `All Keyboards (Merged)`（`DevicePath = aggregate://keyboards`，`CapButtonCount = 256`，`CapType = 19`）
- 鼠标类条目
- 消费者控制（Consumer Control）、触控板、麦克风等

看不到就点 `Devices_Refresh` / `Devices_Pair`。聚合键盘项是最省事的输入源（不用一个一个挑键盘）。

### Step 2 — 指派（Assign）

有两条界面路径，**两条都要验落盘**：

**路径 A — 芯片开关**
设备行内的 `Devices_UsedBy_1` / `_2` / `_3` 是 TogglePattern（"使用方 1/2/3"）。点它把该设备固定给对应槽位。

**路径 B — 拖拽到侧边栏**
按设备行拖到左侧槽位卡片上。拖拽要用真实鼠标事件（`SetCursorPos` + `mouse_event 0x0002/0x0004`），25 步插值、每步 45ms，否则吸附判定会漏。

**立即验证**：

```powershell
$f = "C:\Users\<user>\Apps\PadForge\PadForge.xml"
$before = (Get-Item $f).LastWriteTime
# … 执行指派 …
Start-Sleep 2
"LastWrite 变化: $((Get-Item $f).LastWriteTime -ne $before)"
([xml](Get-Content $f -Raw)).PadForgeSettings.AppSettings.SelectSingleNode('DeviceSlotConfigs').InnerText
```

`DeviceSlotConfigs` 从空变成有内容，才算成功。**如果它还是空的，不要继续往下做映射**——先解决落盘问题（见 Notes）。

### Step 3 — 确认槽位侧栏出现输入源

切到该槽位页（`Nav_PadN`），`Pad_AddDevice` 区域应显示已连接设备的条目；`Dash_SlotStage` 里状态词 `SlotStateWord` 从"冷却"变"运行中"。引擎状态行 `EngineStatusLine` 的 `运行中：k/M` 中 k 加一。

### Step 4 — 建立至少一条映射

**没有映射的槽位不会对任何按键做出反应**，即使已经"运行中"。

- 槽位页 → `MappingsTab` / `TabController`
- 点手柄图上的 **A 键**（`PictureHint` 区域），进入监听
- 按一下要绑定的键盘键（例如 `Space` / `J`）
- 回到视图，确认该键旁出现了键帽标签
- `Section_Buttons` / `Section_Sticks` / `Section_Rumble` / `Section_Macros` 分别对应按键、摇杆、震动、宏

最省事的做法：只建 **A + 左摇杆四向** 四条映射，足够验证链路。

### Step 5 — 端到端验收（对目标页面）

浏览器有"用户手势后才暴露 gamepad"的策略细节，验收顺序很重要：

1. PadForge 保持运行，槽位"运行中"
2. 打开 `joy.cpl` → 看到设备 → 属性 → **按一下已映射的键**，确认数值动
3. 打开目标页面（如 `pad-test.html`），**先在页面上点一下（产生用户手势）**，再按键
4. 页面 `navigator.getGamepads()` 应有非 null 条目，`gamepadconnected` 应触发

`pad-test.html` 的判断逻辑（`getGamepads()` + `requestAnimationFrame` 轮询 + `gamepadconnected`）本身没问题，检测不到只可能是系统里没有真设备或槽位没运行。

### Step 6 — 自查

- [ ] `DeviceSlotConfigs` 非空
- [ ] `EngineFootLine` 的 `运行中` 分母内分子 ≥ 1
- [ ] `SlotStateWord` ≠ "冷却"
- [ ] `diagnostics.log` 的 `poll hz` > 0
- [ ] `joy.cpl` 里按键有数值变化
- [ ] 目标页面能拿到 gamepad 对象

## Output

| 产物 | 说明 |
| --- | --- |
| `PadForge.xml` 的 `DeviceSlotConfigs` 有实际条目 | 本次连接的核心证据 |
| 映射档案文件（`Profiles\*.xml`） | 含至少一条按键映射 |
| 目标页面截图 / 控制台输出 | 端到端验收证据 |

## Reference Templates

- [templates/assign-device.md](templates/assign-device.md)：指派 + 映射的分步操作卡，含别名与坐标点击细节
- [templates/verify-gamepad.ps1](templates/verify-gamepad.ps1)：从系统层验证"手柄是否真的在输出信号"
- [templates/hidmaestro-keyboard-bridge.ps1](templates/hidmaestro-keyboard-bridge.ps1)：**绕过 PadForge 的可用方案**，直连 HIDMaestro SDK，键盘 → 虚拟 Xbox 手柄（见下方"备选路线"）

## 备选路线：绕过 PadForge，直连 HIDMaestro SDK（判定不可落盘时的首选）

PadForge 的槽位指派只要不落盘（`DeviceSlotConfigs` 恒为空），界面怎么点都不会产出设备。此时不要继续在界面上试，直接调它底层的 SDK——**同一条驱动，行为完全确定**。

```powershell
Add-Type -Path "C:\Users\<user>\Apps\HIDMaestro\HIDMaestro.Core.dll"
$ctx = [HIDMaestro.HMContext]::new(); $ctx.LoadDefaultProfiles()
$pad = $ctx.CreateController($ctx.GetProfile("xbox-360-wired"), "my-debug-key")
# 提交状态：$s.Buttons / $s.Axes / $s.Hat，然后 $pad.SubmitState([ref]$s)
```

四条必须知道的实现细节（每条都是踩坑后确认的）：

1. **`CreateController` 必须提权**。普通令牌会抛 `HIDMaestro could not take its ownership claim: ... Run the program elevated.`。这是 SDK 的硬要求，无法绕过。
2. **`SubmitState` 的参数是 `in HMGamepadState`**。PowerShell 用 `$pad.SubmitState([ref]$s)` 可以，退一步 `$pad.SubmitState($s)` 也行；C# 侧写 `SubmitState(in s)`。**用 `Add-Type -TypeDefinition` 编译时若在 C# 里构造 `Dictionary` 会连报 CS0012**（缺 System.Collections / System.Private.CoreLib 引用），别在 C# 里建字典，改用 `HMGamepadStateHelpers.StandardAxes()`。
3. **摇杆轴的范围是 0~1，0.5 居中，且 Y 轴方向相反**。传 -1~1 会让摇杆在静止时被顶到角落（实测 `LX=-32768 LY=32767`）。正确换算是 `ax = 0.5 + v*0.5`、`ay = 0.5 - v*0.5`。
4. **轴字典别手写键名**。`StandardAxes($profile, lx, ly, rx, ry, lt, rt)` 会自动产出 `X/Y/Rx/Ry`（摇杆）+ `Vx/Vy`（左右扳机）。手写容易把扳机写成 `Z/Rz` 而无效。

`Hat` 枚举是 `None/North/NorthEast/East/SouthEast/South/West/NorthWest`（不是 Up/Right/Down/Left）；`HMButton` 是 Flags，用 `[Enum]::Parse` 解析名字后按位或。

浏览器侧验收要点：Chromium 启动过早时首次 `getGamepads()` 可能返回空，**刷新页面或等一次设备变更**即可；页面本身逻辑不用改。

## Examples

参见 [examples.md](examples.md)。

## Notes

- **键鼠只在 Xbox 及 Xbox 变体槽位上可用**。DualSense / Switch Pro / MIDI 槽位不吃键盘，选错类型会一直"未映射设备"。
- **界面反馈 ≠ 落盘**。本次会话中点击 `Devices_UsedBy_1` 与拖拽到侧边栏都给了视觉反馈，但 `DeviceSlotConfigs` 始终为空。所以每做一次指派都要读一次 XML。
- 拖拽的坐标必须用"窗口 rect 原点 + 相对坐标"，并且脚本要 `SetProcessDPIAware()`，否则高 DPI 下会偏移。
- 用户对反复 UAC 极敏感。**不要为了刷新状态反复 `Start-Process -Verb RunAs`**，能靠 UIA 在已有提权进程里完成就别重启。
- 浏览器侧补充：Chromium 要求页面有输入事件后才把 gamepad 暴露给 `navigator.getGamepads()`，纯后台打开页面可能一直拿到 null。这不是映射问题。
- 实体手柄接入时，同一槽位可以直接换输入源，映射档案可复用；这也意味着调试用的键鼠映射不要删，留着做回归更快。
---
name: pad-forge-handle-operation
description: 让 AI/脚本以编程方式操作 PadForge（提权窗口的 UIAutomation + 截图 + 坐标点击方法学，含控件 ID 表与已知坑）。Use when the user asks to 用 AI 操作手柄、自动点 PadForge、脚本驱动 PadForge 界面、PadForge 窗口点不到、UIA 找不到控件、提权窗口无法绑定。
---

# pad-forge-handle-operation

## Purpose

PadForge 没有 CLI、没有配置导入导出接口，所有配置都只能通过它在界面上点。本技能把"用代码去点 PadForge"这件事做成可复用的方法学：如何在提权窗口上做 UIA、控件点不动时怎么退化、截图怎么看、哪些路走不通。

适用对象不限于 PadForge：任何**以管理员运行、只能靠界面操作**的桌面程序，这套方法都能套。

## Input

必须提供：

1. PadForge 已启动（管理员权限）
2. 目标动作（点哪个按钮 / 填哪个框 / 拖到哪）
3. 一个可写目录放日志与截图（提权进程的 stdout 抓不到）

可选：

4. 是否让脚本自己拉起 PadForge（会多一次 UAC）
5. 是否需要 AX 全树 dump（调试控件 ID 时用）

## Process

### Step 1 — 认清三条硬约束

1. **跨完整性级别不可访问**：普通权限的自动化（Doubao 的 `omni_device_use` / gcu）绑定提权窗口必然失败，典型报错 `Host failed to open application in PiP`，且 `listApps` 会把正在运行的进程报成 `isRunning:false`。不要在这条路上浪费轮次。
2. **脚本必须提权**：`Start-Process -FilePath pwsh -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',$script -Verb RunAs -PassThru -Wait`。`-Wait` 可用于等结束，但**拿不到被提权进程的 stdout**，所以脚本里一切结果写文件，再读文件。
3. **UAC 是稀缺资源**：每次 `-Verb RunAs` 一个弹窗。用户拒绝时 `Start-Process` 抛"操作已被用户取消"（0x800704C7）。**看到这个错误就停手**，不要重试、不要换写法再弹一次，改为把手动步骤交付给用户。

### Step 2 — 找到窗口（PadForge 常"消失"）

PadForge 最小化时窗口会被挪到 `-25984,-25600`（尺寸 198×27）；多显示器下窗口坐标也可能是负值（如 `-1899,159`，1375×900）。

```csharp
// EnumWindows 遍历，按 pid 过滤，取面积最大的可见窗口
GetWindowThreadProcessId(h, out pid);
if (pid == targetPid && IsWindowVisible(h)) { GetWindowRect(h, out r); 记录面积 }
// 恢复：
ShowWindow(hwnd, 9);   // SW_RESTORE
SetForegroundWindow(hwnd);
```

### Step 3 — 定位控件（AutomationId 优先，Name 兜底）

```powershell
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$cond = New-Object System.Windows.Automation.PropertyCondition(
          [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $pid)
$win  = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
$aec  = New-Object System.Windows.Automation.AndCondition(
          (New-Object System.Windows.Automation.PropertyCondition(
             [System.Windows.Automation.AutomationElement]::AutomationIdProperty, 'Nav_Devices')),
          (New-Object System.Windows.Automation.PropertyCondition(
             [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
             [System.Windows.Automation.ControlType]::Button)))
$el = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $aec)
```

定位失败时 dump 全树找 ID（`TreeWalker.RawViewWalker` 递归，输出 `ControlType / AutomationId / Name / BoundingRectangle`）。**槽位数量变化后控件 ID 编号会整体偏移，每步都要重新 dump。**

### Step 4 — 按模式驱动，模式不成就退化到坐标

按优先级尝试：

| 控件性质 | 用哪个 Pattern |
| --- | --- |
| 普通按钮 | `InvokePattern` |
| 列表项 / 卡片 | `SelectionItemPattern`（`Select()`） |
| 开关 / 芯片（如 `Devices_UsedBy_1`） | `TogglePattern`（`Toggle()`） |
| 下拉框（如 `HMaestroProfileCombo`） | `ExpandCollapsePattern` + 子项 `SelectionItemPattern` |
| 可编辑框（如 `Devices_Search`、`TitleSearchBox`） | `ValuePattern.SetValue()` |

**自绘控件是坑**：`EngineFlame` 既没有 `InvokePattern` 也没有 `ClickablePoint`，只能靠截图定位后打真实鼠标事件。判据：`TryGetCurrentPattern` 全失败 且 `Current.BoundingRectangle` 为空。

坐标点击：

```powershell
Add-Type @"
using System;using System.Runtime.InteropServices;
public class M{
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint d,int e);
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[M]::SetProcessDPIAware() | Out-Null      # 必须，否则高 DPI 偏移
[M]::SetCursorPos($absX, $absY) | Out-Null
[M]::mouse_event(0x0002,0,0,0,0); Start-Sleep -Milliseconds 60
[M]::mouse_event(0x0004,0,0,0,0)
```

- `$absX = $rect.Left + $relX`，`$absY = $rect.Top + $relY`
- 拖拽：按下后 25 步插值 + 每步 `mouse_event(0x0001)` + `Start-Sleep -Milliseconds 45`，再松开
- 每次点击后 `Start-Sleep -Milliseconds 300` 再读出下一个控件，界面动画没走完会点空

### Step 5 — 截图作为唯一可靠的眼睛

提权进程里截屏：

1. `SetProcessDPIAware()`
2. `GetWindowRect` 取窗口矩形
3. `Graphics.CopyFromScreen(rect.Left, rect.Top, 0, 0, size)`
4. 存 PNG 到临时目录，用 Read 工具看图

截图是判断"点没点中""页面切过去没有"的唯一手段，尤其自绘控件。建议每完成一个 Page 级动作截一张，命名带序号。

### Step 6 — 自查

- [ ] 脚本以管理员运行，且日志落在文件里（有 `admin=True` 证据行）
- [ ] 点击前已 `ShowWindow(h,9)` 还原窗口并 `SetForegroundWindow`
- [ ] 每个动作后读一次目标状态（XML / 截图），不是"点完就算完"
- [ ] 出现"操作已被用户取消"时已停手，改为交付手动步骤
- [ ] 没有反复重启提权进程

## Output

| 产物 | 说明 |
| --- | --- |
| 提权操作脚本 | 可重跑的 `.ps1`，日志写文件 |
| 截图序列 | 每步一张，作为验收证据 |
| AX dump 文本 | 控件 ID 参考表 |

## Reference Templates

- [templates/pf-uia.ps1](templates/pf-uia.ps1)：提权 UIA 骨架（找窗口 → 还原 → 按 ID 点控件 → 截图 → 写日志），可直接改成具体动作
- [templates/control-ids.md](templates/control-ids.md)：PadForge 控件 ID 速查表

## Examples

参见 [examples.md](examples.md)。

## Notes

- **提权脚本的错误捕获要写进日志**：`try/catch` 里把 `$_.Exception.ToString()` 追加到日志文件，否则失败时什么都看不到。
- `-Verb RunAs` 失败码 `0x800704C7` = 用户取消，不是脚本 bug。
- UIA 遍历整个树很慢（PadForge 树很大）。先用 `FindFirst` + `AndCondition` 精准命中；只在调试期做全树 dump。
- 有些控件点击后需要**等动画**（页面切换约 300~600ms），太快点下一处会点到旧布局的坐标。
- 不建议把"重启 PadForge"当作刷新手段：每次重启都要一次 UAC，且配置可能被覆写。
- 想彻底绕开 UI 的思路（供参考，非本技能流程）：直接用 HIDMaestroTest 创建虚拟手柄，不走 PadForge 的槽位/映射体系；代价是没有重映射能力。
---
name: pad-forge-handle-new
description: 在 PadForge 里新建一个控制器槽位（虚拟手柄），选类型、配 HIDMaestro 档位、启用并验收它真的出现在系统里。Use when the user asks to 新建虚拟手柄、加一个手柄槽位、PadForge 加手柄、要一个虚拟 Xbox/DualSense/Switch 手柄、槽位卡在冷却不动。
---

# pad-forge-handle-new

## Purpose

PadForge 的模型是"槽位（Slot）先行"：先有一个槽位并选好设备类型，再往里塞输入设备。本技能负责前半截——把槽位建出来、让引擎认它、并验证它真的在 Windows 里生成了一个手柄设备。

槽位建好了但没指派输入设备，它是不会运行的（状态"冷却"、`运行中：0/N`）。这一步的验收分界必须说清楚：**"槽位存在"和"手柄已创建"是两件事**，指派在 `pad-forge-handle-conn`。

## Input

必须提供：

1. 已安装且已提权运行的 PadForge（见 `pad-forge-install`）
2. 想要的设备类型（Xbox / DualSense / Switch Pro / Extended 键盘鼠标 / MIDI）

可选：

3. 是否顺带建映射档案（默认不建，用内置空白档案）
4. 槽位序号（默认取第一个空槽）

## Process

### Step 1 — 前置检查（不做这步后面全是白工）

- `pnputil /enum-drivers | findstr hidmaestro` 必须有输出，签名者 `HIDMaestroTestCert`
- PadForge 必须是管理员运行的进程，自动化脚本也必须提权，否则 UIPI 会拦掉所有点击
- 读 `PadForge.xml` 里的 `SlotCreated` / `SlotEnabled` 字符串（每个字符代表一个槽位：`truetruefalse` + `true`×13 表示前两槽启用、第三槽存在但停用），确认现有布局

### Step 2 — 选槽位并新建

界面上：左侧栏 `Nav_AddController`（"新增控制器"）→ 选类型卡片 → 弹窗确认。

自动化时：

1. `EnumWindows` 找该 PID 的最大可见窗口（PadForge 常被最小化到 `-25984,-25600`，需 `ShowWindow(h, 9)` 还原）；窗口可能在负坐标（多显示器）
2. UIA 根节点按 `ProcessId` 定位，按 `AutomationId` 找 `Nav_AddController`，尝试 `InvokePattern`；没有则用"窗口相对坐标 + rect 原点"点击
3. 类型选择走 ListItem + `SelectionItemPattern`
4. 弹窗里找确认按钮（`Name` 含"创建"/"添加"/"Create"），点完**重新 dump 一次 AX 树**，因为槽位数量变了控件 ID 也会变（`Nav_Pad1..3` → `Nav_Pad1..4`）

详细控件 ID 表与点击方法见 `pad-forge-handle-operation`。

### Step 3 — 选类型并配档位

建槽位后进该槽位详情页：

- `Nav_SlotTypeChip` / `Dash_SlotTypeChip` 选类型
- Xbox 系槽位会露出 `HMaestroProfileCombo`（HIDMaestro 档位下拉），选对应 profile：
  - `xbox-360-wired`（最兼容，老游戏/DirectInput 都认）
  - `xbox-series-xs`（XInput 新特性）
  - `dualsense` / `switch-pro` 按槽位类型
- 改 Windows 认设备的名字在 Settings > Hardware > Rename（`Settings_Group_Hardware`）

### Step 4 — 启用槽位

- 槽位页 `Nav_SlotPower` / `Dash_SlotPower`（电源开关）
- 期望：`SlotEnabled` 里该位变 true；引擎状态行 `EngineStatusLine` 从"空闲"变"运行中：1/N"
- 若状态词 `SlotStateWord` 是"冷却"——说明驱动没就绪或没指派输入，**不是槽位没建成**

### Step 5 — 验收（三条，必须全过）

```powershell
# 1) 配置落盘
([xml](Get-Content "C:\Users\<user>\Apps\PadForge\PadForge.xml" -Raw)).PadForgeSettings.AppSettings.SlotCreated
# 2) 系统里出现设备
Get-PnpDevice -PresentOnly | Where-Object FriendlyName -match 'Xbox|DualSense|Switch Pro'
# 3) 引擎在轮询
Get-Content "C:\Users\<user>\Apps\PadForge\diagnostics.log" -Tail 5   # poll hz 不应长期为 0
```

注意：**关闭 PadForge 后虚拟设备会消失**，这是正常设计。验收时程序必须开着。

### Step 6 — 自查

- [ ] `SlotCreated` 对应位为 true，`SlotEnabled` 对应位为 true
- [ ] 引擎状态行显示 `运行中：N/M`，N ≥ 1
- [ ] `diagnostics.log` 心跳里 `poll hz` 不为 0
- [ ] `Get-PnpDevice` 看到目标设备（程序运行期间）
- [ ] 没有留下停用但占位的僵尸槽位（要删走 `Nav_DeleteSlot`）

## Output

| 产物 | 说明 |
| --- | --- |
| `PadForge.xml` 的 `SlotCreated` / `SlotEnabled` / `SlotProfileIds` | 槽位结构，必须落盘才算成功 |
| 系统中一个新的虚拟手柄设备 | 程序运行期间存在 |
| 槽位详情页截图（自动化时） | 验收证据 |

## Reference Templates

- [templates/slot-checklist.md](templates/slot-checklist.md)：新建槽位逐项打勾清单，含每步失败时该看哪里

## Examples

参见 [examples.md](examples.md)。

## Notes

- **别把"冷却"当失败**：它是"槽位存在但未运行"的统称，成因有三种（驱动缺失 / 未指派输入 / 未启用），要分开查。
- 槽位数增加后自动化脚本里的 `Nav_PadN` 编号会整体变化，**每一步都要重新读树**，不能沿用上一步的 ID。
- 新建槽位会弹 UAC 吗？不会——但**如果你是用 `Start-Process -Verb RunAs` 重新拉起 PadForge 来"刷新状态"，那就又要 UAC**。用户对反复弹 UAC 很敏感，能一次做完就别重启程序。
- `SlotProfileIds` 是一串连写值（如 `xbox-series-xs-btdualsense-compositeswitch-pro`），没有分隔符，解析时按已知 profile 名做前缀匹配。
- 建了哨兵槽位却不指派，等于白占一个位；测试完记得 `Nav_DeleteSlot` 清掉。
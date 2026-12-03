# PadForge 控件 ID 速查表

> 来源：对 PadForge 6.0.x 主窗口做 UIA 全树 dump 后人工核对。
> **控件编号会随槽位数量变化**（`Nav_Pad1..3` → `Nav_Pad1..4`），每次槽位增删后必须重新 dump，不要把本表当权威。

## 主导航（左侧栏）

| AutomationId | 类型 | 说明 |
| --- | --- | --- |
| `Nav_Dashboard` | Button | 首页 / 仪表盘 |
| `Nav_Devices` | Button | 设备页（列出所有 HID 输入源） |
| `Nav_Profiles` | Button | 映射档案页 |
| `Nav_Pad1` … `Nav_PadN` | Button | 各控制器槽位 |
| `Nav_AddController` | Button | 新增控制器（新建槽位入口） |
| `Nav_Settings` | Button | 设置 |
| `Nav_About` | Button | 关于 |

## 槽位页通用控件

| AutomationId | 类型 | 模式 | 说明 |
| --- | --- | --- | --- |
| `Nav_SlotPower` / `Dash_SlotPower` | Button | Invoke/Toggle | 槽位电源（启用/停用） |
| `Nav_SlotTypeChip` / `Dash_SlotTypeChip` | Button | Invoke | 切换设备类型 |
| `Nav_DeleteSlot` / `Dash_DeleteSlot` | Button | Invoke | 删除槽位 |
| `Dash_SlotStage` | Pane | — | 槽位可视化舞台 |
| `SlotStateWord` | Text | — | 状态词：冷却 / 运行中 / 已停用 |
| `Pad_AddDevice` | Button | Invoke | 给该槽位添加输入设备 |
| `Pad_SlotPower` | Button | Invoke/Toggle | 槽位页版电源 |
| `Pad_More` | Button | Invoke | 更多菜单 |

## 引擎状态（自绘控件，需坐标点击）

| AutomationId | 类型 | 说明 |
| --- | --- | --- |
| `EngineFlame` | **自绘** | 引擎开关火苗图标。**无 InvokePattern、无 ClickablePoint、BoundingRectangle 可能为空** → 只能截图定位后打真实鼠标 |
| `EngineStatusLine` | Text | 例：`运行中：0/3` |
| `EngineFootLine` | Text | 例：`空闲` |
| `EngineDevices` | Text | 已识别设备数 |

## 设备页

| AutomationId | 类型 | 模式 | 说明 |
| --- | --- | --- | --- |
| `Devices_Search` | Edit | Value | 设备搜索框 |
| `Devices_Refresh` | Button | Invoke | 刷新设备列表 |
| `Devices_Pair` | Button | Invoke | 配对新设备 |
| `Devices_UsedBy_1` / `_2` / `_3` | Toggle | Toggle | "使用方 N" 芯片，把设备固定给第 N 个槽位 |
| `Devices_UsedBy_New` | Toggle | Toggle | 使用方（新建） |
| `Devices_RemoveRow` | Button | Invoke | 移除该设备行 |
| `Devices_Filter_*` | Button | Invoke | 设备类型过滤器 |

设备条目示例：

```
InstanceName = All Keyboards (Merged)
DevicePath   = aggregate://keyboards
CapButtonCount = 256
CapType      = 19
```

## 映射页

| AutomationId | 类型 | 说明 |
| --- | --- | --- |
| `MappingsTab` | TabItem | 映射标签页 |
| `TabController` | TabItem | 控制器视图 |
| `PictureHint` | Pane | 手柄示意图层，点图上的按键进入"等待输入" |
| `Section_Buttons` | Group | 按键映射区 |
| `Section_Sticks` | Group | 摇杆区（含死区） |
| `Section_Rumble` | Group | 震动区 |
| `Section_Macros` | Group | 宏区 |
| `HMaestroProfileCombo` | ComboBox | HIDMaestro 档位下拉（ExpandCollapse + 子项 SelectionItem） |

档位取值：`xbox-360-wired`、`xbox-series-xs`、`dualsense`、`switch-pro`（随版本可能增减，以下拉实际内容为准）

## 设置页

| AutomationId | 类型 | 说明 |
| --- | --- | --- |
| `Settings_Group_General` | Group | 通用 |
| `Settings_Group_Input` | Group | 输入 |
| `Settings_Group_Hardware` | Group | 硬件（改设备名在这里） |
| `Settings_Group_Drivers` | Group | 驱动管理（HIDMaestro / HidHide / ViGEmBus 状态与卸载） |
| `Settings_Group_Data` | Group | 数据与隐私（**保留诊断日志**开关在这里） |

## 标题栏

| AutomationId | 说明 |
| --- | --- |
| `TitleBarMinimizeButton` | 最小化（最小化后窗口跑到 -25984,-25600） |
| `TitleSearchBox` | 全局搜索 |
| `TitleBarCloseButton` | 关闭（会停引擎并移除虚拟设备） |

## 已知行为坑

1. `EngineFlame` 是唯一必须用坐标的控件。它的位置随 `EngineStatusLine` 文本长度浮动，**先截图再定坐标**。
2. `Devices_UsedBy_N` 是 Toggle 而非 Button，用 `InvokePattern` 会抛异常；但它 Toggle 后**不一定落盘**（见 `pad-forge-handle-conn`）。
3. 槽位页与首页各有一套同义控件（`Nav_SlotPower` vs `Dash_SlotPower`），点哪一个取决于当前在哪个页面。
4. 页面切换动画约 300~600ms，切完立刻点下一处会点到旧布局坐标。
5. 关闭主窗口 = 停引擎 + 移除所有虚拟设备，等同一次完整重启。
# pad-forge-handle-new 示例

## 示例：给三槽位的 PadForge 新建第 4 个 Xbox 槽位

### 原材料（Input）

1. **已完成产出文件 / 现场状态**：
   - `PadForge.xml`：`SlotCreated = truetruetrue + false×13`、`SlotEnabled = truetruetruefalse + true×13`、`SlotProfileIds = xbox-series-xs-btdualsense-compositeswitch-pro`
   - 即：已有 3 个槽位（Xbox Series X|S / DualSense / Switch Pro），第 3 个 `SlotEnabled` 为 false
   - 引擎状态行：`空闲、运行中：0/3`
2. **会话上下文**：驱动修好后槽位仍全部"冷却"，用户要求"新建一个能用的手柄"。
3. **目标技能名**：`pad-forge-handle-new`

### 反推过程

1. **收集原材料**：`SlotCreated` / `SlotEnabled` 字符串的编码规则、`Nav_AddController` 的控件 ID、`HMaestroProfileCombo` 的档位名、引擎状态行的三种文案。
2. **抽象通用流程**：前置驱动检查 → 读现状 → 新建 → 配类型档位 → 启用 → 三条验收。
3. **设计技能结构**：SKILL.md + 一份可打印的打勾清单（因为本任务失败点全在"以为成功了"）。
4. **编写 SKILL.md**：核心是把"槽位存在"与"手柄已创建"切开，否则用户会一直以为自己已经建好了手柄。
5. **编写 examples.md**：用真实 XML 字段值说明多字符编码怎么读。
6. **抽取模板**：`slot-checklist.md` 带"失败看哪里"列，直接把排障路径固化进流程。
7. **自查**：确认清单里没有"重启 PadForge"这种会额外弹 UAC 的建议。

### 产出（Output）

```
C:\Users\viaco\Doubao\skills\pad-forge-handle-new\
├── SKILL.md
├── examples.md
└── templates\
    └── slot-checklist.md
```

### 关键设计点

- **布尔串编码**：`SlotCreated` / `SlotEnabled` 是**每个槽位一个字符**的连写串，`truetruetrue` + `false`×13 表示共 16 个槽位容量、前 3 个已建。`truetruefalse` 则表示第 3 个已建但未启用。技能必须把这层讲透，否则会误判"槽位全建好了"。
- **验收要分系统层**：只看界面永远无法确认设备真的存在，所以第 5 步强制 `Get-PnpDevice` + `joy.cpl`。
- **删槽位是必需步骤**：实验性槽位不删会一直占据容量并污染 `SlotEnabled` 串。
- **UAC 是稀缺资源**：本会话中用户因反复 UAC 而不耐烦并取消了提权，所以流程里明确写了"不要为了刷新状态重启程序"。

### 现场证据（本次会话实测）

```
EngineFootLine: 空闲   |   运行中：0/3
SlotStateWord:  冷却
Devices_UsedBy_1: 未映射设备
diagnostics.log: HEARTBEAT poll hz=0 idle=1 cycle=0ms
PadForge.xml:    DeviceSlotConfigs = （空）
```

这五行合起来就是"槽位建了、驱动也装了、但没有任何输入设备被指派"，正是 `pad-forge-handle-conn` 要解决的起点。
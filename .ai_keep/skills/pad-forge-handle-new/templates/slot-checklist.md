# 新建 PadForge 控制器槽位 · 打勾清单

> 复制这份清单，边做边勾。任一项打不了勾，就看"失败看哪里"，别跳到下一步。

## 0. 前置（缺一项后面全白做）

- [ ] PadForge 进程存在且 `Responding=True`
- [ ] PadForge 以**管理员**身份运行（任务管理器"提升"列显示"是"）
- [ ] `pnputil /enum-drivers` 含 `hidmaestro.inf`，Signer 为 `HIDMaestroTestCert`
      → 失败看：`pad-forge-install` Step 5
- [ ] 自动化脚本本身也是提权运行的
      → 失败看：`pad-forge-handle-operation` "为什么必须提权"

## 1. 读现状

- [ ] 已读 `PadForge.xml` 的 `SlotCreated` / `SlotEnabled` / `SlotProfileIds`
- [ ] 已知当前槽位总数 N 与每个槽位的类型
- [ ] 已 dump 一次 UIA 树，记录 `Nav_Pad1..N` 与 `Nav_AddController` 是否可见

## 2. 新建

- [ ] 点击 `Nav_AddController`（先试 InvokePattern，失败退化为相对坐标点击）
- [ ] 类型卡片用 ListItem + SelectionItemPattern 选中
- [ ] 弹窗确认按钮已点
- [ ] **重新 dump UIA 树**，确认槽位数 N+1、`Nav_Pad{N+1}` 出现
      → 失败看：是否点了"取消"；是否有模态遮罩未关

## 3. 配类型与档位

- [ ] `Nav_SlotTypeChip` / `Dash_SlotTypeChip` 已设为目标类型
- [ ] `HMaestroProfileCombo` 已选对应 profile（如 `xbox-360-wired`）
- [ ] 设备名在 Settings > Hardware 里已改（可选）
- [ ] 保存后 `PadForge.xml` 的 `SlotProfileIds` 末段已包含新 profile 片段
      → 失败看：`LastWriteTime` 是否变化；无变化说明 UI 改动没落盘

## 4. 启用

- [ ] `Nav_SlotPower` / `Dash_SlotPower` 已打开
- [ ] `SlotEnabled` 对应位为 `true`
- [ ] `EngineStatusLine` 显示 `运行中：k/M` 且 k ≥ 1
- [ ] `SlotStateWord` 不是"冷却"（若仍是，见下方判读）

## 5. 系统级验收

- [ ] `Get-PnpDevice -PresentOnly` 出现目标设备，状态 `OK`
- [ ] `diagnostics.log` 末尾 `poll hz` 不为 0（非 `idle=1`）
- [ ] 用 `joy.cpl`（Win+R 输入）能看到设备并点开属性
- [ ] 关掉 PadForge 后设备消失（证明是虚拟设备，属正常）

## 判读：状态还是"冷却"怎么办

| 伴随现象 | 真实原因 | 去哪一步 |
| --- | --- | --- |
| Settings>Drivers 里 HIDMaestro 显示未安装 | 驱动没进驱动存储 | `pad-forge-install` Step 5 |
| `DeviceSlotConfigs` 为空、设备页显示"未映射设备" | 没指派输入设备 | `pad-forge-handle-conn` |
| `SlotEnabled` 该位为 false | 电源没开 | 本清单第 4 步 |
| `poll hz=0 idle=1 cycle=0ms` 一直不变 | 引擎空转，没有任何在线设备被指派 | `pad-forge-handle-conn` |

## 收尾

- [ ] 无用槽位已 `Nav_DeleteSlot` 删除
- [ ] `diagnostics.log` 若开启过诊断，测试完记得关（`Settings_Group_Data`）
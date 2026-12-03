# pad-forge-handle-conn 示例

## 示例：把聚合键盘指派给 Xbox #1 槽位，让 pad-test.html 能检测到

### 原材料（Input）

1. **现场状态**：
   - 设备页识别到 9 台设备：6 个键盘（含 `All Keyboards (Merged)`）、鼠标、消费者控制、麦克风、触控板
   - `All Keyboards (Merged)`：`DevicePath = aggregate://keyboards`、`CapButtonCount = 256`、`CapType = 19`
   - 槽位：`Devices_UsedBy_1` 显示"未映射设备"；`SlotStateWord = 冷却`；`EngineFootLine = 空闲 | 运行中：0/3`
   - `PadForge.xml`：`DeviceSlotConfigs = （空）`
2. **会话上下文**：驱动已修好（HIDMaestro 2.4.2 已进驱动存储），但槽位依然不生成设备；用户目标是让 `pad-test.html` 检测到手柄。
3. **目标技能名**：`pad-forge-handle-conn`

### 反推过程

1. **收集原材料**：设备页条目结构、`Devices_UsedBy_N` 的 TogglePattern 行为、拖拽的鼠标事件序列、`DeviceSlotConfigs` 空值这一铁证。
2. **抽象通用流程**：找输入源 → 指派（两条路径）→ 落盘验证 → 建最小映射 → 三级验收。
3. **设计技能结构**：SKILL.md 强调"界面反馈 ≠ 落盘"；模板给操作卡（含坐标细节）+ 一个系统层验证脚本。
4. **编写 SKILL.md**：把"槽位不缺、缺的是指派 + 映射"这个因果讲清，并限定键鼠只支持 Xbox 系槽位。
5. **编写 examples.md**：用本次真实失败（点了没落盘）作为主案例。
6. **抽取模板**：`assign-device.md` 操作卡 + `verify-gamepad.ps1` 四段式验证。
7. **自查**：确认没有建议用户反复提权重启（用户已因 UAC 取消过一次）。

### 产出（Output）

```
C:\Users\viaco\Doubao\skills\pad-forge-handle-conn\
├── SKILL.md
├── examples.md
└── templates\
    ├── assign-device.md
    └── verify-gamepad.ps1
```

### 关键设计点

- **"落盘验证"是本技能的灵魂**：本次会话最有价值的教训是——PadForge 的 UI 对点击和拖拽都给了正向反馈（芯片变色、拖拽高亮吸附），但 `DeviceSlotConfigs` 一直为空。所以技能强制每做一次指派就读一次 XML，用 `LastWriteTime` + 节点内容双判据。
- **槽位类型决定可用输入**：键鼠只能喂 Xbox 及 Xbox 变体槽位。这是最容易搞错、也最难从界面看出来的限制。
- **映射是隐藏门槛**：很多人以为"运行中"就等于能用，实际没有映射时引擎对按键完全无响应。
- **验收要跨三层**：配置层（XML）→ 系统层（`joy.cpl` / PnP）→ 页面层（`getGamepads()`）。只验一层会得到互相矛盾的结论。
- **浏览器手势策略**：`pad-test.html` 逻辑没问题，但 Chromium 需先有用户手势才把 gamepad 暴露给页面；这一条写进 Notes 避免把它误判为映射失败。

### 真实对话里出现过的无效尝试

| 尝试 | 结果 |
| --- | --- |
| 点 `Devices_UsedBy_1` 开关 | 芯片高亮，`DeviceSlotConfigs` 仍空 |
| 把设备拖到侧边栏槽位卡片 | 有吸附高亮，`DeviceSlotConfigs` 仍空 |
| 用 `omni_device_use` / gcu 操作窗口 | 报 `Host failed to open application in PiP`，`listApps` 返回 `isRunning:false`（提权窗口跨完整性级别不可绑） |

这三条都写进了技能的排除项，下次不要重复。
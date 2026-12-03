# pad-forge-handle-operation 示例

## 示例：用提权脚本去点 PadForge 的界面

### 原材料（Input）

1. **已完成产出文件（会话中逐步写成的临时脚本）**：
   - `C:\Users\<user>\AppData\Local\Temp\pf_invoke.ps1`（找窗口 → UIA 按 ID/Name 触发 → 截图 + AX dump）
   - `pf_ctl.ps1`（窗口相对坐标点击 + 截图）
   - `pf_drag.ps1`（真实鼠标拖拽，25 步插值）
   - `pf_shot.ps1`、`pf_assign.ps1`、`pf_diag.ps1`、`pf_restart.ps1`、`hm_emu.ps1`、`pf_hm2.ps1`
2. **会话上下文**：PadForge 以管理员运行，Doubao 的 `omni_device_use` 绑不上（`Host failed to open application in PiP`），只能自建提权 UIA 脚本驱动界面。
3. **目标技能名**：`pad-forge-handle-operation`

### 反推过程

1. **收集原材料**：所有踩过的坑（窗口最小化坐标、负坐标多屏、Toggle 模式、自绘控件、stdout 抓不到、UAC 取消错误码）。
2. **抽象通用流程**：三条硬约束 → 找窗口 → 定位控件 → 按模式驱动 → 坐标退化 → 截图验收。
3. **设计技能结构**：SKILL.md 讲方法学（可迁移到任何提权桌面程序）+ 一个可执行骨架 + 一张控件 ID 表。
4. **编写 SKILL.md**：把"为什么必须提权""为什么 stdout 抓不到""为什么看到 0x800704C7 要停手"这三件事写成硬约束。
5. **编写 examples.md**：用本次真实报错与真实坐标作为案例。
6. **抽取模板**：`pf-uia.ps1`（dump/click/type/shot 四合一）、`control-ids.md`。
7. **自查**：确认没有引入需要第三方模块的依赖（全部走 `Add-Type` + 内置 UIAutomation）。

### 产出（Output）

```
C:\Users\viaco\Doubao\skills\pad-forge-handle-operation\
├── SKILL.md
├── examples.md
└── templates\
    ├── pf-uia.ps1
    └── control-ids.md
```

### 关键设计点

- **把"失败模式"当第一等公民**：这个技能的价值不在"能点"，而在"知道哪些点不动、为什么、下一步去查什么"。所以每条硬约束后面都挂了具体报错文本。
- **模式优先级链**：Invoke → SelectionItem → Toggle → 坐标。这个顺序是从真实控件行为倒推的（芯片是 Toggle、卡片是 ListItem、按钮是 Button）。
- **窗口还原必做**：PadForge 最小化时不报错，只是所有坐标都算到屏幕外，表现为"点了没反应"。
- **DPIAware 必做**：不做的话 125%/150% 缩放下坐标会系统性偏移，且偏移量随机，极难排查。
- **日志走文件**：`Start-Process -Wait` 拿不到被提权进程的 stdout，这是 PowerShell 的固有行为，不是本次特有。

### 真实报错样本

```
# gcu / omni_device_use 绑定提权窗口
Host failed to open application in PiP
listApps → isRunning: false   （进程明明在跑）

# Start-Process -Verb RunAs 被用户取消
Start-Process : 操作已被用户取消。 (0x800704C7)

# 窗口被最小化后的坐标
hwnd rect = -25984,-25600 198x27
# 多显示器下的正常窗口
hwnd rect = -1899,159 1375x900
```

### 可迁移性

同一套骨架在下列场景直接可用（换掉 `Get-Process PadForge` 的进程名即可）：

- 任何以管理员运行的 Electron/.NET 桌面程序
- 需要真实鼠标事件的游戏启动器、安装器
- 只提供 GUI 没有 CLI 的老式行业软件
# pad-forge-install 示例

## 示例：给一台无实体手柄的 Win11 x64 开发机装 PadForge

### 原材料（Input）

1. **已完成产出文件**：
   - `C:\Users\viaco\Apps\PadForge\PadForge.exe`（v6.0.1，单文件 306MB）
   - `C:\Users\viaco\Apps\PadForge\PadForge.xml`
   - 桌面 / 开始菜单 `PadForge.lnk`
2. **当前会话上下文**：用户要求装一个能替代实体手柄的调试工具，指定 PadForge；装完发现槽位一直"冷却"、`运行中：0/3`、界面显示"未映射设备"，排查后定位到驱动问题。
3. **目标技能名**：`pad-forge-install`

### 反推过程

1. **收集原材料**：官方 release 信息、安装路径、快捷方式、健康检查输出、`pnputil` 报错原文。
2. **抽象通用流程**：确认架构 → 拉 GitHub 最新 release → WebClient 重试下载 → 解压 → 建快捷方式 → 提权启动 → **三维驱动体检** → 失败则用官方独立包自签名补装。
3. **设计技能结构**：SKILL.md（含判读表与补救步骤）+ install / verify 两个脚本模板 + examples。
4. **编写 SKILL.md**：重点写了"三处都要查"的驱动体检和判读表，因为这是唯一会静默失败的点。
5. **编写 examples.md**：用本次真实报错作为案例。
6. **抽取模板**：`install-padforge.ps1`（带重试与架构判断）、`verify-health.ps1`（提权体检，输出到文件）。
7. **自查**：确认没有把"关 Secure Boot""开 testsigning"这类危险动作写进流程。

### 产出（Output）

```
C:\Users\viaco\Doubao\skills\pad-forge-install\
├── SKILL.md
├── examples.md
└── templates/
    ├── install-padforge.ps1
    └── verify-health.ps1
```

### 关键设计点

- **PadForge 装不上 ≠ PadForge 的问题**：程序本体是绿色单文件，几乎不会失败；失败总在它内嵌的 HIDMaestro 驱动。所以技能把 80% 篇幅给了驱动体检与补救。
- **失败是静默的**：驱动装不上时界面只显示"冷却"、日志（未开诊断时）为空。因此必须主动查驱动存储与暂存目录，不能只看界面。
- **判据要唯一**：`pnputil /enum-drivers` 里有没有 `hidmaestro.inf`，这是唯一的硬指标；`Get-PnpDevice` 只是结果，暂存目录只是痕迹。
- **补救路径要安全**：HIDMaestro 的自签名安装（`HIDMaestroTestCert`）是官方设计，不需要关安全启动。技能里明确禁止了那些破坏性做法。
- **明确劝退 XOutput**：本次会话中用户顺带要求装 XOutput，实测它不支持键鼠输入，对"无实体手柄调试"这个场景毫无价值，写进 Notes 避免下次重复踩。

### 真实报错原文（判读依据）

```
正在添加驱动程序包:  hidmaestro.inf
无法添加驱动程序包: 第三方 INF 不包含数字签名信息。
驱动程序包总数:  1
已添加驱动程序包数:  0
```

暂存目录实况（缺 `.cat`）：

```
C:\Program Files\HIDMaestro\Staging\2.3.0-d0b684ce4bacd57d\driver\hidmaestro.inf      4941
C:\Program Files\HIDMaestro\Staging\2.3.0-d0b684ce4bacd57d\driver\hidmaestro_xusb.inf 5333
C:\Program Files\HIDMaestro\Staging\2.3.0-d0b684ce4bacd57d\driver\HIDMaestro.dll     133120
C:\Program Files\HIDMaestro\Staging\2.3.0-d0b684ce4bacd57d\driver\HMXInput.dll       120320
（没有 .cat）
```

补救成功后：

```
Original Name: hidmaestro.inf      Driver Version: 11/30/2026 2.4.2.1815
Signer Name:   HIDMaestroTestCert  Class: HIDClass
设备: Xbox 360 Controller for Windows（HIDClass + System，状态 OK）
```
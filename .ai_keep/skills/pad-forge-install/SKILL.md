---
name: pad-forge-install
description: 在 Windows 上安装、修复和验收 PadForge 及它依赖的 HIDMaestro 虚拟手柄驱动（含驱动装了半截、pnputil 报"INF 不包含数字签名信息"的自签名补救）。Use when the user asks to 装 PadForge、PadForge 装不上、虚拟手柄驱动装不上、PadForge 创建不了虚拟控制器、HIDMaestro 未安装。
---

# pad-forge-install

## Purpose

把 PadForge（虚拟手柄 / 手柄重映射）装到 Windows 机器上，并确保它能真的创建虚拟手柄设备。PadForge 是绿色单文件程序，装它本身不复杂；**真正的失败点几乎总在它内嵌的 HIDMaestro 驱动**——驱动没进 Windows 驱动存储，程序就会静默地把槽位卡在"冷却"状态，一点报错都不给。

## Input

必须提供：

1. 目标机器（Windows 10/11 x64 或 ARM64），且能提权
2. 安装目录（默认 `C:\Users\<user>\Apps\PadForge`）

可选提供：

3. 指定版本（默认取 GitHub 最新 release）
4. 是否需要桌面 / 开始菜单快捷方式
5. 是否同时安装 XOutput（默认不装，见 Notes）

## Process

### Step 1 — 确认架构与运行时

```powershell
$env:PROCESSOR_ARCHITECTURE; (Get-CimInstance Win32_OperatingSystem).Caption; (Get-CimInstance Win32_OperatingSystem).Version
```

- AMD64 → 取 `PadForge-v<ver>-win-x64.zip`
- ARMV8 / ARM64 → 取 `-win-arm64.zip`
- PadForge 自带 .NET 运行时，不需要另装

### Step 2 — 下载官方 release（不要用第三方站点）

```powershell
$r = Invoke-RestMethod "https://api.github.com/repos/hifihedgehog/PadForge/releases/latest" -Headers @{"User-Agent"="Mozilla/5.0"}
$r.tag_name; $r.assets | Select-Object name, size, browser_download_url
```

- 官方仓库：`hifihedgehog/PadForge`
- zip 里只有一个 `PadForge.exe`（约 300MB，单文件绿色版）
- 用 `System.Net.WebClient.DownloadFile` 而不是 `Invoke-WebRequest`，大文件更稳；失败重试 3~4 次
- 完整脚本见 [templates/install-padforge.ps1](templates/install-padforge.ps1)

### Step 3 — 解压、建快捷方式、启动

- `Expand-Archive` 到 `C:\Users\<user>\Apps\PadForge`
- 用 `WScript.Shell` 建桌面 + 开始菜单 `.lnk`
- **PadForge 必须管理员运行**：`Start-Process -Verb RunAs`，每次启动一个 UAC
- exe 无数字签名（开源项目），SmartScreen 可能拦一次
- 启动后确认 `Get-Process PadForge` 存在且 `Responding=True`

### Step 4 — 诊断驱动是否真的装上了（关键）

三处都要查，缺一不可：

```powershell
# 1) 驱动存储（最权威）
pnputil /enum-drivers | Select-String "hidmaestro" -Context 0,3
# 2) 系统中是否有虚拟手柄设备
Get-PnpDevice -PresentOnly | Where-Object { $_.FriendlyName -match 'Xbox 360|HIDMaestro' }
# 3) 残留的暂存目录（说明装到一半）
Get-ChildItem "C:\Program Files\HIDMaestro" -Recurse -Force
```

判读：

| 现象 | 含义 |
| --- | --- |
| 驱动存储有 `hidmaestro.inf`，Signer 是 `HIDMaestroTestCert` | 正常，驱动可用 |
| `C:\Program Files\HIDMaestro\Staging\<ver>\driver` 只有 inf + dll，**没有 .cat** | PadForge 自签名那步没跑完 |
| `pnputil /add-driver ...\hidmaestro.inf` 报"第三方 INF 不包含数字签名信息" | 就是缺签名目录，Secure Boot 一开必拒 |
| 界面槽位一直显示"冷却"、`运行中：0/N`、Settings>Drivers 里 HIDMaestro 显示"未安装" | 驱动没进驱动存储 |

### Step 5 — 驱动装不上时的补救（官方独立包自签名）

不要关 Secure Boot、不要开 testsigning。HIDMaestro 的设计是**安装时自建本地受信任证书就地签名**（`HIDMaestroTestCert`），官方独立包能完成这套动作。

```powershell
# 1) 取官方包（PadForge 内置的是 2.3.0，独立包更新到 2.4.x，新版本不会被降级）
$r = Invoke-RestMethod "https://api.github.com/repos/hifihedgehog/HIDMaestro/releases/latest" -Headers @{"User-Agent"="Mozilla/5.0"}
$r.assets | Select-Object name, browser_download_url

# 2) 解压到 C:\Users\<user>\Apps\HIDMaestro

# 3) 依赖 .NET 10 桌面运行时（测试工具是 net10 目标，没有会直接退出并提示缺框架）
winget install --id Microsoft.DotNet.DesktopRuntime.10 --accept-source-agreements --accept-package-agreements

# 4) 提权执行，触发 InstallDriver() 并持有一个虚拟手柄
& "C:\Users\<user>\Apps\HIDMaestro\HIDMaestroTest\HIDMaestroTest.exe" emulate xbox-360-wired
```

验收：`pnputil /enum-drivers` 出现 `hidmaestro.inf`（Signer `HIDMaestroTestCert`），`Get-PnpDevice` 出现 `Xbox 360 Controller for Windows`（HIDClass 与 System 各一条）。

完整版见 [templates/verify-health.ps1](templates/verify-health.ps1)。

### Step 6 — 自查

- [ ] `pnputil /enum-drivers` 有 hidmaestro，签名者为 HIDMaestroTestCert
- [ ] `Get-PnpDevice` 能看到虚拟手柄设备，状态 OK
- [ ] PadForge 进程在跑，快捷方式可点开
- [ ] `PadForge.xml` 与 exe 同目录，且进程退出后能被改写（`LastWriteTime` 会变）
- [ ] 未误导用户关闭 Secure Boot / 未开启 testsigning

## Output

默认产出：

| 文件 | 说明 |
| --- | --- |
| `C:\Users\<user>\Apps\PadForge\PadForge.exe` | 程序本体 |
| `C:\Users\<user>\Apps\PadForge\PadForge.xml` | 配置（随目录移动） |
| 桌面 / 开始菜单 `PadForge.lnk` | 快捷方式 |
| `C:\Users\<user>\Apps\HIDMaestro\` | 仅在需要补装驱动时存在 |

## Reference Templates

- [templates/install-padforge.ps1](templates/install-padforge.ps1)：下载 → 解压 → 建快捷方式 → 启动，一步到位
- [templates/verify-health.ps1](templates/verify-health.ps1)：驱动 / 设备 / 配置文件三维体检，提权运行

## Examples

参见 [examples.md](examples.md)。

## Notes

- **不要**用第三方下载站（xoutput.org 之类是 SEO 站，非官方）。官方只有 GitHub releases。
- **不要**为了装驱动去关 Secure Boot 或开 testsigning：HIDMaestro 走的是本地自建证书路线，两者都不需要。
- PadForge 每次启动都要 UAC。用 `Start-Process -Wait` 拿不到被提权进程的 stdout，要日志就让脚本自己写文件。
- 提权进程的窗口，普通权限的自动化（UIA / Doubao 的 omni_device_use）**看不见也点不动**（UIPI）。相关方法学见 `pad-forge-handle-operation`。
- **XOutput 不要顺手装**：它只读实体 DirectInput/XInput 设备，源码里没有键盘钩子，仓库 2024-12 已归档；没有实体手柄时它一行都跑不通。而且它依赖 ViGEmBus，装了 PadForge 之后要注意别让 PadForge 卸掉 ViGEmBus。
- 卸载顺序：Settings>Drivers 先卸 HidHide / SteamVR / MIDI，最后卸 HIDMaestro（会停引擎并清设备/证书/注册表），再关自启动、删目录。仅删 exe 会留下驱动。
# PadForge / HIDMaestro 健康检查（需提权运行）
# 用法: Start-Process pwsh -ArgumentList '-NoProfile','-File','verify-health.ps1' -Verb RunAs
param(
  [string]$PadForgeDir = "C:\Users\$env:USERNAME\Apps\PadForge",
  [string]$ReportPath  = "$env:TEMP\padforge-health.txt"
)

$out = New-Object System.Collections.Generic.List[string]
function L($s) { $out.Add($s); Set-Content -LiteralPath $ReportPath -Value $out -Encoding UTF8 }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
L "admin=$isAdmin  time=$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"

# ---- 1. 进程 ----
L "`n=== 进程 ==="
$p = Get-Process PadForge -ErrorAction SilentlyContinue
if ($p) { L ("PadForge PID=" + $p.Id + " responding=" + $p.Responding) } else { L "PadForge 未运行" }

# ---- 2. 驱动存储 ----
L "`n=== 驱动存储 ==="
$drv = & pnputil /enum-drivers 2>&1 | Out-String
$idx = $drv.ToLower().IndexOf("hidmaestro")
if ($idx -ge 0) {
  L $drv.Substring([Math]::Max(0, $idx - 200), [Math]::Min(900, $drv.Length - [Math]::Max(0, $idx - 200)))
} else {
  L "!! 驱动存储里没有 hidmaestro —— 虚拟手柄一定建不出来"
}

# ---- 3. 暂存目录（半装痕迹）----
L "`n=== 暂存目录 C:\Program Files\HIDMaestro ==="
try {
  $staged = Get-ChildItem "C:\Program Files\HIDMaestro" -Recurse -File -Force -ErrorAction Stop
  foreach ($f in $staged) { L ("  " + $f.FullName + "  " + $f.Length) }
  $cats = $staged | Where-Object { $_.Extension -eq '.cat' }
  if (-not $cats -and $staged) { L "  !! 没有任何 .cat 签名目录文件 —— 这正是 pnputil 报'不包含数字签名信息'的原因" }
} catch { L ("  读取失败: " + $_.Exception.Message) }

# ---- 4. 设备 ----
L "`n=== 虚拟手柄设备 ==="
$devs = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue |
  Where-Object { $_.FriendlyName -match 'Xbox 360|Xbox Series|DualSense|DualShock|Switch Pro|HIDMaestro' }
if ($devs) { foreach ($d in $devs) { L ("  " + $d.Status + " | " + $d.Class + " | " + $d.FriendlyName) } }
else { L "  没有虚拟手柄设备" }

# ---- 5. 配置文件状态 ----
L "`n=== 配置 PadForge.xml ==="
$xml = Join-Path $PadForgeDir "PadForge.xml"
if (Test-Path $xml) {
  $f = Get-Item $xml
  L ("  LastWrite=" + $f.LastWriteTime + "  Size=" + $f.Length)
  try {
    $x = [xml](Get-Content $xml -Raw)
    foreach ($k in @('AutoStartEngine', 'DiagnosticsLoggingEnabled', 'SlotCreated', 'SlotEnabled', 'SlotProfileIds', 'DeviceSlotConfigs')) {
      $n = $x.PadForgeSettings.AppSettings.SelectSingleNode($k)
      if ($n) { L ("  " + $k + " = [" + $n.InnerText + "]") }
    }
    $dsc = $x.PadForgeSettings.AppSettings.SelectSingleNode('DeviceSlotConfigs')
    if ($dsc -and [string]::IsNullOrEmpty($dsc.InnerText)) {
      L "  !! DeviceSlotConfigs 为空 —— 设备指派没有落盘，槽位不会运行"
    }
  } catch { L ("  XML 解析失败: " + $_.Exception.Message) }
} else { L "  找不到 PadForge.xml" }

# ---- 6. 诊断日志 ----
L "`n=== diagnostics.log（末尾）==="
$log = Join-Path $PadForgeDir "diagnostics.log"
if (Test-Path $log) { Get-Content $log -Tail 12 | ForEach-Object { L ("  " + $_) } }
else { L "  无日志（Settings > 数据与隐私 > 保留诊断日志 未开）" }

L "`n报告: $ReportPath"
Write-Host "报告已写入 $ReportPath"
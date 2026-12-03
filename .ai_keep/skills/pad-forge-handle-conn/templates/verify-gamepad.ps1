# 从系统层验证虚拟手柄是否真的在输出信号
# 用法: pwsh -NoProfile -File verify-gamepad.ps1 [-Watch 15]
param(
  [int]$Watch = 0,                       # >0 时轮询显示 PnP 状态变化
  [string]$PadForgeDir = "C:\Users\$env:USERNAME\Apps\PadForge"
)

function Section($t) { Write-Host "`n=== $t ===" -ForegroundColor Cyan }

Section "1. PadForge 进程"
$p = Get-Process PadForge -ErrorAction SilentlyContinue
if ($p) {
  $elev = try { (Get-CimInstance Win32_Process -Filter "ProcessId=$($p.Id)" | ForEach-Object { $_.GetOwner() }) } catch { $null }
  Write-Host "PID=$($p.Id)  Responding=$($p.Responding)  标题=$($p.MainWindowTitle)"
} else {
  Write-Host "PadForge 未运行 —— 虚拟设备会随之消失，先启动它" -ForegroundColor Yellow
}

Section "2. 配置落盘情况"
$xmlPath = Join-Path $PadForgeDir "PadForge.xml"
if (Test-Path $xmlPath) {
  $x = [xml](Get-Content $xmlPath -Raw)
  $s = $x.PadForgeSettings.AppSettings
  foreach ($k in @('SlotCreated','SlotEnabled','SlotProfileIds')) {
    $n = $s.SelectSingleNode($k); if ($n) { Write-Host ("  {0,-16} = [{1}]" -f $k, $n.InnerText) }
  }
  $dsc = $s.SelectSingleNode('DeviceSlotConfigs')
  $dscText = if ($dsc) { $dsc.InnerText } else { "" }
  if ([string]::IsNullOrEmpty($dscText)) {
    Write-Host "  DeviceSlotConfigs = []  <<< 空！设备指派未落盘，槽位不会运行" -ForegroundColor Red
  } else {
    Write-Host "  DeviceSlotConfigs 长度 = $($dscText.Length)（非空，指派已落盘）" -ForegroundColor Green
  }
} else { Write-Host "找不到 $xmlPath" -ForegroundColor Yellow }

Section "3. 诊断心跳（poll hz 应为正数）"
$log = Join-Path $PadForgeDir "diagnostics.log"
if (Test-Path $log) { Get-Content $log -Tail 5 | ForEach-Object { Write-Host "  $_" } }
else { Write-Host "  无日志：Settings > 数据与隐私 > 保留诊断日志 未开" -ForegroundColor Yellow }

Section "4. 系统中的虚拟手柄设备"
$devs = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue |
  Where-Object { $_.FriendlyName -match 'Xbox 360|Xbox Series|DualSense|DualShock|Switch Pro|HIDMaestro' }
if ($devs) {
  $devs | Sort-Object Class | Format-Table Status, Class, FriendlyName -AutoSize | Out-String | Write-Host
} else {
  Write-Host "  没有任何虚拟手柄设备" -ForegroundColor Yellow
}

if ($Watch -gt 0) {
  Section "5. 监听 $Watch 秒（此刻去页面上按键）"
  $seen = @{}
  $end = (Get-Date).AddSeconds($Watch)
  while ((Get-Date) -lt $end) {
    Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue |
      Where-Object { $_.FriendlyName -match 'Xbox|DualSense|Switch Pro|HIDMaestro' } |
      ForEach-Object {
        $id = "$($_.Status)|$($_.FriendlyName)"
        if (-not $seen.ContainsKey($id)) { $seen[$id] = 1; Write-Host ("  + " + $id) }
      }
    Start-Sleep -Milliseconds 500
  }
}

Section "结论怎么读"
@'
  DeviceSlotConfigs 为空        -> 回 pad-forge-handle-conn，指派没落盘
  非空但设备列表为空            -> 回 pad-forge-install，驱动/设备没生成
  设备存在但 poll hz = 0        -> 槽位未启用或未运行
  全部正常但页面仍 null         -> 浏览器侧：先在页面上点一下再按键（用户手势策略）
'@ | Write-Host
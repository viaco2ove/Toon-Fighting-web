param(
  [string]$InstallDir = "C:\Users\$env:USERNAME\Apps\PadForge",
  [switch]$SkipShortcut,
  [switch]$ARM64
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# ---- 1. 解析最新 release ----
$api = "https://api.github.com/repos/hifihedgehog/PadForge/releases/latest"
$rel = $null
for ($i = 1; $i -le 3; $i++) {
  try { $rel = Invoke-RestMethod $api -Headers @{ "User-Agent" = "Mozilla/5.0" } -TimeoutSec 30; break }
  catch { Write-Warning "查询 release 失败（第 $i 次）: $($_.Exception.Message)"; Start-Sleep 3 }
}
if (-not $rel) { throw "无法获取 PadForge 最新 release" }

$pattern = if ($ARM64 -or $env:PROCESSOR_ARCHITECTURE -match 'ARM64') { 'win-arm64\.zip$' } else { 'win-x64\.zip$' }
$asset = $rel.assets | Where-Object { $_.name -match $pattern } | Select-Object -First 1
if (-not $asset) { throw "该 release 里找不到匹配 $pattern 的资产。可用: $($rel.assets.name -join ', ')" }

Write-Host "版本: $($rel.tag_name) / 资产: $($asset.name) / 大小: $([math]::Round($asset.size/1MB,1)) MB"

# ---- 2. 下载（WebClient 对大文件更稳，失败重试）----
$zip = Join-Path $env:TEMP $asset.name
if (Test-Path $zip) { Remove-Item $zip -Force }
$ok = $false
for ($i = 1; $i -le 4; $i++) {
  try {
    $wc = New-Object System.Net.WebClient
    $wc.Headers.Add("User-Agent", "Mozilla/5.0")
    $wc.DownloadFile($asset.browser_download_url, $zip)
    $ok = $true; break
  } catch { Write-Warning "下载失败（第 $i 次）: $($_.Exception.Message)"; Start-Sleep 3 }
}
if (-not $ok) { throw "下载失败: $($asset.browser_download_url)" }

# ---- 3. 解压 ----
if (-not (Test-Path $InstallDir)) { New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null }
Expand-Archive -LiteralPath $zip -DestinationPath $InstallDir -Force
$exe = Join-Path $InstallDir "PadForge.exe"
if (-not (Test-Path $exe)) { throw "解压后找不到 PadForge.exe" }
Write-Host "已安装: $exe"

# ---- 4. 快捷方式 ----
if (-not $SkipShortcut) {
  $ws = New-Object -ComObject WScript.Shell
  foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    $lnk = $ws.CreateShortcut((Join-Path $dir "PadForge.lnk"))
    $lnk.TargetPath = $exe
    $lnk.WorkingDirectory = $InstallDir
    $lnk.Description = "PadForge 虚拟手柄"
    $lnk.Save()
  }
  Write-Host "已创建桌面与开始菜单快捷方式"
}

# ---- 5. 清理临时包 ----
Remove-Item $zip -Force -ErrorAction SilentlyContinue

# ---- 6. 启动（UAC，需管理员；不 -Wait，避免拿不到输出）----
Start-Process -FilePath $exe -WorkingDirectory $InstallDir -Verb RunAs
Start-Sleep -Seconds 10
$p = Get-Process PadForge -ErrorAction SilentlyContinue
if ($p) { Write-Host "PadForge 已启动: PID $($p.Id)" } else { Write-Warning "进程未出现，可能 UAC 被取消" }

Write-Host ""
Write-Host "下一步：跑 verify-health.ps1（提权）确认 HIDMaestro 驱动是否真的进了驱动存储。"
Write-Host "若 HIDMaestro 显示未安装，见 SKILL.md Step 5 用官方独立包补装。"
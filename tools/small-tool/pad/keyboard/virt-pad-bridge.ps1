#requires -Version 7.0
<#
  virt-pad-bridge.ps1 — 用键盘产生一个"真"虚拟手柄（HIDMaestro SDK）
  用途：手上没有实体手柄时，调试游戏/网页的手柄输入。

  特点：
    - 创建的是 xbox-360-wired，Windows 的 XInput / DirectInput / 浏览器 Gamepad API 都认
    - 键盘 → 摇杆/按键/扳机 实时转换，改动只在按键状态变化时提交，空转几乎不耗 CPU
    - 配置文件热加载：改 config.json 不用重启
    - 退出：按 stopKey（默认 Esc）或创建 stop 文件

  必须提权运行（HIDMaestro 的 ownership claim 要求 Administrators 令牌）。
  非管理员启动时本脚本会自动请求提权，只弹一次 UAC。
#>

param(
    [string]$ConfigPath,
    [switch]$NoSelfElevate
)

$ErrorActionPreference = 'Stop'
$scriptDir = $PSScriptRoot
if (-not $ConfigPath) { $ConfigPath = Join-Path $scriptDir 'virt-pad-bridge.config.json' }
$logPath = Join-Path $scriptDir 'virtpad.log'
$stopFile = Join-Path $env:TEMP 'virtpad.stop'

function Write-Log([string]$msg) {
    $line = "$(Get-Date -Format 'HH:mm:ss.fff')  $msg"
    Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8
}

# ---------- 自动提权 ----------
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    if ($NoSelfElevate) { throw "需要管理员权限，请以管理员身份运行。" }
    Write-Host "需要管理员权限，正在请求提权（UAC）……"
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
    if ($ConfigPath) { $argList += @('-ConfigPath', "`"$ConfigPath`"") }
    Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList $argList -Verb RunAs
    return
}

Write-Log "=== 启动 (admin=$isAdmin) ==="

# ---------- Win32 ----------
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class VPW {
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
    [StructLayout(LayoutKind.Sequential)]
    public struct XSTATE { public uint dwPacketNumber; public ushort wButtons; public byte bLeftTrigger; public byte bRightTrigger; public short sThumbLX; public short sThumbLY; public short sThumbRX; public short sThumbRY; }
    [DllImport("xinput1_4.dll")] public static extern uint XInputGetState(uint idx, out XSTATE state);
    public static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
    public static string XInputRead() {
        for (uint i = 0; i < 4; i++) {
            XSTATE st;
            if (XInputGetState(i, out st) == 0)
                return "slot=" + i + " pkt=" + st.dwPacketNumber + " btn=0x" + st.wButtons.ToString("X4")
                     + " LX=" + st.sThumbLX + " LY=" + st.sThumbLY + " RX=" + st.sThumbRX + " RY=" + st.sThumbRY
                     + " LT=" + st.bLeftTrigger + " RT=" + st.bRightTrigger;
        }
        return "no xinput";
    }
}
'@

Add-Type -Path "C:\Users\$env:USERNAME\Apps\HIDMaestro\HIDMaestro.Core.dll"

# ---------- 键名 → 虚拟键码 ----------
$script:VkMap = @{}
foreach ($c in [char[]]'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { $script:VkMap["$c"] = [int]$c }
foreach ($c in [char[]]'0123456789') { $script:VkMap["$c"] = [int]$c }
$script:VkMap += @{
    'Space'=0x20; 'Enter'=0x0D; 'Tab'=0x09; 'Shift'=0x10; 'Ctrl'=0x11; 'Alt'=0x12; 'Esc'=0x1B
    'Escape'=0x1B; 'Backspace'=0x08; 'Up'=0x26; 'Down'=0x28; 'Left'=0x25; 'Right'=0x27
    'F1'=0x70; 'F2'=0x71; 'F3'=0x72; 'F4'=0x73; 'F5'=0x74; 'F6'=0x75
    'F7'=0x76; 'F8'=0x77; 'F9'=0x78; 'F10'=0x79; 'F11'=0x7A; 'F12'=0x7B
    'Num0'=0x60; 'Num1'=0x61; 'Num2'=0x62; 'Num3'=0x63; 'Num4'=0x64; 'Num5'=0x65
    'Num6'=0x66; 'Num7'=0x67; 'Num8'=0x68; 'Num9'=0x69
    'Semicolon'=0xBA; 'Comma'=0xBC; 'Period'=0xBE; 'Slash'=0xBF; 'Backquote'=0xC0
    'LBracket'=0xDB; 'RBracket'=0xDD; 'Backslash'=0xDC; 'Quote'=0xDE; 'Minus'=0xBD; 'Equals'=0xBB
}
function Get-Vk([string]$name) {
    if ([string]::IsNullOrWhiteSpace($name)) { return 0 }
    if ($name.Length -eq 1) {
        $u = $name.ToUpperInvariant()
        if ($script:VkMap.ContainsKey($u)) { return $script:VkMap[$u] }
        return [int][char]$u
    }
    if ($script:VkMap.ContainsKey($name)) { return $script:VkMap[$name] }
    return 0
}
function Test-Key([string]$name) {
    $vk = Get-Vk $name
    if ($vk -le 0) { return $false }
    return [VPW]::Down($vk)
}

# ---------- 配置 ----------
function Read-Config([string]$path) {
    if (-not (Test-Path $path)) {
        $sample = [ordered]@{
            profile     = 'xbox-360-wired'
            identityKey = 'viaco-debug-pad'
            deviceName  = 'PadForge Debug Pad'
            rateHz      = 120
            stopKey     = 'Escape'
            leftStick   = [ordered]@{ up='W'; down='S'; left='A'; right='D' }
            rightStick  = [ordered]@{ up='Up'; down='Down'; left='Left'; right='Right' }
            dpad        = [ordered]@{ up=$null; down=$null; left=$null; right=$null }
            buttons     = [ordered]@{ 'A'='J'; 'B'='K'; 'X'='U'; 'Y'='I'; 'LeftBumper'='Q'; 'RightBumper'='E'; 'Back'='Tab'; 'Start'='Enter'; 'LeftStick'='Shift'; 'RightStick'='Ctrl' }
            triggers    = [ordered]@{ leftTrigger=$null; rightTrigger='Space' }
        }
        $sample | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $path -Encoding UTF8
        Write-Log "已生成默认配置: $path"
    }
    return Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
}

$cfg = Read-Config $ConfigPath
$cfgMtime = (Get-Item $ConfigPath).LastWriteTime

# ---------- 创建手柄 ----------
$ctx = [HIDMaestro.HMContext]::new()
$ctx.LoadDefaultProfiles()
$prof = $ctx.GetProfile($cfg.profile)
if (-not $prof) { throw "找不到 profile: $($cfg.profile)" }

$pad = $null
try {
    $pad = $ctx.CreateController($prof, $cfg.identityKey)
    Write-Log "已创建虚拟手柄: profile=$($cfg.profile) index=$($pad.TransportIndex) key=$($cfg.identityKey)"
} catch {
    Write-Log "创建失败: $($_.Exception.Message)"
    throw
}

$script:submitMode = 'unknown'
function Send-State($state) {
    switch ($script:submitMode) {
        'ref' { $pad.SubmitState([ref]$state); return }
        'val' { $pad.SubmitState($state); return }
        default {
            try { $pad.SubmitState([ref]$state); $script:submitMode = 'ref'; Write-Log "submit 模式=ref"; return }
            catch {
                try { $pad.SubmitState($state); $script:submitMode = 'val'; Write-Log "submit 模式=val"; return }
                catch { Write-Log "提交失败: $($_.Exception.Message)"; throw }
            }
        }
    }
}

# ---------- 校准自检 ----------
Start-Sleep -Milliseconds 800
Write-Log "XTEST 初始: $([VPW]::XInputRead())"

function New-State($lx, $ly, $rx, $ry, $lt, $rt, $btnInt, $hat) {
    # StandardAxes 的摇杆轴是 0..1，0.5 居中；Y 轴方向相反（0.5→XInput LY=+32767=上）
    $aLx = 0.5 + ([double]$lx * 0.5)
    $aLy = 0.5 - ([double]$ly * 0.5)
    $aRx = 0.5 + ([double]$rx * 0.5)
    $aRy = 0.5 - ([double]$ry * 0.5)
    $s = [HIDMaestro.HMGamepadState]::new()
    $s.Buttons = [HIDMaestro.HMButton]$btnInt
    $s.Axes = [HIDMaestro.HMGamepadStateHelpers]::StandardAxes($prof, [single]$aLx, [single]$aLy, [single]$aRx, [single]$aRy, [single]$lt, [single]$rt)
    if ($hat -and $hat -ne [HIDMaestro.HMHat]::None) { $s.Hat = $hat }
    return $s
}

try {
    $probe = New-State 0 0 0 0 0 0 ([int][HIDMaestro.HMButton]::A) ([HIDMaestro.HMHat]::None)
    Send-State $probe
    Start-Sleep -Milliseconds 120
    Write-Log "XTEST 按A: $([VPW]::XInputRead())"

    $probe = New-State -1 0 0 0 0 0 0 ([HIDMaestro.HMHat]::None)
    Send-State $probe
    Start-Sleep -Milliseconds 120
    Write-Log "XTEST 左摇杆X=-1: $([VPW]::XInputRead())"

    $probe = New-State 0 1 0 0 0 0 0 ([HIDMaestro.HMHat]::None)
    Send-State $probe
    Start-Sleep -Milliseconds 120
    Write-Log "XTEST 左摇杆Y=+1: $([VPW]::XInputRead())"

    $probe = New-State 0 0 0 1 0 0 0 ([HIDMaestro.HMHat]::None)
    Send-State $probe
    Start-Sleep -Milliseconds 120
    Write-Log "XTEST 右摇杆Y=+1: $([VPW]::XInputRead())"

    $probe = New-State 0 0 0 0 0 1 0 ([HIDMaestro.HMHat]::None)
    Send-State $probe
    Start-Sleep -Milliseconds 120
    Write-Log "XTEST 右扳机=1: $([VPW]::XInputRead())"

    $probe = New-State 0 0 0 0 0 0 0 ([HIDMaestro.HMHat]::North)
    Send-State $probe
    Start-Sleep -Milliseconds 120
    Write-Log "XTEST Hat=North: $([VPW]::XInputRead())"

    Send-State (New-State 0 0 0 0 0 0 0 ([HIDMaestro.HMHat]::None))
    Start-Sleep -Milliseconds 120
    Write-Log "XTEST 归零: $([VPW]::XInputRead())"
} catch {
    Write-Log "校准自检异常: $($_.Exception.Message)"
}

# ---------- 主循环 ----------
$lastSig = ''
$lastBeat = Get-Date
$stopVk = Get-Vk $cfg.stopKey
Write-Log "进入主循环，rate=$($cfg.rateHz)Hz，退出键=$($cfg.stopKey)"

$intervalMs = [int][Math]::Max(4, 1000 / [double]$cfg.rateHz)

while ($true) {
    if (Test-Path $stopFile) { Write-Log "检测到 stop 文件，退出"; break }
    if ($stopVk -gt 0 -and [VPW]::Down($stopVk)) { Write-Log "检测到退出键 $($cfg.stopKey)，退出"; break }

    # 热加载配置
    $m = (Get-Item $ConfigPath).LastWriteTime
    if ($m -ne $cfgMtime) {
        try { $cfg = Read-Config $ConfigPath; $cfgMtime = $m; $intervalMs = [int][Math]::Max(4, 1000 / [double]$cfg.rateHz); Write-Log "配置已重新加载" }
        catch { Write-Log "配置重载失败: $($_.Exception.Message)" }
    }

    # 左摇杆
    $lx = 0; $ly = 0
    if (Test-Key $cfg.leftStick.right) { $lx += 1 }
    if (Test-Key $cfg.leftStick.left)  { $lx -= 1 }
    if (Test-Key $cfg.leftStick.up)    { $ly += 1 }
    if (Test-Key $cfg.leftStick.down)  { $ly -= 1 }
    # 右摇杆
    $rx = 0; $ry = 0
    if (Test-Key $cfg.rightStick.right) { $rx += 1 }
    if (Test-Key $cfg.rightStick.left)  { $rx -= 1 }
    if (Test-Key $cfg.rightStick.up)    { $ry += 1 }
    if (Test-Key $cfg.rightStick.down)  { $ry -= 1 }
    if ($lx -ne 0 -and $ly -ne 0) { $lx *= 0.7071; $ly *= 0.7071 }
    if ($rx -ne 0 -and $ry -ne 0) { $rx *= 0.7071; $ry *= 0.7071 }

    # 按键
    $btn = 0
    foreach ($p in $cfg.buttons.PSObject.Properties) {
        if (Test-Key $p.Value) {
            try {
                $ev = [Enum]::Parse([HIDMaestro.HMButton], $p.Name, $true)
                $btn = $btn -bor [int]$ev
            } catch { Write-Log "未知按键名: $($p.Name)（可用: $([Enum]::GetNames([HIDMaestro.HMButton]) -join ',')）" }
        }
    }

    # 扳机
    $lt = 0.0; $rt = 0.0
    if ($cfg.triggers.leftTrigger  -and (Test-Key $cfg.triggers.leftTrigger))  { $lt = 1.0 }
    if ($cfg.triggers.rightTrigger -and (Test-Key $cfg.triggers.rightTrigger)) { $rt = 1.0 }

    # 方向键
    $hat = [HIDMaestro.HMHat]::None
    if ($cfg.dpad) {
        $hu = Test-Key $cfg.dpad.up; $hd = Test-Key $cfg.dpad.down
        $hl = Test-Key $cfg.dpad.left; $hr = Test-Key $cfg.dpad.right
        if     ($hu -and $hr) { $hat = [HIDMaestro.HMHat]::NorthEast }
        elseif ($hu -and $hl) { $hat = [HIDMaestro.HMHat]::NorthWest }
        elseif ($hd -and $hr) { $hat = [HIDMaestro.HMHat]::SouthEast }
        elseif ($hd -and $hl) { $hat = [HIDMaestro.HMHat]::SouthWest }
        elseif ($hu) { $hat = [HIDMaestro.HMHat]::North }
        elseif ($hd) { $hat = [HIDMaestro.HMHat]::South }
        elseif ($hl) { $hat = [HIDMaestro.HMHat]::West }
        elseif ($hr) { $hat = [HIDMaestro.HMHat]::East }
    }

    $sig = "$lx|$ly|$rx|$ry|$lt|$rt|$btn|$hat"
    if ($sig -ne $lastSig) {
        try { Send-State (New-State $lx $ly $rx $ry $lt $rt $btn $hat) }
        catch { Write-Log "提交异常: $($_.Exception.Message)" }
        $lastSig = $sig
    }

    if (((Get-Date) - $lastBeat).TotalSeconds -ge 30) {
        Write-Log "心跳: $([VPW]::XInputRead())  state=$sig"
        $lastBeat = Get-Date
    }

    Start-Sleep -Milliseconds $intervalMs
}

# ---------- 收尾 ----------
Write-Log "=== 清理 ==="
try { Send-State (New-State 0 0 0 0 0 0 0 ([HIDMaestro.HMHat]::None)) } catch {}
try { $pad.Dispose() } catch { Write-Log "dispose pad 失败: $($_.Exception.Message)" }
try { $ctx.Dispose() } catch { Write-Log "dispose ctx 失败: $($_.Exception.Message)" }
if (Test-Path $stopFile) { Remove-Item $stopFile -Force -ErrorAction SilentlyContinue }
Write-Log "=== 已退出，虚拟手柄已移除 ==="
Write-Host "已退出。虚拟手柄已移除。日志: $logPath"
#requires -Version 7.0
<#
  pad-lab.ps1 — 提权常驻的"手柄实验室"
  作用：按命令文件创建/销毁任意 profile 的虚拟手柄，用于快速对比不同 profile 在各 API 下的可发现性。
  协议：读 lab-cmd.json {seq, op, profile}，执行后写 lab-res.json {seq, ok, msg}
  必须提权运行。用法见文件末尾。
#>
param(
    [string]$MailDir = "C:\Users\$env:USERNAME\AppData\Local\Temp\padlab"
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path $MailDir)) { New-Item -ItemType Directory -Path $MailDir -Force | Out-Null }
$cmdFile = Join-Path $MailDir 'lab-cmd.json'
$resFile = Join-Path $MailDir 'lab-res.json'
$logFile = Join-Path $MailDir 'lab.log'

function Write-Log([string]$m) {
    Add-Content -LiteralPath $logFile -Value "$(Get-Date -Format 'HH:mm:ss.fff')  $m" -Encoding UTF8
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "请求提权……"
    Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$PSCommandPath`"") -Verb RunAs
    return
}

Add-Type -Path "C:\Users\$env:USERNAME\Apps\HIDMaestro\HIDMaestro.Core.dll"
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class LBW {
  [StructLayout(LayoutKind.Sequential)]
  public struct S { public uint packet; public ushort buttons; public byte lt; public byte rt; public short lx; public short ly; public short rx; public short ry; }
  [DllImport("xinput1_4.dll")] public static extern uint XInputGetState(uint i, out S s);
  public static string ReadAll(){
    var sb=new System.Text.StringBuilder();
    for(uint i=0;i<4;i++){S s;var r=XInputGetState(i,out s);
      sb.Append("slot"+i+"="+r+(r==0?"(pkt="+s.packet+",btn=0x"+s.buttons.ToString("X4")+")":"")+" ");}
    return sb.ToString();
  }
}
'@

$ctx = [HIDMaestro.HMContext]::new()
$ctx.LoadDefaultProfiles()
$pad = $null
$curProfile = $null
$seq = 0
Write-Log "=== lab 启动 (admin=$isAdmin) profiles=$($ctx.AllProfiles.Count) ==="
'{"seq":0,"ok":true,"msg":"lab ready"}' | Set-Content -LiteralPath $resFile -Encoding UTF8

function Do-Create([string]$profile) {
    if ($pad) { try { $pad.Dispose() } catch {}; $pad = $null; Start-Sleep -Milliseconds 500 }
    $p = $ctx.GetProfile($profile)
    if (-not $p) { return "ERR profile not found" }
    $pad = $ctx.CreateController($p, "lab-$profile")
    $curProfile = $profile
    Start-Sleep -Milliseconds 1200
    return "OK created $profile index=$($pad.TransportIndex) | $([LBW]::ReadAll())"
}

while ($true) {
    if (-not (Test-Path $cmdFile)) { Start-Sleep -Milliseconds 250; continue }
    try { $c = Get-Content -LiteralPath $cmdFile -Raw | ConvertFrom-Json } catch { Start-Sleep -Milliseconds 250; continue }
    if ($c.seq -le $seq) { Start-Sleep -Milliseconds 250; continue }
    $seq = $c.seq

    $ok = $true; $msg = ''
    switch ($c.op) {
        'create' { $msg = Do-Create $c.profile }
        'dispose' {
            if ($pad) { try { $pad.Dispose() } catch {}; $pad = $null }
            Start-Sleep -Milliseconds 600
            $msg = "OK disposed | " + [LBW]::ReadAll()
        }
        'status' { $msg = "cur=$curProfile pad=$([bool]$pad) | " + [LBW]::ReadAll() }
        'quick' {
            # 快速抖一下，验证输入通路
            $s = [HIDMaestro.HMGamepadState]::new()
            $s.Buttons = [HIDMaestro.HMButton]::A
            $s.Axes = [HIDMaestro.HMGamepadStateHelpers]::StandardAxes($ctx.GetProfile($curProfile), [single]0.5,[single]0.5,[single]0.5,[single]0.5,[single]0,[single]0)
            if ($pad) { try { $pad.SubmitState([ref]$s) } catch { $pad.SubmitState($s) } }
            Start-Sleep -Milliseconds 150
            $msg = "OK pressed A | " + [LBW]::ReadAll()
        }
        'quit' {
            if ($pad) { try { $pad.Dispose() } catch {} }
            try { $ctx.Dispose() } catch {}
            Write-Log "=== quit ==="
            '{"seq":' + $seq + ',"ok":true,"msg":"bye"}' | Set-Content -LiteralPath $resFile -Encoding UTF8
            break
        }
        default { $ok = $false; $msg = "unknown op: $($c.op)" }
    }
    if ($msg -like 'ERR*') { $ok = $false }
    Write-Log "[$seq] $($c.op) -> $msg"
    (@{ seq = $seq; ok = $ok; msg = $msg } | ConvertTo-Json -Compress) | Set-Content -LiteralPath $resFile -Encoding UTF8
    Start-Sleep -Milliseconds 200
}

<#
用法（从普通权限终端）：
  # 1) 启动（会弹一次 UAC）
  Start-Process pwsh -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','pad-lab.ps1' -Verb RunAs

  # 2) 发命令
  function Lab($seq,$op,$prof){ @{seq=$seq;op=$op;profile=$prof} | ConvertTo-Json | Set-Content "$env:TEMP\padlab\lab-cmd.json" -Encoding UTF8
    Start-Sleep -Seconds 2; Get-Content "$env:TEMP\padlab\lab-res.json" }

  Lab 1 create dualsense
  Lab 2 dispose
  Lab 3 quit
#>
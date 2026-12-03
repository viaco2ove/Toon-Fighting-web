#requires -Version 7.0
<#
  pad-web-server.ps1 — 手机网页手柄的服务端

  作用：
    1. 创建一个真实的虚拟 Xbox 360 手柄（HIDMaestro SDK）
    2. 内置 HTTP 服务，把 pad-handle.html 发给手机
    3. 用 WebSocket 接收手机页面传来的摇杆/按键状态，实时提交给虚拟手柄

  手机怎么连：
    - USB（推荐）：adb reverse tcp:8765 tcp:8765  →  手机浏览器打开 http://127.0.0.1:8765/pad-handle.html
    - 局域网：-Lan 启动，手机打开 http://<PC的IP>:8765/pad-handle.html

  必须提权（HIDMaestro 的 ownership claim 要求管理员令牌）。
#>

param(
    [int]$Port = 8765,
    [string]$Profile = 'xbox-360-wired',
    [string]$IdentityKey = 'web-pad',
    [switch]$Lan,
    [switch]$NoSelfElevate
)

$ErrorActionPreference = 'Stop'
$scriptDir = $PSScriptRoot
$logPath = Join-Path $scriptDir 'pad-web.log'
$stopFile = Join-Path $env:TEMP 'padweb.stop'

function Write-Log([string]$m) {
    $line = "$(Get-Date -Format 'HH:mm:ss.fff')  $m"
    Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8
}

# ---------- 提权 ----------
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    if ($NoSelfElevate) { throw "需要管理员权限" }
    Write-Host "需要管理员权限，正在请求提权（UAC）……"
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Port', $Port, '-Profile', $Profile)
    if ($Lan) { $argList += '-Lan' }
    Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList $argList -Verb RunAs
    return
}

Write-Log "=== 启动 port=$Port profile=$Profile lan=$Lan ==="

# ---------- 依赖 ----------
Add-Type -Path "C:\Users\$env:USERNAME\Apps\HIDMaestro\HIDMaestro.Core.dll"
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class PW {
  [StructLayout(LayoutKind.Sequential)]
  public struct S { public uint packet; public ushort buttons; public byte lt; public byte rt; public short lx; public short ly; public short rx; public short ry; }
  [DllImport("xinput1_4.dll")] public static extern uint XInputGetState(uint i, out S s);
  public static string ReadAll(){
    var sb=new System.Text.StringBuilder();
    for(uint i=0;i<4;i++){S s;var r=XInputGetState(i,out s);
      if(r==0) sb.Append("slot"+i+"(btn=0x"+s.buttons.ToString("X4")+" LX="+s.lx+" LY="+s.ly+" LT="+s.lt+" RT="+s.rt+") ");}
    return sb.Length==0?"no xinput":sb.ToString();
  }
}
'@

# ---------- 创建虚拟手柄 ----------
$ctx = [HIDMaestro.HMContext]::new()
$ctx.LoadDefaultProfiles()
$prof = $ctx.GetProfile($Profile)
if (-not $prof) { throw "找不到 profile: $Profile" }
$pad = $ctx.CreateController($prof, $IdentityKey)
Write-Log "虚拟手柄已创建 index=$($pad.TransportIndex)"
Start-Sleep -Milliseconds 800

$script:submitMode = 'unknown'
function Send-Pad($state) {
    switch ($script:submitMode) {
        'ref' { $pad.SubmitState([ref]$state); return }
        'val' { $pad.SubmitState($state); return }
        default {
            try { $pad.SubmitState([ref]$state); $script:submitMode = 'ref'; return }
            catch { $pad.SubmitState($state); $script:submitMode = 'val' }
        }
    }
}

function New-State([double]$lx, [double]$ly, [double]$rx, [double]$ry, [double]$lt, [double]$rt, [int]$btn, [string]$hat) {
    $s = [HIDMaestro.HMGamepadState]::new()
    $s.Buttons = [HIDMaestro.HMButton]$btn
    $aLx = 0.5 + ($lx * 0.5); $aLy = 0.5 - ($ly * 0.5)
    $aRx = 0.5 + ($rx * 0.5); $aRy = 0.5 - ($ry * 0.5)
    if ($lx -eq 0 -and $ly -eq 0) { $aLx = 0.5; $aLy = 0.5 }
    if ($rx -eq 0 -and $ry -eq 0) { $aRx = 0.5; $aRy = 0.5 }
    $s.Axes = [HIDMaestro.HMGamepadStateHelpers]::StandardAxes($prof, [single]$aLx, [single]$aLy, [single]$aRx, [single]$aRy, [single]$lt, [single]$rt)
    if ($hat -and $hat -ne 'None') {
        try { $s.Hat = [Enum]::Parse([HIDMaestro.HMHat], $hat, $true) } catch {}
    }
    return $s
}

# 中立态
Send-Pad (New-State 0 0 0 0 0 0 0 'None')
Write-Log "XTEST 中立: $([PW]::ReadAll())"

# ---------- HTTP / WebSocket ----------
$prefix = if ($Lan) { "http://+:$Port/" } else { "http://127.0.0.1:$Port/" }
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)
try { $listener.Start() }
catch {
    Write-Log "监听失败: $($_.Exception.Message)"
    throw
}
Write-Log "监听 $prefix"

# 页面可能在脚本同目录，也可能在上一级（脚本被收进 android/ 子目录时）
$webRoot = @($scriptDir, (Split-Path $scriptDir -Parent)) |
           Where-Object { $_ -and (Test-Path (Join-Path $_ 'pad-handle.html')) } |
           Select-Object -First 1
if (-not $webRoot) { $webRoot = $scriptDir }
$htmlPath = Join-Path $webRoot 'pad-handle.html'
$ct = [System.Threading.CancellationToken]::None
$lastSig = ''; $lastBeat = Get-Date

function Get-LanIp {
    try {
        $ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
               Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.PrefixOrigin -ne 'WellKnown' } |
               Sort-Object -Property InterfaceMetric | Select-Object -First 1).IPAddress
        if ($ip) { return $ip }
    } catch {}
    return '127.0.0.1'
}

Write-Host ""
Write-Host "======================================================"
if ($Lan) { Write-Host "  手机打开:  http://$(Get-LanIp):$Port/pad-handle.html" }
else { Write-Host "  USB 连接:  adb reverse tcp:$Port tcp:$Port" ; Write-Host "  手机打开:  http://127.0.0.1:$Port/pad-handle.html" }
Write-Host "  本机可先自测: http://127.0.0.1:$Port/pad-handle.html"
Write-Host "  停止: 新建文件 $stopFile 或按 Ctrl+C"
Write-Host "======================================================"
Write-Host ""

while ($true) {
    if (Test-Path $stopFile) { Write-Log "检测到 stop 文件"; break }

    # 非阻塞获取请求
    if (-not $listener.IsListening) { Start-Sleep -Milliseconds 200; continue }
    $ctxTask = $listener.GetContextAsync()
    while (-not $ctxTask.Wait(250)) {
        if (Test-Path $stopFile) { Write-Log "检测到 stop 文件"; break }
    }
    if (Test-Path $stopFile) { break }
    if (-not $ctxTask.IsCompleted) { continue }
    $http = $ctxTask.Result
    $req = $http.Request
    $res = $http.Response

    try {
        if ($req.IsWebSocketRequest) {
            Write-Log "WS 连接来自 $($req.RemoteEndPoint)"
            $wsCtx = $http.AcceptWebSocketAsync([NullString]::Value).Result
            $ws = $wsCtx.WebSocket
            $buf = New-Object byte[] 16384
            $seg = [ArraySegment[byte]]::new($buf)
            $sb = New-Object System.Text.StringBuilder
            $lastMsg = Get-Date
            # 注意：同一个 WebSocket 同时只允许一个未完成的 ReceiveAsync，
            # 所以超时后必须继续等同一个 task，不能重新发起。
            $rt = $ws.ReceiveAsync($seg, $ct)

            while ($ws.State -eq [System.Net.WebSockets.WebSocketState]::Open) {
                if (Test-Path $stopFile) { break }
                if (-not $rt.Wait(500)) {
                    # 页面每 1 秒发一次 ping；10 秒没有任何消息说明连接已半开
                    if (((Get-Date) - $lastMsg).TotalSeconds -gt 10) {
                        Write-Log "WS 空闲超时，主动断开"
                        break
                    }
                    continue
                }
                $lastMsg = Get-Date
                $r = $rt.Result
                # 先把这一帧的内容取出来，再立刻续上下一帧（每个 continue 都不会漏掉接收）
                $fragment = ''
                if ($r.Count -gt 0) { $fragment = [Text.Encoding]::UTF8.GetString($buf, 0, $r.Count) }
                $rt = $ws.ReceiveAsync($seg, $ct)

                if ($r.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { break }
                if ($r.MessageType -ne [System.Net.WebSockets.WebSocketMessageType]::Text) { continue }
                [void]$sb.Append($fragment)
                if (-not $r.EndOfMessage) { continue }

                $json = $sb.ToString(); [void]$sb.Clear()
                try { $d = $json | ConvertFrom-Json } catch { continue }

                # 心跳回包（页面用它算 RTT）
                if ($d.type -eq 'ping') {
                    $pong = '{"type":"pong","t":' + $d.t + '}'
                    $pb = [Text.Encoding]::UTF8.GetBytes($pong)
                    $ws.SendAsync([ArraySegment[byte]]::new($pb), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).Wait(3000) | Out-Null
                    continue
                }

                if ($d.type -ne 'state') { continue }

                $btn = 0
                foreach ($n in @($d.buttons)) {
                    if (-not $n) { continue }
                    try { $btn = $btn -bor [int][Enum]::Parse([HIDMaestro.HMButton], [string]$n, $true) } catch {}
                }
                $hat = if ($d.hat) { [string]$d.hat } else { 'None' }
                $sig = "$($d.lx)|$($d.ly)|$($d.rx)|$($d.ry)|$($d.lt)|$($d.rt)|$btn|$hat"
                if ($sig -ne $lastSig) {
                    try {
                        Send-Pad (New-State ([double]$d.lx) ([double]$d.ly) ([double]$d.rx) ([double]$d.ry) ([double]$d.lt) ([double]$d.rt) $btn $hat)
                        $lastSig = $sig
                    } catch { Write-Log "提交失败: $($_.Exception.Message)" }
                }
            }

            # 断开后归位，避免摇杆卡住
            try { Send-Pad (New-State 0 0 0 0 0 0 0 'None') } catch {}
            $lastSig = ''
            try { $ws.Dispose() } catch {}
            Write-Log "WS 断开，已归位。$([PW]::ReadAll())"
            continue
        }

        # 普通 HTTP：静态文件
        $path = $req.Url.AbsolutePath
        if ($path -eq '/' -or $path -eq '') { $path = '/pad-handle.html' }
        $file = Join-Path $webRoot ([IO.Path]::GetFileName($path))
        # 只允许取 webRoot 下的文件，防止路径穿越
        if (-not (Test-Path $file)) {
            $alt = Join-Path $scriptDir ([IO.Path]::GetFileName($path))
            if (Test-Path $alt) { $file = $alt }
        }
        if (Test-Path $file) {
            $bytes = [IO.File]::ReadAllBytes($file)
            $res.ContentType = switch ([IO.Path]::GetExtension($file)) {
                '.html' { 'text/html; charset=utf-8' }
                '.js'   { 'application/javascript; charset=utf-8' }
                '.css'  { 'text/css; charset=utf-8' }
                '.json' { 'application/json; charset=utf-8' }
                '.png'  { 'image/png' }
                default { 'application/octet-stream' }
            }
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            Write-Log "GET $path -> 200 ($($bytes.Length) B)"
        } else {
            $res.StatusCode = 404
            $msg = [Text.Encoding]::UTF8.GetBytes("404 not found: $path")
            $res.OutputStream.Write($msg, 0, $msg.Length)
            Write-Log "GET $path -> 404"
        }
        $res.Close()
    } catch {
        Write-Log "请求处理异常: $($_.Exception.Message)"
        try { $res.Abort() } catch {}
    }

    if (((Get-Date) - $lastBeat).TotalSeconds -ge 60) {
        Write-Log "心跳: $([PW]::ReadAll()) sig=$lastSig"
        $lastBeat = Get-Date
    }
}

# ---------- 收尾 ----------
Write-Log "=== 清理 ==="
try { Send-Pad (New-State 0 0 0 0 0 0 0 'None') } catch {}
try { $listener.Stop(); $listener.Close() } catch {}
try { $pad.Dispose() } catch {}
try { $ctx.Dispose() } catch {}
if (Test-Path $stopFile) { Remove-Item $stopFile -Force -ErrorAction SilentlyContinue }
Write-Log "=== 已退出 ==="
Write-Host "已退出。日志: $logPath"
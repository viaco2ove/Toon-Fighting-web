# 枚举所有可见窗口，并激活 bsk 的 Agent Window
#
# Agent Window 标题通常是「TOON·FIGHTING - Google Chrome」，
# 但 handle 每次会话都变 —— 必须每次重新枚举，不能写死。
#
# 用法：
#   powershell -NoProfile -File win-activate.ps1            # 只列出
#   powershell -NoProfile -File win-activate.ps1 -Activate # 列出并激活第一个含 TOON·FIGHTING 的窗口

param([switch]$Activate)

Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class EW {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
}
"@

$windows = New-Object System.Collections.ArrayList
$cb = [EW+EnumProc]{
  param($h, $l)
  $len = [EW]::GetWindowTextLength($h)
  if ($len -gt 0 -and [EW]::IsWindowVisible($h)) {
    $sb = New-Object System.Text.StringBuilder ($len + 1)
    [void][EW]::GetWindowText($h, $sb, $sb.Capacity)
    $pid2 = 0
    [void][EW]::GetWindowThreadProcessId($h, [ref]$pid2)
    try { $pn = (Get-Process -Id $pid2 -ErrorAction Stop).ProcessName } catch { $pn = '?' }
    [void]$windows.Add([pscustomobject]@{ Handle = $h; Title = $sb.ToString(); Pid = $pid2; Proc = $pn })
  }
  return $true
}
[void][EW]::EnumWindows($cb, [IntPtr]::Zero)

$windows | Format-Table -AutoSize

if ($Activate) {
  # ⚠️ 不要用 Get-Process chrome | MainWindowHandle —— 它只返回**一个**窗口
  #    （通常是「新标签页」那个），bsk 的 Agent Window 是同一 Chrome 进程的
  #    **另一个顶层窗口**，不在 MainWindowHandle 里。必须用 EnumWindows 的结果。
  # 筛选：chrome 进程 + 标题含 'Google Chrome'（Agent Window 标题会变：
  #       TOON·FIGHTING / Ikemen GO / 新标签页…）
  $chrome = $windows | Where-Object { $_.Proc -eq 'chrome' -and $_.Title -like '*Google Chrome*' }
  $target = $chrome | Where-Object { $_.Title -match 'TOON|FIGHTING|Ikemen' } | Select-Object -First 1
  if (-not $target) {
    $target = $chrome | Where-Object { $_.Title -notlike '新标签页*' } | Select-Object -First 1
  }
  if (-not $target) {
    $target = $chrome | Select-Object -First 1
  }
  if ($target) {
    [void][EW]::ShowWindow($target.Handle, 9)
    [void][EW]::BringWindowToTop($target.Handle)
    [void][EW]::SetForegroundWindow($target.Handle)
    Write-Output ("activated: {0} (handle={1})" -f $target.Title, $target.Handle)
  } else {
    Write-Output 'no target window found'
  }
}

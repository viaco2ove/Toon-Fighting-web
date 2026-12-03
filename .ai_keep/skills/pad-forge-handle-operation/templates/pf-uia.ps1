# PadForge UIA 操作骨架
# 必须以管理员运行：
#   Start-Process pwsh -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',$PSScriptRoot\pf-uia.ps1 -Verb RunAs
param(
  [string]$Action   = "dump",            # dump | click | toggle | type | shot
  [string]$Id       = "",                # AutomationId，如 Nav_Devices / Devices_UsedBy_1
  [string]$Name     = "",                # 兜底：按 Name 匹配
  [string]$Text     = "",                # Action=type 时的值
  [int]$RelX        = -1,                # Action=click 且不想用 ID 时的窗口相对坐标
  [int]$RelY        = -1,
  [string]$OutDir   = "$env:TEMP\pf-uia"
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
$log = Join-Path $OutDir "run.log"
function L($s) {
  $line = "$(Get-Date -Format 'HH:mm:ss.fff')  $s"
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
}

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms

Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class W {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, int e);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }

  public static List<IntPtr> WindowsOf(uint target) {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p);
      if (p == target && IsWindowVisible(h)) list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
}
"@

[W]::SetProcessDPIAware() | Out-Null
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
L "admin=$isAdmin action=$Action id=$Id name=$Name"

if (-not $isAdmin) { L "!! 非管理员，UIPI 会拦掉所有操作，退出" ; exit 1 }

# ---------- 1. 找进程与窗口 ----------
$proc = Get-Process PadForge -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $proc) { L "!! PadForge 未运行"; exit 2 }

$best = [IntPtr]::Zero; $bestArea = 0; $bestRect = $null
foreach ($h in [W]::WindowsOf([uint32]$proc.Id)) {
  $r = New-Object W+RECT
  if ([W]::GetWindowRect($h, [ref]$r)) {
    $w = $r.Right - $r.Left; $hh = $r.Bottom - $r.Top
    if ($w * $hh -gt $bestArea) { $bestArea = $w * $hh; $best = $h; $bestRect = $r }
  }
}
if ($best -eq [IntPtr]::Zero) { L "!! 找不到窗口"; exit 3 }

[W]::ShowWindow($best, 9) | Out-Null      # SW_RESTORE，PadForge 常被最小化到 -25984,-25600
Start-Sleep -Milliseconds 400
[W]::SetForegroundWindow($best) | Out-Null
Start-Sleep -Milliseconds 300
$bestRect = New-Object W+RECT; [W]::GetWindowRect($best, [ref]$bestRect) | Out-Null
L ("window hwnd={0} rect={1},{2} {3}x{4}" -f $best, $bestRect.Left, $bestRect.Top, ($bestRect.Right-$bestRect.Left), ($bestRect.Bottom-$bestRect.Top))

# ---------- 2. 拿到 UIA 根 ----------
$rootEl = [System.Windows.Automation.AutomationElement]::RootElement
$pidCond = New-Object System.Windows.Automation.PropertyCondition(
             [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $proc.Id)
$winEl = $rootEl.FindFirst([System.Windows.Automation.TreeScope]::Children, $pidCond)
if (-not $winEl) { L "!! UIA 拿不到窗口（权限不足或窗口是无障碍禁用）"; exit 4 }

function Find-El([string]$automationId, [string]$name) {
  $conds = @()
  if ($automationId) { $conds += New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::AutomationIdProperty, $automationId) }
  if ($name) { $conds += New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::NameProperty, $name) }
  if ($conds.Count -eq 0) { return $null }
  $cond = if ($conds.Count -eq 1) { $conds[0] } else {
    New-Object System.Windows.Automation.AndCondition([System.Windows.Automation.Condition[]]$conds) }
  return $winEl.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
}

# ---------- 3. 执行动作 ----------
switch ($Action) {

  'dump' {
    $path = Join-Path $OutDir "ax-dump.txt"
    if (Test-Path $path) { Remove-Item $path -Force }
    $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
    function Walk($el, $depth) {
      if ($depth -gt 14) { return }
      $b = $el.Current.BoundingRectangle
      $line = ("{0}{1} | id={2} | name={3} | rect={4},{5},{6},{7}" -f ('  ' * $depth),
               $el.Current.ControlType.ProgrammaticName, $el.Current.AutomationId, $el.Current.Name,
               [int]$b.X, [int]$b.Y, [int]$b.Width, [int]$b.Height)
      Add-Content -LiteralPath $path -Value $line -Encoding UTF8
      $c = $walker.GetFirstChild($el)
      while ($c -ne $null) { Walk $c ($depth + 1); $c = $walker.GetNextSibling($c) }
    }
    Walk $winEl 0
    L "dump -> $path ($((Get-Content $path).Count) 行)"
  }

  'click' {
    if ($RelX -ge 0 -and $RelY -ge 0 -and -not $Id) {
      $absX = $bestRect.Left + $RelX; $absY = $bestRect.Top + $RelY
      [W]::SetCursorPos($absX, $absY) | Out-Null; Start-Sleep -Milliseconds 80
      [W]::mouse_event(0x0002,0,0,0,0); Start-Sleep -Milliseconds 60
      [W]::mouse_event(0x0004,0,0,0,0)
      L "coordinate click at $absX,$absY"
      break
    }
    $el = Find-El $Id $Name
    if (-not $el) { L "!! 找不到控件 id=$Id name=$Name"; exit 5 }
    # 依次尝试 Invoke -> SelectionItem -> Toggle，全失败退化到坐标
    $done = $false
    try { $p = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern); $p.Invoke(); $done = $true; L "InvokePattern ok" } catch {}
    if (-not $done) { try { $p = $el.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern); $p.Select(); $done = $true; L "SelectionItemPattern ok" } catch {} }
    if (-not $done) { try { $p = $el.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern); $p.Toggle(); $done = $true; L "TogglePattern ok" } catch {} }
    if (-not $done) {
      $b = $el.Current.BoundingRectangle
      if ($b.Width -gt 0) {
        $absX = [int]($b.X + $b.Width / 2); $absY = [int]($b.Y + $b.Height / 2)
        [W]::SetCursorPos($absX, $absY) | Out-Null; Start-Sleep -Milliseconds 80
        [W]::mouse_event(0x0002,0,0,0,0); Start-Sleep -Milliseconds 60
        [W]::mouse_event(0x0004,0,0,0,0)
        L "no pattern, clicked center $absX,$absY"
      } else { L "!! 控件既无 pattern 也无 BoundingRectangle（自绘控件），需人工给 RelX/RelY" }
    }
    Start-Sleep -Milliseconds 400     # 等界面动画
  }

  'type' {
    $el = Find-El $Id $Name
    if (-not $el) { L "!! 找不到控件"; exit 5 }
    $p = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $p.SetValue($Text)
    L "type '$Text' ok"
  }

  'shot' {
    $n = (Get-ChildItem $OutDir -Filter "shot-*.png" -ErrorAction SilentlyContinue | Measure-Object).Count + 1
    $file = Join-Path $OutDir ("shot-{0:D2}.png" -f $n)
    $w = $bestRect.Right - $bestRect.Left; $h = $bestRect.Bottom - $bestRect.Top
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($bestRect.Left, $bestRect.Top, 0, 0, $bmp.Size)
    $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
    L "shot -> $file"
  }

  default { L "!! 未知 action: $Action" }
}

L "done"
Write-Host "日志: $log"
param([string]$Title = 'Little Fighter 2', [ValidateSet('on', 'off', 'check')][string]$Mode = 'on')
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class WF {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
}
'@
$p = Get-Process | Where-Object { $_.MainWindowTitle -eq $Title } | Select-Object -First 1
if (-not $p) { Write-Error "no window titled '$Title'"; exit 1 }
$h = $p.MainWindowHandle
if ($Mode -ne 'check') {
  if ([WF]::IsIconic($h)) { [WF]::ShowWindow($h, 9) | Out-Null }
  $after = if ($Mode -eq 'on') { [IntPtr]-1 } else { [IntPtr]-2 }
  [WF]::SetWindowPos($h, $after, 0, 0, 0, 0, 0x0013) | Out-Null
}
$r = New-Object WF+RECT
[WF]::GetWindowRect($h, [ref]$r) | Out-Null
$covered = 0; $n = 0
foreach ($fx in 0.05, 0.35, 0.65, 0.95) { foreach ($fy in 0.3, 0.6, 0.9) {
  $pt = New-Object WF+POINT
  $pt.X = [int]($r.L + ($r.R - $r.L) * $fx); $pt.Y = [int]($r.T + ($r.B - $r.T) * $fy)
  $top = [WF]::GetAncestor([WF]::WindowFromPoint($pt), 2)
  $n++; if ($top -ne $h) { $covered++ }
} }
"$covered of $n points covered"

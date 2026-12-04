param([string]$Title = 'Little Fighter 2')
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class W {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int Size; public RECT Monitor, Work; public uint Flags; }
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO i);
  [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr m, int type, out uint x, out uint y);
}
'@
[W]::SetProcessDpiAwarenessContext([IntPtr]-4) | Out-Null
$p = Get-Process | Where-Object { $_.MainWindowTitle -eq $Title } | Select-Object -First 1
if (-not $p) { Write-Error "no window titled '$Title'"; exit 1 }
$h = $p.MainWindowHandle
if ([W]::IsIconic($h)) { Write-Error 'the game window is minimised'; exit 2 }
$r = New-Object W+RECT
[W]::GetClientRect($h, [ref]$r) | Out-Null
$o = New-Object W+POINT
[W]::ClientToScreen($h, [ref]$o) | Out-Null
$m = [W]::MonitorFromWindow($h, 2)
$mi = New-Object W+MONITORINFO
$mi.Size = [Runtime.InteropServices.Marshal]::SizeOf($mi)
[W]::GetMonitorInfo($m, [ref]$mi) | Out-Null
$dx = 0; $dy = 0
[W]::GetDpiForMonitor($m, 0, [ref]$dx, [ref]$dy) | Out-Null
$s = 96.0 / $dx
$x = [math]::Round($mi.Monitor.L + ($o.X - $mi.Monitor.L) * $s)
$y = [math]::Round($mi.Monitor.T + ($o.Y - $mi.Monitor.T) * $s)
"$x $y $([math]::Floor(($r.R - $r.L) * $s)) $([math]::Floor(($r.B - $r.T) * $s))"

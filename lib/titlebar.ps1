# "Terminal title bar" layout, for widget.ps1 (dot-sourced).
#
# The user wanted the usage in the empty part of Windows Terminal's tab bar, where it covers nothing:
# a slim strip painted in the tab bar's own colour, sitting just left of the minimise button. It follows the
# terminal window, and hides when another app is in front (it is topmost, so otherwise it would float over
# that app) or the terminal is minimised. The menu is on the tray icon in this layout.
#
# When the terminal is not in front, the usage lives in the TRAY ICON (two little bars, Claude 5h over 7d, and
# a red dot when the guard has stopped an AI; hover it for all the numbers). That covers nothing. The small
# card in the bottom-left corner is optional (tray menu), off by default: the user found it in the way too.
# (Sitting ON the taskbar doesn't work: Windows 11 draws the taskbar above every topmost window.)

Add-Type -Namespace Widget -Name Term -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
[DllImport("user32.dll")] public static extern IntPtr GetShellWindow();
[DllImport("user32.dll")] public static extern IntPtr GetDesktopWindow();
public struct RECT { public int L, T, R, B; }
'@

$TB_CLASS = 'CASCADIA_HOSTING_WINDOW_CLASS'   # Windows Terminal's top-level window
$TB_CAPTION_W = 142   # minimise / maximise / close, in this process's (unscaled) pixels
$TB_H = 26
$script:tbTerm = [IntPtr]::Zero
$script:tbShown = $false
$script:tbBack = [Drawing.Color]::FromArgb(214, 210, 195)   # re-sampled from the screen as it moves
$script:tbMode = 'term'   # 'term' = in the terminal's tab bar, 'taskbar' = taskbar's left corner
$TASK_ROW = 14
$cardFile = Join-Path $env:USERPROFILE '.claude\usage-widget-card.txt'
$script:cardOn = (Test-Path $cardFile) -and (Get-Content $cardFile -Raw).Trim() -eq 'on'
function Set-Card($on) {
  $script:cardOn = $on
  if ($cardItem) { $cardItem.Checked = $on }
  try { $(if ($on) { 'on' } else { 'off' }) | Set-Content $cardFile } catch {}
}

# The strip itself can be off (the user's choice since 2026-12-22): then only the tray icon and dashboard are left.
$stripFile = Join-Path $env:USERPROFILE '.claude\usage-widget-strip.txt'
$script:stripOn = -not (Test-Path $stripFile) -or (Get-Content $stripFile -Raw).Trim() -ne 'off'
function Set-Strip($on) {
  $script:stripOn = $on
  if ($stripItem) { $stripItem.Checked = $on }
  try { $(if ($on) { 'on' } else { 'off' }) | Set-Content $stripFile } catch {}
}

function Is-Titlebar { $script:layout -eq 'titlebar' }

# Newer Windows Terminal builds use a WinUI window class, so go by the process name as well.
$script:pidNames = @{}
function Is-Terminal($h, $procId) {
  if ((Class-Of $h) -eq $TB_CLASS) { return $true }
  if (-not $script:pidNames.ContainsKey($procId)) {
    $script:pidNames[$procId] = try { (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch { '' }
  }
  return $script:pidNames[$procId] -eq 'WindowsTerminal'
}

function Class-Of($h) {
  $sb = New-Object Text.StringBuilder 128
  [void][Widget.Term]::GetClassName($h, $sb, 128)
  $sb.ToString()
}

# Colours that sit well on whatever colour the tab bar has (light or dark terminal theme).
function Titlebar-Ink {
  $c = $script:tbBack
  $lum = 0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B
  if ($lum -gt 140) {
    # The widget's own blue ink, not black (user: "no black, it looks bad").
    # Labels use $labelInk, not $muted: on this beige, muted blue was ~2.5:1 contrast (too faint); labelInk is ~5:1.
    return @{ ink = $ink; soft = $labelInk
              track = [Drawing.Color]::FromArgb([Math]::Max(0, $c.R - 30), [Math]::Max(0, $c.G - 30), [Math]::Max(0, $c.B - 28)) }
  }
  return @{ ink = [Drawing.Color]::FromArgb(232, 232, 236); soft = [Drawing.Color]::FromArgb(160, 160, 168)
            track = [Drawing.Color]::FromArgb([Math]::Min(255, $c.R + 34), [Math]::Min(255, $c.G + 34), [Math]::Min(255, $c.B + 34)) }
}

function Sample-TabBar($x, $y) {
  try {
    $b = New-Object Drawing.Bitmap 1, 1
    $g = [Drawing.Graphics]::FromImage($b)
    $g.CopyFromScreen($x, $y, 0, 0, (New-Object Drawing.Size(1, 1)))
    $script:tbBack = $b.GetPixel(0, 0)
    $g.Dispose(); $b.Dispose()
  } catch {}
}

function Titlebar-Show($on) {
  if ($on -eq $script:tbShown) { return }
  $script:tbShown = $on
  # 0.99, not 1.0: at exactly 1.0 WinForms stops updating the layered alpha, and the window stayed invisible.
  $form.Opacity = if ($on) { 0.99 } else { 0.0 }
}

# Every 150 ms: which terminal to sit on, and where its tab bar's free end is.
function Set-TbMode($mode) {
  if ($script:tbMode -eq $mode) { return }
  $script:tbMode = $mode
  if ($mode -eq 'taskbar') { $script:tbBack = $bg }   # the card uses the widget's own colours
  Titlebar-Show $false   # repainted at the new size, then shown in place on the next tick
  $form.Invalidate()
}

# A full-screen app in front (video, slides): stay out of the way entirely.
function Is-FullScreen($h) {
  if ($h -eq [Widget.Term]::GetShellWindow() -or $h -eq [Widget.Term]::GetDesktopWindow()) { return $false }
  $cls = Class-Of $h
  if ($cls -in 'Progman', 'WorkerW', 'Shell_TrayWnd') { return $false }
  $r = New-Object Widget.Term+RECT
  [void][Widget.Term]::GetWindowRect($h, [ref]$r)
  $b = [Windows.Forms.Screen]::FromHandle($h).Bounds
  return ($r.L -le $b.Left -and $r.T -le $b.Top -and $r.R -ge $b.Right -and $r.B -ge $b.Bottom) -and -not [Widget.Term]::IsZoomed($h)
}

function Taskbar-Follow {
  $scr = [Windows.Forms.Screen]::PrimaryScreen
  $barH = $scr.Bounds.Bottom - $scr.WorkingArea.Bottom
  if ($barH -lt 24) { Titlebar-Show $false; return }   # taskbar hidden, on the side, or auto-hiding
  $x = $scr.WorkingArea.Left + 8
  $y = $scr.WorkingArea.Bottom - $form.Height - 8
  if ($form.Left -ne $x -or $form.Top -ne $y) {
    $form.Location = New-Object Drawing.Point($x, $y)
  }
  Titlebar-Show $true
}

function Titlebar-Follow {
  if (-not (Is-Titlebar)) { return }
  $fg = [Widget.Term]::GetForegroundWindow()
  $fgPid = [uint32]0
  [void][Widget.Term]::GetWindowThreadProcessId($fg, [ref]$fgPid)
  if ($fgPid -ne $PID -and (Is-Terminal $fg $fgPid)) { $script:tbTerm = $fg }
  elseif ($fgPid -ne $PID) {
    # Another app in front (our own menus don't count): the taskbar corner, unless it is full screen.
    if (-not $script:cardOn -or (Is-FullScreen $fg)) { Titlebar-Show $false; return }
    Set-TbMode 'taskbar'; Taskbar-Follow; return
  }
  $t = $script:tbTerm
  if ($t -eq [IntPtr]::Zero -or -not [Widget.Term]::IsWindow($t) -or [Widget.Term]::IsIconic($t)) {
    if (-not $script:cardOn) { Titlebar-Show $false; return }
    Set-TbMode 'taskbar'; Taskbar-Follow; return
  }
  if ($fgPid -eq $PID -and $script:tbMode -eq 'taskbar') { return }   # our menu opened from the taskbar spot
  if (-not $script:stripOn) { Titlebar-Show $false; return }
  Set-TbMode 'term'

  $r = New-Object Widget.Term+RECT
  [void][Widget.Term]::GetWindowRect($t, [ref]$r)
  # Maximised windows hang their invisible borders off the screen; normal ones keep ~7 px of them at the sides.
  $scr = [Windows.Forms.Screen]::FromHandle($t).Bounds
  if ([Widget.Term]::IsZoomed($t)) { $top = $scr.Top; $right = $scr.Right }
  else { $top = $r.T + 1; $right = $r.R - 7 }
  $tbSync.hwnd = $t

  # Pick the widest version that fits between the tabs and the window buttons; none fits = step aside
  # (the tray icon still has the numbers).
  $end = $right - $TB_CAPTION_W - 6
  $tabs = Tabs-Right $t $r
  $start = if ($null -ne $tabs) { $tabs + 10 } else { $r.L + 320 }
  $room = $end - $start
  # Plan dates outrank the bars: the bars only repeat the numbers, the dates are nowhere else on screen.
  $want = $null
  foreach ($d in 'full+dates', 'compact+dates', 'full', 'compact') { if ((Strip-Width $d) -le $room) { $want = $d; break } }
  if (-not $want) { Titlebar-Show $false; return }
  if ($want -ne $script:tbDensity) {
    $script:tbDensity = $want
    Titlebar-Show $false
    $form.Invalidate()   # repaint at the new width; placed on the next tick
    return
  }
  $x = $end - $form.Width
  $y = $top + 3
  if ($form.Left -ne $x -or $form.Top -ne $y) {
    Titlebar-Show $false   # don't sample our own pixels
    Sample-TabBar ($x - 12) ($top + 2)
    $form.Location = New-Object Drawing.Point($x, $y)
    $form.Invalidate()
  }
  Titlebar-Show $true
}

# ---------- where the tabs end ----------
# The strip must never cover a tab or the + button (user: with 4 tabs it covered the 4th). Windows Terminal
# exposes its tab bar through UI Automation; the "New Tab" split button is the right end of the tabs. A query
# takes ~0.8 s, so it runs in a background runspace every 1.5 s and leaves the answer in $tbSync.
$tbSync = [hashtable]::Synchronized(@{ hwnd = [IntPtr]::Zero; tabsRight = $null; rootL = $null; rootR = $null; at = 0; stop = $false })
$tbRunspace = [runspacefactory]::CreateRunspace()
$tbRunspace.ApartmentState = 'STA'
$tbRunspace.Open()
$tbRunspace.SessionStateProxy.SetVariable('sync', $tbSync)
$tbPs = [powershell]::Create()
$tbPs.Runspace = $tbRunspace
[void]$tbPs.AddScript({
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $byId = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::AutomationIdProperty, 'NewTabButton')
  while (-not $sync.stop) {
    try {
      $h = $sync.hwnd
      if ($h -ne [IntPtr]::Zero) {
        $root = [Windows.Automation.AutomationElement]::FromHandle($h)
        $btn = $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $byId)
        $rr = $root.Current.BoundingRectangle
        $sync.tabsRight = if ($btn) { $btn.Current.BoundingRectangle.Right } else { $null }
        $sync.rootL = $rr.Left; $sync.rootR = $rr.Right; $sync.forHwnd = $h; $sync.at = [Environment]::TickCount
      }
    } catch { $sync.tabsRight = $null }
    Start-Sleep -Milliseconds 1500
  }
})
[void]$tbPs.BeginInvoke()
$form.Add_FormClosed({ $tbSync.stop = $true })

# Where the tabs end, in this window's coordinates, or $null if not known (yet).
function Tabs-Right($t, $r) {
  if ($tbSync.forHwnd -ne $t -or $null -eq $tbSync.tabsRight -or $null -eq $tbSync.rootR) { return $null }
  $physW = $tbSync.rootR - $tbSync.rootL
  if ($physW -le 0) { return $null }
  $scale = ($r.R - $r.L) / $physW   # UI Automation answers in physical pixels; this process is DPI-unaware
  return $r.L + ($tbSync.tabsRight - $tbSync.rootL) * $scale
}

# Strip widths for each density (see Draw-Titlebar), measured off-screen, cached per data update.
$script:tbDensity = 'full+dates'
function Strip-Width($density) {
  $key = "$density|$($script:updatedAt)|$($script:mode)"
  if (-not $script:tbWidthCache) { $script:tbWidthCache = @{} }
  if (-not $script:tbWidthCache.ContainsKey($key)) {
    $b = New-Object Drawing.Bitmap 1, 1
    $g = [Drawing.Graphics]::FromImage($b)
    $script:tbWidthCache[$key] = Draw-Titlebar $g (Get-Sections $script:data $script:mode) $density
    $g.Dispose(); $b.Dispose()
    if ($script:tbWidthCache.Count -gt 20) { $script:tbWidthCache = @{} }
  }
  return $script:tbWidthCache[$key]
}

$tbTimer = New-Object Windows.Forms.Timer
$tbTimer.Interval = 150
$tbTimer.Add_Tick({ Titlebar-Follow })
$tbTimer.Start()

# Leaving the layout: back to normal visibility.
function Titlebar-Leave {
  $script:tbShown = $true
  Apply-SeeThrough
}

# Readable sizes (user: "respect people with weak eyes"): numbers 10 pt semibold, labels 8.5 pt.
$tbName = New-Object Drawing.Font('Segoe UI Semibold', 10)
$tbNum = New-Object Drawing.Font('Segoe UI Semibold', 10)
$tbLabel = New-Object Drawing.Font('Segoe UI', 8.5)
$tbDate = New-Object Drawing.Font('Segoe UI Semibold', 8.5)
# Text versions of red/orange, dark enough to read on the beige tab bar (~5:1). The bright ones stay for bars.
$tbRedText = [Drawing.Color]::FromArgb(176, 20, 44)
$tbOrangeText = [Drawing.Color]::FromArgb(160, 72, 0)

# "Ends 22 Jan" in red or "Renews 17 Jan" in green, dark enough for a light tab bar, light enough for a dark one.
function Draw-StripDate($g, $x, $cancels, $date, $h) {
  $b = $script:tbBack
  $light = (0.299 * $b.R + 0.587 * $b.G + 0.114 * $b.B) -gt 140
  $col = if ($cancels) { if ($light) { $tbRedText } else { [Drawing.Color]::FromArgb(255, 140, 150) } }
         elseif ($light) { [Drawing.Color]::FromArgb(0, 95, 40) } else { [Drawing.Color]::FromArgb(85, 205, 135) }
  $label = Plan-Label $cancels $date
  $g.DrawString($label, $tbDate, (Brush $col), $x, (TextY $g $tbDate 0 $h))
  return $x + (TextW $g $label $tbDate) + 3
}

# One row: [shield] Name  5h ▬ 41%  7d ▬ 66%  |  Codex ...  Returns the width used.
# $density: 'full' = name, window label, bar, %; 'compact' = name and numbers only ("Claude 57 · 68%").
# '+dates' adds each plan's "Ends 22 Jan" / "Renews 17 Jan" (billing.json), and Spotify at the end.
function Draw-Titlebar($g, $sections, $density = $script:tbDensity) {
  $c = Titlebar-Ink
  $dates = $density -like '*+dates'
  $density = $density -replace '\+dates$'
  $g.Clear($script:tbBack)
  $h = $TB_H
  $x = 4
  $first = $true
  foreach ($section in $sections) {
    $name, $usage, $month = $section
    $wins = @(@('5h', $usage.fiveHour, $false), @('7d', $usage.weekly, $true) | Where-Object { $_[1] })
    if (-not $wins.Count) { continue }
    if (-not $first) { $g.FillRectangle((Brush $c.soft), ($x + 3), 7, 1, ($h - 14)); $x += 12 }
    $first = $false
    $x = Draw-GuardMark $g $x 0 $name $h
    $g.DrawString($name, $tbName, (Brush $c.ink), ($x - 2), (TextY $g $tbName 0 $h))
    $x += (TextW $g $name $tbName) + 3
    $stale = Is-Stale $usage
    foreach ($w in $wins) {
      $label, $win, $weekly = $w
      if ($density -eq 'compact') {
        if ($w -ne $wins[0]) { $g.DrawString('·', $tbNum, (Brush $c.soft), ($x - 3), (TextY $g $tbNum 0 $h)); $x += 5 }
        $txt = "$($win.pct)%" + $(if ($stale) { '?' })
        $pc = if ($stale) { $c.soft } elseif ($win.pct -ge 90) { $tbRedText } elseif ((Window-Color $win $weekly) -eq $warn) { $tbOrangeText } else { $c.ink }
        $g.DrawString($txt, $tbNum, (Brush $pc), ($x - 2), (TextY $g $tbNum 0 $h))
        $x += (TextW $g $txt $tbNum) + 1
        continue
      }
      if ($win.span) { $label = $win.span }
      $g.DrawString($label, $tbLabel, (Brush $c.soft), $x, (TextY $g $tbLabel 0 $h))
      $x += (TextW $g $label $tbLabel) + 1
      $barY = [int]($h / 2) - 3
      Fill-Pill $g $c.track $x $barY 30 7
      $col = if ($stale) { $c.soft } else { Window-Color $win $weekly }
      Fill-Pill $g $col $x $barY ([int](30 * [Math]::Min(100, $win.pct) / 100)) 7
      if (-not $stale) { Draw-PaceTick $g $x $barY 30 $win $weekly $script:tbBack }
      $x += 33
      $txt = "$($win.pct)%" + $(if ($stale) { '?' })
      $pc = if ($stale) { $c.soft } elseif ($win.pct -ge 90) { $tbRedText } else { $c.ink }
      $g.DrawString($txt, $tbNum, (Brush $pc), ($x - 2), (TextY $g $tbNum 0 $h))
      $x += (TextW $g $txt $tbNum) + 3
      # Only when it will run out before it resets: "full ~Fri 2PM".
      if (-not $stale -and $win.pace.fullAt) {
        $txt = 'full ~' + (At-Text $win.pace.fullAt)
        $b = $script:tbBack
        $fc = if ((0.299 * $b.R + 0.587 * $b.G + 0.114 * $b.B) -gt 140) { $tbOrangeText } else { $warn }
        $g.DrawString($txt, $tbDate, (Brush $fc), ($x - 1), (TextY $g $tbDate 0 $h))
        $x += (TextW $g $txt $tbDate) + 3
      }
    }
    if ($dates -and $month) { $x = Draw-StripDate $g ($x + 2) $month.cancels (Month-Info $month).plan $h }
  }
  $s = $script:data.spotify
  if ($dates -and $s -and -not $first) {
    $g.FillRectangle((Brush $c.soft), ($x + 3), 7, 1, ($h - 14)); $x += 12
    $g.DrawString($s.name, $tbName, (Brush $c.ink), ($x - 2), (TextY $g $tbName 0 $h))
    $x = Draw-StripDate $g ($x + (TextW $g $s.name $tbName) + 1) $s.cancels (Spotify-Date) $h
  }
  if ($first) {
    $g.DrawString('Usage: loading…', $tbLabel, (Brush $c.soft), $x, (TextY $g $tbLabel 0 $h))
    $x += (TextW $g 'Usage: loading…' $tbLabel)
  }
  return $x + 6
}

# Taskbar corner: two readable rows (9 pt semibold) in the empty space left of the Start button.
#   Claude 46% · 67%
#   Codex 0%   Gemini 100%
# No bars or shields here (too small to read); a product the guard has stopped is written in red, and a
# window going fast gets its number in orange. Returns @(width, height).
$tkFont = New-Object Drawing.Font('Segoe UI Semibold', 9)
function Draw-TaskbarCorner($g, $sections) {
  $c = Titlebar-Ink
  $g.Clear($bg)
  $rowH = 20
  $items = @()
  foreach ($sec in $sections) {
    $name, $usage, $month = $sec
    if (-not $usage -or -not ($usage.fiveHour -or $usage.weekly)) { continue }
    $items += , @($name, $usage)
  }
  $rows = if ($items.Count -le 1) { , $items } else { @((, @($items[0])), @($items | Select-Object -Skip 1)) }
  $w = 40; $y = 4
  foreach ($row in $rows) {
    $x = 10
    foreach ($it in $row) {
      $name, $usage = $it
      $gd = Guard-Of $name
      $nameCol = if ($gd -and $gd.state -eq 'blocking') { $tbRedText } else { $c.ink }
      if ($x -gt 10) { $x += 10 }
      $g.DrawString($name, $tkFont, (Brush $nameCol), $x, (TextY $g $tkFont $y $rowH))
      $x += (TextW $g $name $tkFont)
      $stale = Is-Stale $usage
      $parts = @(@($usage.fiveHour, $false), @($usage.weekly, $true) | Where-Object { $_[0] })
      for ($i = 0; $i -lt $parts.Count; $i++) {
        $win, $weekly = $parts[$i]
        if ($i) { $g.DrawString('·', $tkFont, (Brush $c.soft), ($x - 2), (TextY $g $tkFont $y $rowH)); $x += 6 }
        $txt = "$($win.pct)%" + $(if ($stale) { '?' })
        $col = if ($stale) { $c.soft } elseif ($win.pct -ge 90) { $tbRedText } elseif ((Window-Color $win $weekly) -eq $warn) { $tbOrangeText } else { $c.ink }
        $g.DrawString($txt, $tkFont, (Brush $col), ($x - 1), (TextY $g $tkFont $y $rowH))
        $x += (TextW $g $txt $tkFont) - 2
      }
    }
    $w = [Math]::Max($w, $x + 12)
    $y += $rowH
  }
  return @($w, ($y + 4))
}

# ---------- tray icon as a gauge ----------
Add-Type -Namespace Widget -Name Icons -MemberDefinition '[DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr h);'
$script:trayHicon = [IntPtr]::Zero

# Two thick bars: Claude 5h (top) and 7d (bottom), in the same blue / orange / red as everywhere else, on a
# soft rounded backing so they read on a light or dark taskbar. A red dot when the guard has stopped any AI.
function Update-TrayIcon {
  $d = $script:data
  if (-not $d -or -not $d.claude) { return }
  $bmp = New-Object Drawing.Bitmap 32, 32
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([Drawing.Color]::Transparent)
  $back = New-Object Drawing.Drawing2D.GraphicsPath
  $back.AddArc(0, 0, 10, 10, 180, 90); $back.AddArc(22, 0, 10, 10, 270, 90)
  $back.AddArc(22, 22, 10, 10, 0, 90); $back.AddArc(0, 22, 10, 10, 90, 90); $back.CloseFigure()
  $g.FillPath((Brush ([Drawing.Color]::FromArgb(235, 234, 245, 255))), $back)
  $trackC = [Drawing.Color]::FromArgb(190, 205, 225)
  $rows = @(@($d.claude.fiveHour, $false, 6), @($d.claude.weekly, $true, 18))
  foreach ($r in $rows) {
    $win, $weekly, $y = $r
    Fill-Pill $g $trackC 4 $y 24 8
    if ($win) {
      $col = if (Is-Stale $d.claude) { $muted } else { Window-Color $win $weekly }
      Fill-Pill $g $col 4 $y ([int](24 * [Math]::Min(100, $win.pct) / 100)) 8
    }
  }
  $blocked = $false
  foreach ($k in 'claude', 'codex', 'gemini') { if ($d.guard.$k.state -eq 'blocking') { $blocked = $true } }
  if ($blocked) {
    $g.FillEllipse((Brush ([Drawing.Color]::White)), 21, -1, 12, 12)
    $g.FillEllipse((Brush $danger), 23, 1, 8, 8)
  }
  $g.Dispose()
  $h = $bmp.GetHicon()
  $tray.Icon = [Drawing.Icon]::FromHandle($h)
  if ($script:trayHicon -ne [IntPtr]::Zero) { [void][Widget.Icons]::DestroyIcon($script:trayHicon) }
  $script:trayHicon = $h
  $bmp.Dispose()
}

# Warning you before you hit a limit, for widget.ps1 (dot-sourced; uses its $tray, $script:data and Is-Stale).
#
# A monitor you have to look at only helps when you look at it. The point of watching a limit is to hear about
# it before it stops you, so the tray icon says so once at 80% and once at 95%, for each product and each window.
#
# Nothing is fetched for this: it reads the numbers that just arrived. Right-click -> "Warn me near the limit"
# turns the 80 / 95% and guard notices off, remembered in ~\.claude\usage-widget-warn.txt. "Is back" and plan date
# notices come either way: they are rare, and the user asked for them while that switch was off.

$warnFile = Join-Path $env:USERPROFILE '.claude\usage-widget-warn.txt'
$alertFile = Join-Path $env:USERPROFILE '.claude\usage-widget-alerts.txt'
$ALERT_AT = 95, 80   # highest first: crossing straight past 80 to 95 warns once, at 95
$KEEP_KEYS = 40

$script:warnOn = -not (Test-Path $warnFile) -or (Get-Content $warnFile -Raw).Trim() -ne 'off'

# Which warnings have already been given, kept on disk so a restart doesn't repeat them. A key carries the
# window's reset time, so the next window is a clean slate without anything having to expire the file.
$script:fired = [ordered]@{}   # ordered, so trimming to $KEEP_KEYS drops the oldest
if (Test-Path $alertFile) {
  foreach ($line in (Get-Content $alertFile)) { if ($line) { $script:fired[$line] = $true } }
}

function Remember-Alert($key) {
  $script:fired[$key] = $true
  try { ($script:fired.Keys | Select-Object -Last $KEEP_KEYS) | Set-Content $alertFile } catch {}
}

function Forget-Alerts($pattern) {
  $gone = @($script:fired.Keys | Where-Object { $_ -match $pattern })
  if (-not $gone.Count) { return }
  foreach ($key in $gone) { $script:fired.Remove($key) }
  try { @($script:fired.Keys) | Set-Content $alertFile } catch {}
}

# A window you were warned about has room again, on time or reset early: say so, and forget its warnings so they
# can fire again (their key holds the reset time, which an early reset doesn't change).
$BACK_BELOW = 50
function Check-Back($name, $label, $win, $kind) {
  if (-not $win -or $null -eq $win.pct -or $win.pct -ge $BACK_BELOW) { return }
  $keys = @($script:fired.Keys | Where-Object { $_ -match "^$name\|$kind\|\d+\|" })
  if (-not $keys.Count) { return }
  # Warnings from long ago are only cleaned up: a reset more than a day old is not news.
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $news = @($keys | Where-Object { $at = 0.0; [double]::TryParse($_.Split('|')[3], [ref]$at) -and $at -gt ($now - 86400) })
  Forget-Alerts "^($name\|$kind|guard\|$name\|$(if ($win.span) { $win.span } elseif ($kind -eq 'fiveHour') { '5-hour' } else { 'weekly' }))\|"
  if ($news.Count) { $tray.ShowBalloonTip(10000, "$name is back", "The $label limit has reset: $($win.pct)% used.", 'Info') }
}

# Another account signed in: its lower numbers are not a reset, and the old account's warnings don't apply.
function Check-Account($name) {
  $since = $script:data.accounts.($name.ToLower())
  if (-not $since) { return }
  $key = "account|$name|$([long]$since)"
  if ($script:fired.Contains($key)) { return }
  Forget-Alerts "^($name|guard\|$name|account\|$name)\|"
  Remember-Alert $key
}

# A plan ends or renews within three days: once per date.
$PLAN_DAYS = 3
function Check-Plan($name, $cancels, $date, $price) {
  $days = ($date.Date - (Get-Date).Date).Days
  if ($days -lt 0 -or $days -gt $PLAN_DAYS) { return }
  $key = "plan|$name|$($date.ToString('yyyy-MM-dd'))|$cancels"
  if ($script:fired.Contains($key)) { return }
  Remember-Alert $key
  $when = if ($days -eq 0) { 'Today' } elseif ($days -eq 1) { 'Tomorrow' } else { "In $days days" }
  $what = if ($cancels) { 'It is cancelled, so it stops then.' } else { 'It renews by itself' + $(if ($price) { " ($price)" }) + '.' }
  $tray.ShowBalloonTip(10000, "${name}: $(Plan-Label $cancels $date)", "$when. $what", 'Info')
}

function Set-Warn($on) {
  $script:warnOn = $on
  $warnItem.Checked = $on
  try { $(if ($on) { 'on' } else { 'off' }) | Set-Content $warnFile }  catch {}
}

# Called after every poll. Both products are checked whatever the widget is showing: a warning you didn't get
# because of a display setting is the worst kind.
function Check-Alerts {
  if (-not $script:data) { return }
  foreach ($section in (Get-Sections $script:data 'both')) {
    $name, $usage, $month = $section
    if ($month) { Check-Plan $name $month.cancels (Month-Info $month).plan $null }
    # Out-of-date numbers are last-known, and a stale 95% would fire the moment the widget starts offline.
    if (-not $usage -or (Is-Stale $usage)) { continue }
    Check-Account $name
    foreach ($w in @(@('session', $usage.fiveHour, 'fiveHour'), @('weekly', $usage.weekly, 'weekly'))) {
      if ($w[1].span) { $w[0] = $w[1].span -replace 'd$', '-day' -replace 'h$', '-hour' }   # Codex: "7-day", "30-day"
      Check-Back $name $w[0] $w[1] $w[2]
      Check-Window $name $w[0] $w[1] $w[2]
    }
  }
  $gp = $script:data.geminiPlan
  if ($gp) { Check-Plan 'Gemini' $gp.cancels ([DateTime]::ParseExact($gp.planDate, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)) $null }
  if ($script:data.spotify) { Check-Plan $script:data.spotify.name $script:data.spotify.cancels (Spotify-Date) $script:data.spotify.price }
  if ($script:warnOn) { Check-GuardAlerts }
}

# The usage guard (usage-guard.js) has just stopped an AI and told it to write a summary: say so once per window,
# with where the summary goes. Uses the same once-only memory as the 80/95% warnings.
function Check-GuardAlerts {
  $gds = $script:data.guard
  if (-not $gds) { return }
  foreach ($p in @(@('Claude', 'claude'), @('Codex', 'codex'), @('Gemini', 'gemini'))) {
    $gd = $gds.($p[1])
    if (-not $gd -or $gd.state -ne 'blocking') { continue }
    $u = $script:data.($p[1])
    $win = Guard-Window $gd $u
    $key = "guard|$($p[1])|$($gd.window)|$($win.resetsAt)"
    if ($script:fired[$key]) { continue }
    Remember-Alert $key
    $tray.ShowBalloonTip(10000, "$($p[0]) stopped at $($gd.pct)% (usage guard)",
      "It was told to write a summary to .claude\usage-stops. Type 继续用 in its chat to go on.", 'Info')
  }
}

function Check-Window($name, $label, $win, $kind) {
  if (-not $win -or $null -eq $win.pct) { return }
  foreach ($level in $ALERT_AT) {
    if ($win.pct -lt $level) { continue }
    $key = "$name|$kind|$level|$($win.resetsAt)"
    if ($script:fired[$key]) { return }   # already warned at this level in this window
    Remember-Alert $key
    # Crossing straight to 95% also settles the 80% warning, so it can't arrive afterwards.
    foreach ($lower in $ALERT_AT) { if ($lower -lt $level) { Remember-Alert "$name|$kind|$lower|$($win.resetsAt)" } }
    $reset = Reset-Text $win.resetsAt ($kind -eq 'weekly' -or $win.span -match 'd$')
    if (-not $script:warnOn) { return }   # still remembered above: Check-Back needs to know it was nearly full
    $tray.ShowBalloonTip(10000, "$name $label limit $($win.pct)% used", "It $reset.", 'Warning')
    return
  }
}

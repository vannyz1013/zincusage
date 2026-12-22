# Reading the widget at a glance, for widget.ps1 (dot-sourced).
#
# Ideas taken from other usage monitors (usage-monitor-for-claude, CodexBar, usage-bar):
#   - a time marker on every bar: how much of the window has passed. Fill past the marker = using faster than
#     the window allows, so 63% weekly with 6 days gone is fine and 63% with 1 day gone is not.
#   - one plain sentence on top that says the most important thing, instead of a legend.
#   - a short "back in 2h10m" next to each number.

# Window length in seconds: from its span label ("30d", "5h") or the slot it sits in.
function Window-Seconds($win, $weekly) {
  if ($win.span -match '^(\d+)([hd])$') { return [int]$Matches[1] * $(if ($Matches[2] -eq 'h') { 3600 } else { 86400 }) }
  if ($weekly) { return 7 * 86400 }
  return 5 * 3600
}

# The window the guard stopped on: named by its span ("7d", "30d") when it has one, else by its place.
function Guard-Window($gd, $u) {
  if ($gd.window -eq '5-hour' -or ($u.fiveHour.span -and $u.fiveHour.span -eq $gd.window)) { return $u.fiveHour }
  return $u.weekly
}

# Share of the window already gone (0..1), or $null when unknown (no reset time).
function Elapsed-Fraction($win, $weekly) {
  if (-not $win -or -not $win.resetsAt) { return $null }
  $len = Window-Seconds $win $weekly
  # Reset early (lib\history.js): the window really runs from there, not from a full length before its reset.
  if ($win.startedAt) { $len = [Math]::Max(1.0, [double]$win.resetsAt - [double]$win.startedAt) }
  $left = [double]$win.resetsAt - [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  if ($left -le 0) { return $null }
  # 1.0 / 0.0, not 1 / 0: with an int first argument PowerShell picks Math.Max(int, int) and rounds 0.43 to 0.
  return [Math]::Min(1.0, [Math]::Max(0.0, [double]($len - $left) / $len))
}

# Ahead of pace: clearly more used than time gone (10 points of slack, and not in the first minutes).
function Ahead-Of-Pace($win, $weekly) {
  $f = Elapsed-Fraction $win $weekly
  if ($null -eq $f -or $f -lt 0.05) { return $false }
  return ($win.pct -ge 30) -and ($win.pct -gt (100 * $f + 10))
}

# Bar / number colour: red at the guard's limit, orange when ahead of pace (or 80%+), else calm blue.
function Window-Color($win, $weekly) {
  if (-not $win) { return $muted }
  if ($win.pct -ge 90) { return $danger }
  if ($win.pct -ge 80 -or (Ahead-Of-Pace $win $weekly)) { return $warn }
  return $accent
}

# "2h10m", "45m", "3d 4h", "Mon" style countdown to a reset; '' when there is none.
function Short-Until($resetsAt) {
  if (-not $resetsAt) { return '' }
  $s = [double]$resetsAt - [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  if ($s -le 0) { return 'now' }
  if ($s -lt 3600) { return "$([int][Math]::Ceiling($s / 60))m" }
  if ($s -lt 86400) { return "$([int][Math]::Floor($s / 3600))h$('{0:00}' -f [int][Math]::Floor(($s % 3600) / 60))m" }
  $d = [int][Math]::Floor($s / 86400); $h = [int][Math]::Floor(($s % 86400) / 3600)
  return "${d}d ${h}h"
}

# The marker itself: a small notch cut into the bar at the elapsed point ($cut = the colour behind the bar).
# A dark line across the bar read as a drawing glitch; a gap reads as a mark.
function Draw-PaceTick($g, $x, $barY, $barW, $win, $weekly, $cut = $bg) {
  $f = Elapsed-Fraction $win $weekly
  if ($null -eq $f -or $f -le 0.02 -or $f -ge 0.98) { return }
  $tx = [int]($x + $barW * $f)
  $g.FillRectangle((Brush $cut), $tx, ($barY - 1), 2, 8)
}

# Number colour: plain ink, red only at the guard's limit. Colouring every number orange was noise:
# the bar's colour already says "going fast".
function Number-Color($win, $ink0 = $ink) {
  if ($win -and $win.pct -ge 90) { return $danger }
  return $ink0
}

# The headline: the one thing worth knowing right now, and its colour.
function Glance-Headline($d) {
  if (-not $d) { return @('Loading usage…', $muted) }
  $names = @{ claude = 'Claude'; codex = 'Codex'; gemini = 'Gemini' }
  # 1. Something stopped by the usage guard.
  foreach ($k in 'claude', 'codex', 'gemini') {
    $gd = $d.guard.$k
    if ($gd -and $gd.state -eq 'blocking') {
      $u = $d.$k
      $win = Guard-Window $gd $u
      $back = if ($win.resetsAt) { ' · back in ' + (Short-Until $win.resetsAt) } else { '' }
      return @("$($names[$k]) stopped at $($gd.pct)%$back", $danger)
    }
  }
  # 2. The window closest to trouble (80%+, or ahead of pace).
  $worst = $null
  foreach ($k in 'claude', 'codex', 'gemini') {
    foreach ($w in @(@($d.$k.fiveHour, $false, '5h'), @($d.$k.weekly, $true, '7d'))) {
      $win = $w[0]
      if (-not $win) { continue }
      if ($win.pct -ge 80 -or (Ahead-Of-Pace $win $w[1])) {
        if (-not $worst -or $win.pct -gt $worst[1].pct) { $worst = @($k, $win, $(if ($win.span) { $win.span } else { $w[2] })) }
      }
    }
  }
  if ($worst) {
    return @("$($names[$worst[0]]) $($worst[2]) $($worst[1].pct)% · going fast", $warn)
  }
  # 3. All fine: say when the soonest window refills.
  $soon = $null
  foreach ($k in 'claude', 'codex') {
    foreach ($win in @($d.$k.fiveHour, $d.$k.weekly)) {
      if ($win -and $win.resetsAt -and $win.pct -gt 0 -and (-not $soon -or $win.resetsAt -lt $soon)) { $soon = $win.resetsAt }
    }
  }
  $tail = if ($soon) { ' · next reset in ' + (Short-Until $soon) } else { '' }
  return @("All good$tail", $labelInk)
}

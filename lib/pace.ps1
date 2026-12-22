# "At this rate" for widget.ps1's details panel (dot-sourced; uses Until-Text from lib\countdown.ps1).
#
# A percentage answers "how much have I used", not the question you actually have, which is "will I run out
# before this resets". 88% with six days still to go is a problem; 88% with two hours to go is not. Both look
# the same on the bar, so the difference goes in Details, where there is room to say it in words.
#
# The maths is in lib\history.js (pace): mostly the recent rate (last 45 minutes, or last day for long windows),
# steadied by the average since the window started. It assumes the next hours look like the last ones, so it is always worded as an estimate.

function At-Text($unix) {
  $at = [DateTimeOffset]::FromUnixTimeSeconds([long]$unix).LocalDateTime
  # A weekday alone is ambiguous a week or more ahead (Codex's 30-day window).
  $days = ($at.Date - (Get-Date).Date).Days
  $fmt = if ($days -ge 7) { 'd MMM' } elseif ($days) { 'ddd h:mm tt' } else { 'h:mm tt' }
  return $at.ToString($fmt, [Globalization.CultureInfo]::InvariantCulture)
}

# One indented line for the details panel, or $null when there is nothing honest to say yet.
function Pace-Line($win) {
  if (-not $win) { return $null }
  if ($win.pct -ge 100) { return '    At this rate: nothing left until it resets' }
  if (-not $win.pace) { return $null }
  if ($win.pace.fullAt) { return "    At this rate: full about $(At-Text $win.pace.fullAt) ($(Until-Text $win.pace.fullAt)), before it resets" }
  return "    At this rate: about $($win.pace.atReset)% by the reset"
}

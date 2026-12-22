# The usage guard (usage-guard.js) per product, from usage-json.js's "guard" field.
# A small shield after the product name: blue = armed, red = blocking (over the limit, agent told to stop and
# summarise), orange = over the limit but the user typed the override word. No shield = hook not installed.

function Guard-Of($name) {
  if (-not $script:data -or -not $script:data.guard) { return $null }
  $key = ($name -split ' ')[0].ToLower()
  return $script:data.guard.$key
}

function Guard-Color($state) {
  switch ($state) {
    'blocking' { return $danger }
    'overridden' { return $warn }
    'ok' { return $accent }
  }
  return $null
}

# Draws the shield in a row starting at $y ($rh tall) and returns the x after it. Nothing drawn, $x unchanged,
# when the guard is not installed for this product.
function Draw-GuardMark($g, $x, $y, $name, $rh = $script:rowH) {
  $gd = Guard-Of $name
  if (-not $gd) { return $x }
  $color = Guard-Color $gd.state
  if (-not $color) { return $x }
  $w = 9; $h = 11
  $top = [int]($y + ($rh - $h) / 2)
  $pts = [Drawing.PointF[]]@(
    (New-Object Drawing.PointF($x, ($top + 1))),
    (New-Object Drawing.PointF(($x + $w / 2), $top)),
    (New-Object Drawing.PointF(($x + $w), ($top + 1))),
    (New-Object Drawing.PointF(($x + $w), ($top + $h * 0.5))),
    (New-Object Drawing.PointF(($x + $w / 2), ($top + $h))),
    (New-Object Drawing.PointF($x, ($top + $h * 0.5)))
  )
  $g.FillPolygon((Brush $color), $pts)
  if ($gd.state -eq 'blocking') {
    # A white bar across the red shield: "stopped".
    $g.FillRectangle((Brush ([Drawing.Color]::White)), ($x + 2), ($top + 4), ($w - 4), 2)
  }
  return $x + $w + 4
}

# Details-panel lines, one per product (Gemini too, though it has no bars on the widget).
function Guard-TooltipLines {
  $gds = $script:data.guard
  if (-not $gds) { return @() }
  $lines = @('Usage guard (stops the agent and writes a summary at the limit; type 继续用 to go on):')
  foreach ($p in @(@('Claude', 'claude'), @('Codex', 'codex'), @('Gemini (agy)', 'gemini'))) {
    $gd = $gds.($p[1])
    if (-not $gd) { continue }
    $text = switch ($gd.state) {
      'ok' { "armed, stops at 5h $($gd.limits.fiveHour)% / 7d $($gd.limits.weekly)%" }
      'blocking' { "STOPPED - $($gd.window) at $($gd.pct)% (limit $($gd.limit)%)" }
      'overridden' { "over the limit ($($gd.window) $($gd.pct)%) but continued by you" + $(if ($gd.overrideUntil) { ' until ' + [DateTimeOffset]::FromUnixTimeSeconds([long]$gd.overrideUntil).LocalDateTime.ToString('ddd h:mm tt', [Globalization.CultureInfo]::InvariantCulture) }) }
      default { 'not installed' }
    }
    $lines += "  $($p[0]): $text"
  }
  return $lines
}

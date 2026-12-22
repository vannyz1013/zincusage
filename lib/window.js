// A usage window: { pct, resetsAt } (resetsAt = unix seconds).
// A window whose reset time has passed is back at 0%.
function makeWindow(pct, resetsAt, now = Date.now() / 1000, span) {
  if (pct == null) return null;
  const w = (resetsAt && resetsAt < now) ? { pct: 0, resetsAt: null } : { pct: Math.round(pct), resetsAt: resetsAt || null };
  if (span) w.span = span;
  return w;
}

const lengthLabel = (seconds) => (seconds < 86400 ? `${Math.round(seconds / 3600)}h` : `${Math.round(seconds / 86400)}d`);

// Which slot a window of this length goes in, and its label when that isn't the slot's usual "5h" / "7d".
// Codex's Go plan has one 30-day window and no 5-hour one: it was drawn as "5h" with a reset a month away.
function slotFor(seconds) {
  if (!seconds) return { slot: null, span: null };
  const label = lengthLabel(seconds);
  const slot = seconds <= 6 * 3600 ? 'fiveHour' : 'weekly';
  return { slot, span: label === (slot === 'fiveHour' ? '5h' : '7d') ? null : label };
}

// Codex's windows by their real length: one of 5h / 7d / 30d, or two of them. The longer one sits in `weekly`.
// 7d and 30d together would both belong there and hide each other, so then the shorter one takes the other
// place, labelled with its own length (`span`). Readers must go by span, not by the place.
//   list: [{ seconds, fallback, win }]   fallback: the place when the length is unknown
function placeWindows(list) {
  const out = { fiveHour: null, weekly: null };
  const all = list.filter((x) => x.win).map((x) => ({ ...x, ...slotFor(x.seconds) }));
  const clash = all.length === 2 && all[0].slot && all[0].slot === all[1].slot;
  if (clash) all.sort((a, b) => a.seconds - b.seconds);
  all.forEach((x, i) => {
    const place = clash ? ['fiveHour', 'weekly'][i] : x.slot || x.fallback;
    const span = clash && place !== x.slot ? lengthLabel(x.seconds) : x.span;
    out[place] = span ? { ...x.win, span } : x.win;
  });
  return out;
}

const windowSeconds = (slot, win) => {
  const m = /^(\d+)([hd])$/.exec(win.span || '');
  if (m) return m[1] * (m[2] === 'h' ? 3600 : 86400);
  return slot === 'fiveHour' ? 5 * 3600 : 7 * 86400;
};

// The tighter of two buckets from ONE answer (agy reports several per window). Not for readings taken at
// different times: a plan can be reset early, so there the later reading wins (lib/usage.js newest).
// Sources disagree on sub-second reset times, hence the tolerance.
function laterWindow(a, b) {
  if (!a || !b) return a || b;
  if (a.resetsAt && b.resetsAt && Math.abs(a.resetsAt - b.resetsAt) > 600) {
    return a.resetsAt > b.resetsAt ? a : b;
  }
  return a.pct >= b.pct ? a : b;
}

module.exports = { makeWindow, laterWindow, placeWindows, windowSeconds };

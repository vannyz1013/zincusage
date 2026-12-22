// Usage over time: ~/.claude/usage-history.jsonl, one line at most every 5 minutes while the widget runs, kept 60 days.
//   { t, claude: { since, fiveHour: [pct, resetsAt, span?], weekly: [...] }, codex: {...}, gemini: {...} }
// Also what only history can tell: whether the current window was reset early, and so the real pace.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { accountSince } = require('./account');
const { windowSeconds } = require('./window');

const FILE = path.join(os.homedir(), '.claude', 'usage-history.jsonl');
const EVERY_S = 300;
const KEEP_S = 60 * 86400;
const STALE_S = 900; // an older reading is last-known, not a measurement
const AGENTS = ['claude', 'codex', 'gemini'];
const SLOTS = ['fiveHour', 'weekly'];

function readHistory(sinceS = 0) {
  let text;
  try { text = fs.readFileSync(FILE, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try { const r = JSON.parse(line); if (r.t >= sinceS) out.push(r); } catch {} // a half-written line
  }
  return out;
}

function record(usage, history, now = Date.now() / 1000) {
  const last = history[history.length - 1];
  if (last && now - last.t < EVERY_S - 5) return;
  const row = { t: Math.round(now) };
  for (const a of AGENTS) {
    const u = usage[a];
    if (!u || !u.asOf || now - u.asOf > STALE_S) continue;
    row[a] = a === 'gemini' ? {} : { since: accountSince(a) };
    for (const s of SLOTS) if (u[s]) row[a][s] = [u[s].pct, u[s].resetsAt, ...(u[s].span ? [u[s].span] : [])];
  }
  if (!AGENTS.some((a) => row[a])) return;
  history.push(row);
  try {
    // Trim once the oldest line is a day past its time, so the file isn't rewritten every 5 minutes.
    if (history[0].t < now - KEEP_S - 86400) {
      const keep = history.filter((r) => r.t >= now - KEEP_S);
      fs.writeFileSync(`${FILE}.tmp`, keep.map((r) => JSON.stringify(r)).join('\n') + '\n');
      fs.renameSync(`${FILE}.tmp`, FILE);
    } else fs.appendFileSync(FILE, JSON.stringify(row) + '\n');
  } catch {}
}

// This window's own samples, oldest first: [{ at, pct, since }]. Found by reset time, not place: a window can
// change places when Codex adds or drops another one.
function samplesOf(agent, slot, win, history) {
  if (!win.resetsAt) return [];
  const mine = (p) => p && p[1] && Math.abs(p[1] - win.resetsAt) <= 600;
  const out = [];
  for (const r of history) {
    const p = r[agent] && [r[agent][slot], ...SLOTS.map((s) => r[agent][s])].find(mine);
    if (p) out.push({ at: r.t, pct: p[0], since: r[agent].since });
  }
  return out;
}

// If this window was reset early (the % fell while the reset time stayed): the sample just after it, else null.
const DROP = 3;
function earlyReset(samples) {
  let found = null;
  samples.forEach((s, i) => {
    const prev = samples[i - 1];
    if (prev && prev.since === s.since && s.pct <= prev.pct - DROP) found = s;
  });
  return found;
}

// How fast it is going lately, in % per second: over the last 45 minutes of a 5-hour window, the last day of a
// longer one (a shorter look would take every night for the end of the week). null without samples that far back.
function recentRate(win, early, samples, short, now) {
  const look = short ? 45 * 60 : 86400;
  const last = samples[samples.length - 1];
  const usable = samples.filter((s) => s.since === last.since && (!early || s.at >= early.at) && now - s.at >= look * 2 / 3 && now - s.at <= look * 2);
  if (!usable.length) return null;
  const from = usable.reduce((a, b) => (Math.abs(now - b.at - look) < Math.abs(now - a.at - look) ? b : a));
  return Math.max(0, win.pct - from.pct) / (now - from.at);
}

// "At this rate": { atReset } = % by the reset, or { fullAt } if it runs out before that. null when it is too
// early to say (one busy hour at the start of a week would project to anything).
// The rate is mostly the recent one, so a break or a sprint shows quickly; the average since the window started
// keeps it from swinging, and is used alone until there is enough history.
const RECENT_SHARE = { short: 0.75, long: 0.5 };
function pace(slot, win, early, samples, now = Date.now() / 1000) {
  if (!win.resetsAt || win.resetsAt <= now || win.pct <= 0 || win.pct >= 100) return null;
  const length = windowSeconds(slot, win);
  const short = length <= 6 * 3600;
  const from = early || { at: win.resetsAt - length, pct: 0 };
  const elapsed = now - from.at;
  if (elapsed < (short ? 900 : 12 * 3600)) return null;
  const average = Math.max(0, win.pct - from.pct) / elapsed;
  const recent = recentRate(win, early, samples, short, now);
  const share = recent === null ? 0 : RECENT_SHARE[short ? 'short' : 'long'];
  const perSecond = share * (recent || 0) + (1 - share) * average;
  const atReset = win.pct + perSecond * (win.resetsAt - now);
  if (atReset >= 100 && win.pct >= 10) return { fullAt: Math.round(now + (100 - win.pct) / perSecond) };
  return { atReset: Math.min(100, Math.round(atReset)) };
}

// Adds startedAt (only after an early reset) and pace to every window.
function annotate(usage, history, now = Date.now() / 1000) {
  for (const a of AGENTS) {
    for (const s of SLOTS) {
      const win = usage[a] && usage[a][s];
      if (!win) continue;
      const samples = samplesOf(a, s, win, history);
      const early = earlyReset(samples);
      if (early) win.startedAt = early.at;
      win.pace = pace(s, win, early, samples, now);
    }
  }
}

module.exports = { readHistory, record, annotate };

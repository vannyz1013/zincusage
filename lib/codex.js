// Codex plan usage, read from the newest rate_limits event in ~/.codex/sessions/**/rollout-*.jsonl.
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { makeWindow, placeWindows } = require('./window');
const { accountSince } = require('./account');

const SESSIONS = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');

// Newest session files first, walking sessions/YYYY/MM/DD in reverse name order.
function newestSessionFiles(limit) {
  const out = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => b.name.localeCompare(a.name));
    for (const e of entries) {
      if (out.length >= limit) return;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      // Newer Codex versions zstd-compress finished sessions (.jsonl.zst).
      else if (e.name.endsWith('.jsonl') || e.name.endsWith('.jsonl.zst')) out.push(p);
    }
  };
  walk(SESSIONS);
  return out.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
}

function lastRateLimits(file) {
  let lines;
  try {
    const raw = fs.readFileSync(file);
    lines = (file.endsWith('.zst') ? zlib.zstdDecompressSync(raw) : raw).toString('utf8').split('\n');
  } catch { return null; }
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits"')) continue;
    try {
      const { payload, timestamp } = JSON.parse(lines[i]);
      const rl = payload.rate_limits;
      if (rl && rl.primary) return { rl, at: Date.parse(timestamp) / 1000 || fs.statSync(file).mtimeMs / 1000 };
    } catch {}
  }
  return null;
}

function readCodexUsage() {
  for (const file of newestSessionFiles(5)) {
    const last = lastRateLimits(file);
    if (!last) continue;
    const { rl, at } = last;
    if (at < accountSince('codex')) return null; // the other account's
    const windows = [[rl.primary, 'fiveHour'], [rl.secondary, 'weekly']].filter(([x]) => x)
      .map(([x, fallback]) => ({ seconds: x.window_minutes * 60, fallback, win: makeWindow(x.used_percent, x.resets_at) }));
    return { ...placeWindows(windows), plan: rl.plan_type || null, asOf: at, readAt: at };
  }
  return null;
}

module.exports = { readCodexUsage };

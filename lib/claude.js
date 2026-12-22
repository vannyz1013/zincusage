// Claude plan usage. Claude Code only exposes rate_limits in the status line input,
// so the status line caches it here and the widget reads the cache.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { makeWindow } = require('./window');
const { accountSince } = require('./account');

const CACHE = path.join(os.homedir(), '.claude', 'usage-cache.json');

function readCache() {
  try { return JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { return null; }
}

// Several Claude Code sessions share this cache, and an idle one re-runs its status line with old numbers.
// So a set of numbers is dated by when it was FIRST seen (`seen`), and only a set never seen before replaces
// the saved one. Going down is allowed: a plan can be reset early with its reset time unchanged.
const SEEN_KEEP_S = 8 * 86400; // longer than the weekly window
const keyOf = (rl) => ['five_hour', 'seven_day']
  .map((k) => (rl[k] ? `${rl[k].used_percentage}@${Math.round(rl[k].resets_at / 60)}` : '-')).join('|');

function saveClaudeLimits(rateLimits, now = Date.now() / 1000) {
  if (!rateLimits || !(rateLimits.five_hour || rateLimits.seven_day)) return;
  accountSince('claude'); // notice a switch before dating anything
  const old = readCache() || {};
  const key = keyOf(rateLimits);
  const seen = Object.fromEntries(Object.entries(old.seen || {}).filter(([, at]) => at > now - SEEN_KEEP_S));
  if (!old.seen && old.rate_limits) seen[keyOf(old.rate_limits)] = 1; // cache from before `seen` existed: age unknown
  const isNew = !seen[key];
  if (isNew) seen[key] = now;
  else if (key !== old.key) return; // an idle session repeating history
  try {
    fs.writeFileSync(CACHE, JSON.stringify({
      rate_limits: isNew ? { ...old.rate_limits, ...rateLimits } : old.rate_limits,
      key, read_at: isNew ? now : old.read_at, saved_at: now, seen,
    }));
  } catch {}
}

// asOf: last time a session still reported these numbers (staleness). readAt: when they first appeared (order).
function readClaudeUsage() {
  const { rate_limits: src, saved_at: asOf, read_at: readAt = 0 } = readCache() || {};
  if (!src || readAt < accountSince('claude')) return null;
  const w = (k) => (src[k] ? makeWindow(src[k].used_percentage, src[k].resets_at) : null);
  return { fiveHour: w('five_hour'), weekly: w('seven_day'), asOf, readAt };
}

module.exports = { saveClaudeLimits, readClaudeUsage };

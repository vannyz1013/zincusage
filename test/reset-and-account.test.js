// node --test test/   Runs in a throwaway home folder: never touches the real ~/.claude.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-test-'));
process.env.USERPROFILE = process.env.HOME = HOME;
process.env.CODEX_HOME = path.join(HOME, '.codex');
assert.equal(os.homedir(), HOME);
const { saveClaudeLimits, readClaudeUsage } = require('../lib/claude');
const { readUsage } = require('../lib/usage');

const now = Date.now() / 1000;
const R5 = Math.round(now) + 7200;
const R7 = Math.round(now) + 200000;
const put = (f, j) => { const p = path.join(HOME, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(j)); };
const limits = (five, week) => ({ five_hour: { used_percentage: five, resets_at: R5 }, seven_day: { used_percentage: week, resets_at: R7 } });
const iso = (s) => new Date(s * 1000).toISOString();
const claudeBody = (five, week) => ({ five_hour: { utilization: five, resets_at: iso(R5) }, seven_day: { utilization: week, resets_at: iso(R7) } });
const codexBody = (pct) => ({ plan_type: 'go', rate_limit: { primary_window: { used_percent: pct, limit_window_seconds: 2592000, reset_after_seconds: 200000, reset_at: R7 } } });
const live = (claude, claudeAt, codex, codexAt) => put('.claude/usage-live.json', {
  claude: { at: claudeAt * 1000, body: claudeBody(...claude) }, codex: { at: codexAt * 1000, body: codexBody(codex) } });
const signIn = (claude, codex) => {
  put('.claude.json', { oauthAccount: { accountUuid: claude, organizationUuid: 'o' } });
  put('.codex/auth.json', { tokens: { access_token: 't', account_id: codex } });
};

beforeEach(() => {
  for (const d of ['.claude', '.codex']) fs.rmSync(path.join(HOME, d), { recursive: true, force: true });
  signIn('A', 'A');
  put('.claude/.credentials.json', { claudeAiOauth: { accessToken: 't', expiresAt: Date.now() + 1e7 } });
});

test('early reset with the same reset time shows the new low number', async () => {
  saveClaudeLimits(limits(3, 99), now - 600);
  live([4, 0], now - 300, 25, now);
  assert.equal((await readUsage(true)).claude.weekly.pct, 0);
  saveClaudeLimits(limits(3, 99), now - 200); // idle session repeats history
  assert.equal((await readUsage(true)).claude.weekly.pct, 0);
  saveClaudeLimits(limits(6, 1), now - 100); // real new turn
  saveClaudeLimits(limits(3, 99), now - 50);
  const { claude } = await readUsage(true);
  assert.deepEqual([claude.fiveHour.pct, claude.weekly.pct], [6, 1]);
});

test('early reset is seen from the status line alone', () => {
  saveClaudeLimits(limits(3, 99), now - 100);
  saveClaudeLimits(limits(4, 0), now - 50);
  assert.equal(readClaudeUsage().weekly.pct, 0);
});

test('a cache from the old version is not mistaken for a new reading', async () => {
  put('.claude/usage-cache.json', { rate_limits: limits(3, 99), saved_at: now });
  live([4, 0], now - 300, 25, now);
  saveClaudeLimits(limits(3, 99), now);
  assert.equal((await readUsage(true)).claude.weekly.pct, 0);
});

test('switching account drops the old numbers and fetches at once', async () => {
  saveClaudeLimits(limits(50, 80), now - 100);
  live([50, 80], now - 60, 70, now - 30);
  assert.equal((await readUsage(true)).codex.weekly.pct, 70);
  signIn('B', 'B');
  let u = await readUsage(true);
  assert.deepEqual([u.claude, u.codex], [null, null]);
  const asked = [];
  global.fetch = async (url) => {
    asked.push(url);
    return { ok: true, status: 200, json: async () => (url.includes('anthropic') ? claudeBody(7, 8) : codexBody(9)) };
  };
  u = await readUsage();
  assert.equal(asked.length, 2);
  assert.deepEqual([u.claude.weekly.pct, u.codex.weekly.pct], [8, 9]);
  saveClaudeLimits(limits(50, 80)); // a session still open from the old account
  assert.equal((await readUsage(true)).claude.weekly.pct, 8);
});

test('old Codex session events lose to a later live answer', async () => {
  put('.codex/sessions/2026/12/22/rollout-x.jsonl', { timestamp: iso(now - 500), payload: { rate_limits: { primary: { used_percent: 95, window_minutes: 43200, resets_at: R7 } } } });
  live([1, 1], now, 2, now - 300);
  assert.equal((await readUsage(true)).codex.weekly.pct, 2);
});

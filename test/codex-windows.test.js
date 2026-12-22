// node --test test/codex-windows.test.js   Codex's limits differ by plan: 5h + 7d, only 7d, only 30d, 7d + 30d.
// Runs against a throwaway home, never the real files or the network.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zu-codex-'));
process.env.USERPROFILE = HOME; process.env.HOME = HOME; process.env.CODEX_HOME = path.join(HOME, '.codex');
fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
const SESS = path.join(HOME, '.codex', 'sessions', '2026', '12', '22');
fs.mkdirSync(SESS, { recursive: true });
const { readCodexUsage } = require('../lib/codex');
const { annotate } = require('../lib/history');
const { placeWindows } = require('../lib/window');

const now = Math.floor(Date.now() / 1000), D = 86400;
const LEN = { '5h': 300, '7d': 10080, '30d': 43200 };
function codex(...wins) { // [length, pct, resets in]
  const [primary, secondary = null] = wins.map(([l, pct, left]) => ({ used_percent: pct, window_minutes: LEN[l], resets_at: now + left }));
  fs.writeFileSync(path.join(SESS, 'rollout-1.jsonl'), JSON.stringify({ timestamp: new Date().toISOString(), payload: { rate_limits: { primary, secondary, plan_type: 'go' } } }) + '\n');
  return readCodexUsage();
}
const brief = (u) => ['fiveHour', 'weekly'].map((s) => u[s] && `${u[s].span || (s === 'fiveHour' ? '5h' : '7d')} ${u[s].pct}`);
const guard = () => JSON.parse(execFileSync(process.execPath, [path.join(__dirname, '..', 'usage-guard.js'), '--agent', 'codex'], {
  input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'x', cwd: HOME, tool_name: 'shell', tool_input: { command: 'dir' } }), encoding: 'utf8', env: process.env }) || '{}');

test('every combination keeps every limit, under its real length', () => {
  assert.deepEqual(brief(codex(['5h', 10, 9000], ['7d', 20, 2 * D])), ['5h 10', '7d 20']);
  assert.deepEqual(brief(codex(['7d', 20, 2 * D])), [null, '7d 20']);
  assert.deepEqual(brief(codex(['30d', 30, 9 * D])), [null, '30d 30']);
  assert.deepEqual(brief(codex(['5h', 10, 9000], ['30d', 30, 9 * D])), ['5h 10', '30d 30']);
  assert.deepEqual(brief(codex(['7d', 20, 2 * D], ['30d', 30, 9 * D])), ['7d 20', '30d 30']);
  assert.deepEqual(brief(codex(['30d', 30, 9 * D], ['7d', 20, 2 * D])), ['7d 20', '30d 30']); // either order
  assert.deepEqual(brief(placeWindows([{ seconds: undefined, fallback: 'fiveHour', win: { pct: 1 } }])), ['5h 1', null]);
});

test('the guard stops a 7d limit at 95, not at the 5-hour 90, and catches both', () => {
  const stopped = () => /deny/.test(JSON.stringify(guard()));
  codex(['7d', 92, 2 * D], ['30d', 30, 9 * D]); assert.equal(stopped(), false);
  codex(['7d', 95, 2 * D], ['30d', 30, 9 * D]); assert.equal(stopped(), true);
  codex(['7d', 20, 2 * D], ['30d', 96, 9 * D]); assert.equal(stopped(), true);
  codex(['5h', 91, 9000], ['7d', 20, 2 * D]); assert.equal(stopped(), true);
});

test('the pace uses the real length, and an early reset is found after a limit changed places', () => {
  const u = { codex: codex(['7d', 50, 3.5 * D], ['30d', 50, 15 * D]) };
  annotate(u, [], now);
  assert.equal(u.codex.fiveHour.pace.fullAt || u.codex.fiveHour.pace.atReset, u.codex.fiveHour.pace.fullAt || 100);
  assert.ok(Math.abs((u.codex.fiveHour.pace.fullAt || now + 3.5 * D) - (now + 3.5 * D)) < 60);
  const u2 = { codex: codex(['7d', 5, 3 * D], ['30d', 50, 15 * D]) };
  annotate(u2, [{ t: now - 7200, codex: { since: 0, weekly: [80, now + 3 * D] } }, { t: now - 3600, codex: { since: 0, fiveHour: [2, now + 3 * D, '7d'], weekly: [50, now + 15 * D, '30d'] } }], now);
  assert.equal(u2.codex.fiveHour.startedAt, now - 3600);
  assert.equal(u2.codex.weekly.startedAt, undefined);
});

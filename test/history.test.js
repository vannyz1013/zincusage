// node --test test/history.test.js   Runs in a throwaway home folder.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'history-test-'));
process.env.USERPROFILE = process.env.HOME = HOME;
process.env.CODEX_HOME = path.join(HOME, '.codex');
fs.mkdirSync(path.join(HOME, '.claude'));
const FILE = path.join(HOME, '.claude', 'usage-history.jsonl');
const { readHistory, record, annotate } = require('../lib/history');
const { planDate } = require('../lib/billing');

const now = Math.round(Date.now() / 1000);
const H = 3600;
const use = (pct, left, extra) => ({ claude: { asOf: now, fiveHour: null, weekly: { pct, resetsAt: now + left, ...extra } }, codex: null, gemini: null });
const row = (ago, pct, left, since = 0) => ({ t: now - ago, claude: { since, weekly: [pct, now + left] } });
const weekly = (u, history = []) => { annotate(u, history, now); return u.claude.weekly; };
beforeEach(() => fs.rmSync(FILE, { force: true }));

test('records at most every 5 minutes, skips stale readings, drops lines past 60 days', () => {
  record(use(5, 90 * H), readHistory(), now - 400);
  record(use(6, 90 * H), readHistory(), now - 200);
  assert.equal(readHistory().length, 1);
  record({ claude: { asOf: now - 5000, weekly: { pct: 9 } } }, readHistory(), now);
  assert.equal(readHistory().length, 1);
  fs.writeFileSync(FILE, `${JSON.stringify(row(62 * 86400, 1, 0))}\n{"t":12\n`);
  record(use(7, 90 * H), readHistory(), now);
  assert.deepEqual(readHistory().map((r) => r.claude.weekly[0]), [7]);
});

test('forecast: runs out before the reset, lasts, or too early to say', () => {
  assert.equal(weekly(use(50, 4 * 24 * H)).pace.fullAt, now + 3 * 24 * H); // 50% in 3 of 7 days
  assert.equal(weekly(use(30, 84 * H)).pace.atReset, 60);
  assert.equal(weekly(use(9, 162 * H)).pace, null); // 6 h in
  assert.equal(weekly(use(50, 20 * 24 * H, { span: '30d' })).pace.fullAt, now + 10 * 24 * H);
});

test('a break or a sprint changes the 5-hour forecast within the hour', () => {
  const five = (pct, samples) => {
    const u = { claude: { asOf: now, fiveHour: { pct, resetsAt: now + 3 * H }, weekly: null } };
    annotate(u, samples.map(([ago, p]) => ({ t: now - ago, claude: { since: 0, fiveHour: [p, now + 3 * H] } })), now);
    return u.claude.fiveHour.pace;
  };
  // 50% in 2 hours: the average alone says full in 2 h.
  assert.equal(five(50, []).fullAt, now + 2 * H);
  assert.equal(five(50, [[600, 40]]).fullAt, now + 2 * H); // 10 minutes of samples is too little to judge by
  assert.equal(five(50, [[2700, 50], [600, 50]]).atReset, 69); // resting for 45 minutes
  assert.ok(five(50, [[2700, 20], [600, 45]]).fullAt < now + 1.4 * H); // sprinting: 30% in 45 minutes
  assert.equal(five(50, [[2700, 90], [2400, 90], [2100, 48], [600, 50]]).atReset, 60); // reset early 35 minutes ago, slow since
});

test('after an early reset the pace counts from that reset', () => {
  const history = [row(30 * H, 98, 60 * H), row(24 * H, 1, 60 * H), row(1 * H, 20, 60 * H)];
  const w = weekly(use(21, 60 * H), history);
  assert.equal(w.startedAt, now - 24 * H);
  assert.equal(w.pace.atReset, 71); // 20 points a day for 2.5 more days
});

test('another account having a lower % is not an early reset', () => {
  assert.equal(weekly(use(21, 60 * H), [row(30 * H, 98, 60 * H, 0), row(24 * H, 1, 60 * H, 5)]).startedAt, undefined);
});

test('plan date: a cancelled plan keeps its exact date, a renewing one rolls on', () => {
  const p = { until: '2026-12-24', cancels: true };
  assert.equal(planDate(p, '2027-01-24', '2026-12-30'), '2026-12-24');
  assert.equal(planDate({ ...p, cancels: false }, '2027-01-24', '2026-12-30'), '2027-01-24');
  assert.equal(planDate({ cancels: true }, '2027-01-24', '2026-12-30'), '2027-01-24');
});

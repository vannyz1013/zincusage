// node --test test/plans.test.js   Plan dates that follow renewals and new purchases. No network.
const { test } = require('node:test');
const assert = require('node:assert');
const { codexPlan, claudeActive, claudePlan, nextMonth } = require('../lib/plans');

const seed = { date: '2026-12-24', cancels: true };
const brief = (p) => [p.date, p.cancels];

test('codex: the date and whether it renews come from the answer', () => {
  const body = (e, r) => ({ accounts: { x: { entitlement: { has_active_subscription: true, ...e }, last_active_subscription: { will_renew: r } } } });
  assert.deepEqual(codexPlan(body({ renews_at: '2026-12-24T04:00:00Z', cancels_at: '2026-12-24T04:00:00Z' }, false), 'x'), { date: '2026-12-24', cancels: true });
  assert.deepEqual(codexPlan(body({ renews_at: '2027-01-24T04:00:00Z', cancels_at: null }, true), 'x'), { date: '2027-01-24', cancels: false });
  assert.equal(codexPlan(body({ has_active_subscription: false }), 'x'), null);
  assert.equal(codexPlan(null, 'x'), null);
});

test('claude: nothing changes before or on the date', () => {
  let p = claudePlan(null, seed, true, '2026-12-22');
  assert.deepEqual(brief(p), ['2026-12-24', true]);
  p = claudePlan(p, seed, true, '2026-12-24');
  assert.deepEqual(brief(p), ['2026-12-24', true]);
});

test('claude: still active after the date means it renewed, month after month', () => {
  let p = claudePlan(null, seed, true, '2026-12-22');
  p = claudePlan(p, seed, true, '2026-12-25');
  assert.deepEqual(brief(p), ['2027-01-24', false]);
  p = claudePlan(p, seed, true, '2027-03-02'); // the PC was off for weeks
  assert.deepEqual(brief(p), ['2027-03-24', false]);
});

test('claude: stopped, then bought again counts from that day', () => {
  let p = claudePlan(null, seed, true, '2026-12-22');
  p = claudePlan(p, seed, false, '2026-12-26');
  assert.deepEqual(brief(p), ['2026-12-24', true]); // shows as Ended
  p = claudePlan(p, seed, false, '2027-01-03');
  assert.deepEqual(brief(p), ['2026-12-24', true]);
  p = claudePlan(p, seed, true, '2027-01-05');
  assert.deepEqual(brief(p), ['2027-02-05', false]);
});

test('claude: editing billing.json wins over what was followed', () => {
  const p = claudePlan(claudePlan(null, seed, true, '2026-12-25'), { date: '2027-01-10', cancels: false }, true, '2026-12-26');
  assert.deepEqual(brief(p), ['2027-01-10', false]);
});

test('claude: only a clear answer counts as active or stopped', () => {
  const is = (subscription_status, has_claude_pro) => claudeActive({ organization: { subscription_status }, account: { has_claude_pro } });
  assert.deepEqual([is('active', true), is('canceled', false), is('past_due', true), is(null, false), is(null, true), claudeActive({})], [true, false, null, false, true, null]);
});

test('month ends are clamped and come back to the pay day', () => {
  assert.equal(nextMonth('2027-01-31'), '2027-02-28');
  assert.equal(nextMonth('2027-02-28', 31), '2027-03-31');
  assert.equal(nextMonth('2026-12-24'), '2027-01-24');
});

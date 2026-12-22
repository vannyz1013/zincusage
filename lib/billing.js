// Your subscriptions, from billing.json (git-ignored; copy billing.example.json):
//   { "claude": { "payDay": 5, "cancels": true }, "codex": { "payDay": 12, "cancels": false },
//     "spotify": { "payDay": 10, "cancels": false, "name": "Spotify", "price": "$11.99" } }
// payDay: day of the month you pay. cancels: true if the plan is set to end at the next pay day instead of renewing
// (claude.ai → Settings → Billing, chatgpt.com → Settings → Account). name / price: optional labels, used for
// plans without usage data (lib/spotify.js). Codex and Claude dates then keep themselves
// up to date (lib/plans.js), and win over this file.
// until: optional "YYYY-MM-DD", the exact date the provider's billing page gives. Without it a cancelled plan's date
// rolls on to the next month by itself once it passes; with it the plan then shows as "Ended".
// The old form { "claude": 22 } still works and means "renews".
const fs = require('fs');
const path = require('path');
const { knownPlan } = require('./plans');

const BILLING_FILE = path.join(__dirname, '..', 'billing.json');

// { claude: { payDay, cancels, name, price }, ... }; an entry without a valid pay day is left out.
function readFile() {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(BILLING_FILE, 'utf8')); } catch { return {}; }
  const out = {};
  for (const [agent, v] of Object.entries(raw || {})) {
    const payDay = typeof v === 'number' ? v : v && v.payDay;
    if (Number.isInteger(payDay) && payDay >= 1 && payDay <= 31) {
      out[agent] = { payDay, cancels: Boolean(v && v.cancels), name: (v && v.name) || agent, price: (v && v.price) || null,
        until: v && /^\d{4}-\d\d-\d\d$/.test(v.until) ? v.until : null };
    }
  }
  return out;
}

// The same, with what the providers last said (lib/plans.js). A plan they know needs no entry in the file.
function readBilling() {
  const out = readFile();
  for (const agent of ['claude', 'codex']) {
    const p = knownPlan(agent);
    if (p) out[agent] = { name: agent, price: null, ...out[agent], payDay: p.payDay || Number(p.date.slice(8)), cancels: p.cancels, until: p.date };
  }
  return out;
}

// What billing.json itself says: the starting point for a plan whose provider gives no date.
function seedFor(agent, now = new Date()) {
  const { billingCycle, ymd } = require('./month');
  const b = readFile()[agent];
  return b ? { date: planDate(b, ymd(billingCycle(b.payDay, now).end, '-'), ymd(now, '-')), cancels: b.cancels } : null;
}

// The date to show for a plan: `until` if it still applies, else the next pay day (cycleEnd). Both 'YYYY-MM-DD'.
function planDate(plan, cycleEnd, today) {
  return plan.until && (plan.cancels || plan.until >= today) ? plan.until : cycleEnd;
}

module.exports = { readBilling, planDate, seedFor };

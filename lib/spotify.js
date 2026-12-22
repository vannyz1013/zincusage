// Spotify subscription: no usage data, just the next pay day and whether the plan renews or ends.
// From the "spotify" entry of billing.json (lib/billing.js), e.g.
//   "spotify": { "payDay": 10, "cancels": false, "name": "Spotify", "price": "$11.99" }
const { readBilling, planDate } = require('./billing');
const { ymd, billingCycle } = require('./month');

// Gemini's date works the same way: Google gives no date to the CLI. A yearly plan needs "until".
// { name, price, cancels, next: 'YYYY-MM-DD' }, or null if billing.json has no such entry.
function readDated(agent, now = new Date()) {
  const b = readBilling()[agent];
  if (!b) return null;
  return {
    name: b.name === 'spotify' ? 'Spotify' : b.name,
    price: b.price,
    cancels: b.cancels,
    next: planDate(b, ymd(billingCycle(b.payDay, now).end, '-'), ymd(now, '-')),
  };
}

const readSpotify = (now) => readDated('spotify', now);
function readGeminiPlan(now) {
  const p = readDated('gemini', now);
  return p && { planDate: p.next, cancels: p.cancels };
}

module.exports = { readSpotify, readGeminiPlan };

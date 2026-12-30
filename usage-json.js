#!/usr/bin/env node
// Prints both usages as JSON; the desktop widget polls this. The dashboard (dashboard-server.js) uses collect().
// `node usage-json.js fresh` also skips the token cache (lib/token-cache.js): that is the ⟳ button.
// Every usage carries asOf (unix s): the widget greys out anything too old.
// Everything ZincUsage remembers lives in ~/.claude, which a PC with only Codex or Gemini doesn't have yet.
require('fs').mkdirSync(require('path').join(require('os').homedir(), '.claude'), { recursive: true });
const { readUsage } = require('./lib/usage');
const { readTokens } = require('./lib/tokens');
const { monthPercent } = require('./lib/month');
const { readSpotify, readGeminiPlan } = require('./lib/spotify');
const { readHistory, record, annotate } = require('./lib/history');
const { accountSince } = require('./lib/account');
const { refreshPlans } = require('./lib/plans');
const { seedFor } = require('./lib/billing');
const { push } = require('./cloud/push');
const { pushOffice } = require('./cloud/office-push');
const { allGuardStatus, geminiUsage } = require('./usage-guard');

async function collect(fresh = false) {
  const plans = refreshPlans(seedFor, fresh);
  const usage = await readUsage();
  await plans;
  usage.gemini = geminiUsage(); // agy (Antigravity CLI), refreshed at most every 15 s
  const history = readHistory();
  record(usage, history);
  annotate(usage, history);
  const { today = {}, month = {}, days = {} } = readTokens(new Date(), fresh) || {};
  const withPct = (agent) => {
    const m = month[agent];
    if (!m) return null;
    return { ...m, pct: monthPercent(agent, m, days[agent] || {}, (usage[agent] || {}).weekly) };
  };
  return {
    ...usage,
    accounts: { claude: accountSince('claude'), codex: accountSince('codex') }, // when it last changed, 0 = never
    tokens: { claude: today.claude || null, codex: today.codex || null },
    month: { claude: withPct('claude'), codex: withPct('codex') },
    spotify: readSpotify(),
    geminiPlan: readGeminiPlan(), // not under month: Gemini has no token counts, so no mo row
    guard: await allGuardStatus(usage),
  };
}

module.exports = { collect };

if (require.main === module) {
  collect(process.argv.includes('fresh')).then(async (data) => {
    process.stdout.write(JSON.stringify(data));
    // The phone page, if this PC is connected (cloud/). The office only if that was switched on.
    await Promise.all([push(data, readHistory()), pushOffice()]);
  });
}

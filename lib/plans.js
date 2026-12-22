// Plan dates that keep themselves up to date, asked at most once an hour with the sign-ins the CLIs already keep on
// disk (each token goes only to its own provider, and is never saved here). Kept in ~/.claude/usage-plans.json.
//   Codex: ChatGPT gives the exact date and whether it renews.
//   Claude: Anthropic only says whether the plan is active, so its date starts from billing.json and is then
//   followed: still active after the date = it renewed; active again after it stopped = bought again that day.
//   (Monthly plans only. A cancelled Claude plan still says "active" until it ends, so `cancels` is yours to set.)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { accountSince } = require('./account');

const FILE = path.join(os.homedir(), '.claude', 'usage-plans.json'); // { codex: { at, tried, date, cancels }, claude: {..., active, seed } }
const EVERY_MS = 3600000;
const FRESH_MS = 60000; // the ⟳ button

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const pad = (n) => String(n).padStart(2, '0');
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// One month later on the same pay day, or the month's last day when it has no such day.
function nextMonth(day, payDay = Number(day.slice(8))) {
  const [y, m] = day.split('-').map(Number);
  return localDay(new Date(y, m, Math.min(payDay, new Date(y, m + 1, 0).getDate())));
}

// { date, cancels } from ChatGPT's accounts/check answer, or null if it has no dated plan.
function codexPlan(body, accountId) {
  const all = (body && body.accounts) || {};
  const a = all[accountId] || all.default;
  const e = a && a.entitlement;
  if (!e || !e.has_active_subscription) return null;
  const end = Date.parse(e.cancels_at || e.renews_at || e.expires_at);
  if (!end) return null;
  const renews = (a.last_active_subscription || {}).will_renew;
  return { date: localDay(new Date(end)), cancels: Boolean(e.cancels_at) || renews === false };
}

// true / false, or null when the answer doesn't settle it (e.g. a payment being retried).
function claudeActive(body) {
  const status = ((body && body.organization) || {}).subscription_status;
  if (status === 'active' || status === 'trialing') return true;
  if (status && !/^(cancell?ed|unpaid|incomplete_expired|none|inactive)$/.test(status)) return null;
  const a = (body && body.account) || {};
  if (a.has_claude_pro || a.has_claude_max) return status ? null : true;
  return body && body.account ? false : null;
}

// Follows Claude's date. seed: { date, cancels } from billing.json; editing that file starts over from it.
function claudePlan(prev, seed, active, today) {
  const from = seed ? `${seed.date}|${seed.cancels}` : null;
  let p = prev && prev.seed === from ? { ...prev } : { seed: from, date: seed && seed.date, cancels: seed && seed.cancels };
  if (active && prev && prev.active === false) p = { ...p, date: nextMonth(today), payDay: Number(today.slice(8)), cancels: false };
  else if (active && p.date && today > p.date) {
    const payDay = p.payDay || Number(p.date.slice(8));
    while (p.date < today) p.date = nextMonth(p.date, payDay);
    p = { ...p, payDay, cancels: false };
  } else if (active === false) p = { ...p, date: p.date && p.date < today ? p.date : today, cancels: true };
  return { ...p, active: active === null ? (p.active === undefined ? null : p.active) : active };
}

async function ask(url, headers) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

// seedFor(agent): billing.json's own { date, cancels } or null (lib/billing.js).
async function refreshPlans(seedFor, fresh = false) {
  const now = Date.now();
  const all = readJson(FILE) || {};
  const due = (a) => now - ((all[a] || {}).tried || 0) >= (fresh ? FRESH_MS : EVERY_MS) || (all[a].tried < accountSince(a) * 1000);
  const jobs = [];
  if (due('codex')) {
    const t = (readJson(path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'auth.json')) || {}).tokens;
    if (t && t.access_token) jobs.push(['codex', ask('https://chatgpt.com/backend-api/accounts/check/v4-2023-04-27', {
      Authorization: `Bearer ${t.access_token}`, 'ChatGPT-Account-Id': t.account_id || '', 'User-Agent': 'codex_cli_rs',
    }).then((body) => codexPlan(body, t.account_id))]);
  }
  if (due('claude')) {
    const o = (readJson(path.join(os.homedir(), '.claude', '.credentials.json')) || {}).claudeAiOauth;
    if (o && o.accessToken && !(o.expiresAt < now)) jobs.push(['claude', ask('https://api.anthropic.com/api/oauth/profile', {
      Authorization: `Bearer ${o.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20',
    }).then((body) => {
      const active = body && claudeActive(body);
      const prev = all.claude && all.claude.at >= accountSince('claude') * 1000 ? all.claude : null;
      return active === null ? null : claudePlan(prev, seedFor('claude'), active, localDay(new Date(now)));
    })]);
  }
  if (!jobs.length) return;
  for (const [a, job] of jobs) {
    const plan = await job;
    all[a] = plan ? { ...plan, at: now, tried: now } : { ...all[a], tried: now }; // no answer: keep the last one
  }
  try { fs.writeFileSync(FILE, JSON.stringify(all)); } catch {}
}

// { date, cancels } last learned for this account, or null.
function knownPlan(agent) {
  const p = (readJson(FILE) || {})[agent];
  return p && p.date && p.at >= accountSince(agent) * 1000 ? p : null;
}

module.exports = { refreshPlans, knownPlan, codexPlan, claudeActive, claudePlan, nextMonth };

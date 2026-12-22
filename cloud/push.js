// Sends the numbers to the phone page every 5 minutes, once this PC is connected (cloud/connect.js).
// Called by usage-json.js on the widget's poll; does nothing until then. Never throws.
// Sent: usage %, reset times, forecasts, plan dates, and 7 days of % history. Nothing else: payload() is a list of
// what to copy, so tokens, email, prices, plan names, guard state and the stop summaries can't slip in.
const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE = path.join(os.homedir(), '.claude', 'usage-cloud.json'); // { key, openedAt, lastTry, ok, error }
const CONFIG = path.join(__dirname, 'config.json'); // { url, anonKey, page }: public values
const EVERY_MS = 300000;
const JUST_CONNECTED_MS = 15 * 60000; // for this long after connect.js, try every minute until the first success
const HISTORY_S = 7 * 86400;
const POINT_S = 3600; // one history point an hour, but every sample of the last 5 hours (the 5-hour chart)
const FINE_S = 5 * 3600;
const SLOTS = ['fiveHour', 'weekly'];

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function payload(data, history, now = Date.now() / 1000) {
  const usage = {};
  for (const a of ['claude', 'codex', 'gemini']) {
    if (!data[a]) continue;
    usage[a] = { asOf: data[a].asOf };
    for (const s of SLOTS) {
      const w = data[a][s];
      if (!w) continue;
      const { pct, resetsAt, span, startedAt, pace } = w;
      usage[a][s] = { pct, resetsAt, span, startedAt, pace: pace && { fullAt: pace.fullAt, atReset: pace.atReset } };
    }
  }
  const plan = (m) => (m ? { planDate: m.planDate, cancels: m.cancels } : null);
  const month = data.month || {};
  const rows = [];
  for (const r of history) {
    const last = rows[rows.length - 1];
    if (r.t < now - HISTORY_S) continue;
    const row = { t: r.t };
    for (const a in usage) if (r[a]) { row[a] = {}; for (const s of SLOTS) if (r[a][s]) row[a][s] = r[a][s]; }
    // The last sample of each older hour.
    if (last && r.t < now - FINE_S && Math.floor(last.t / POINT_S) === Math.floor(r.t / POINT_S)) rows[rows.length - 1] = row; else rows.push(row);
  }
  return { v: 1, usage, month: { claude: plan(month.claude), codex: plan(month.codex) }, geminiPlan: plan(data.geminiPlan),
    spotify: data.spotify ? { name: data.spotify.name, next: data.spotify.next, cancels: data.spotify.cancels } : null, rows };
}

async function push(data, history) {
  const state = readJson(FILE);
  const config = readJson(CONFIG);
  if (!state || !state.key || !config) return;
  const every = !state.ok && Date.now() - (state.openedAt || 0) < JUST_CONNECTED_MS ? 60000 : EVERY_MS;
  if (Date.now() - (state.lastTry || 0) < every) return;
  const save = (more) => {
    const now = readJson(FILE);
    if (now && now.key === state.key) { try { fs.writeFileSync(FILE, JSON.stringify({ ...now, ...more })); } catch {} }
  };
  save({ lastTry: Date.now() }); // first, so a slow or failing server isn't asked again every 10 s
  try {
    const res = await fetch(`${config.url}/rest/v1/rpc/zincusage_push`, {
      method: 'POST',
      headers: { apikey: config.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: state.key, p_payload: payload(data, history) }),
      signal: AbortSignal.timeout(6000),
    });
    const known = res.ok && await res.json();
    save(known ? { ok: Date.now(), error: null } : { error: res.ok ? 'This PC is not connected to an account yet.' : `HTTP ${res.status}` });
  } catch (e) { save({ error: e.message }); }
}

module.exports = { push, payload, FILE, CONFIG };

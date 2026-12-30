// Sends a snapshot of Zinc Office to the phone page, if Luo switched that on (Office -> Records -> Phone page).
// Called by usage-json.js on the widget's poll: within a minute of a change, and every 5 minutes as a sign of life.
// Never throws, never changes the records. snapshot() is a list of what to copy: titles, names, states and dates.
// Never sent: details, notes, reasons, results, reviews' text, evidence, prompts, changes, links, folders, agendas.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { defaultDir } = require('../office/store');
const { checkState, lastResult, lastReview } = require('../office/rules');
const { briefing } = require('../office/briefing');
const cloud = require('./push');

const EVERY_MS = 300000;
const SOON_MS = 65000; // the database stores at most one a minute
const TASKS_MAX = 300;
const BYTES_MAX = 150000;
const RUN_MAX_MS = 25 * 60000; // longer than a run may take: one still marked as running was cut off
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function snapshot(state, now = new Date()) {
  const open = (t) => !['accepted', 'cancelled'].includes(t.status);
  const accepted = state.tasks.filter((t) => t.status === 'accepted').sort((a, b) => String(b.acceptedAt).localeCompare(String(a.acceptedAt)));
  const live = state.tasks.filter(open);
  const make = (keep) => {
    const sent = [...live, ...accepted.slice(0, keep)], ids = new Set(sent.map((t) => t.id));
    const known = (list) => list.filter((id) => ids.has(id));
    const b = briefing(state, now);
    for (const k of ['decide', 'review', 'blocked', 'overdue', 'due', 'next', 'accepted']) b[k] = known(b[k]);
    b.meetings = b.meetings.length;
    return {
      v: 1, at: now.toISOString(), older: accepted.length - Math.min(keep, accepted.length), briefing: b,
      projects: state.projects.map((p) => ({ id: p.id, name: p.name })),
      tasks: sent.map((t) => {
        const r = lastResult(t), v = lastReview(t), run = t.runs.find((x) => x.status === 'running' && now.getTime() - Date.parse(x.startedAt) < RUN_MAX_MS);
        return {
          id: t.id, title: t.title, project: t.project, priority: t.priority, assignee: t.assignee, reviewer: t.reviewer, start: t.start, due: t.due,
          dependsOn: known(t.dependsOn), status: t.status, round: t.round, highRisk: t.highRisk === true, blocked: Boolean(t.blocker),
          createdAt: t.createdAt, updatedAt: t.updatedAt, startedAt: t.startedAt, acceptedAt: t.acceptedAt, reviewed: t.acceptance ? t.acceptance.reviewed : null,
          result: r ? { by: r.by, how: r.how, at: r.at } : null, review: v ? { by: v.by, how: v.how, at: v.at, verdict: v.verdict } : null,
          run: run ? { by: run.by, kind: run.kind, startedAt: run.startedAt } : null,
        };
      }),
      meetings: state.meetings.slice(-60).map((m) => ({ id: m.id, title: m.title, attendees: m.attendees, when: m.when, status: m.status, updatedAt: m.updatedAt })),
    };
  };
  // Open tasks always; as many accepted ones as fit, newest first. `older` says how many were left out.
  for (let keep = Math.max(0, TASKS_MAX - live.length); ; keep = Math.floor(keep / 2)) {
    const s = make(keep);
    if (Buffer.byteLength(JSON.stringify(s)) <= BYTES_MAX) return s;
    if (!keep) throw new Error('There are too many open tasks to send');
  }
}
// What makes two snapshots different: everything but the time they were made.
const hashOf = (s) => crypto.createHash('sha256').update(JSON.stringify({ ...s, at: 0, briefing: { ...s.briefing, at: 0 } })).digest('hex');

const file = (dir) => path.join(dir, 'sync.json'); // { on, clear, hash, lastTry, ok, error }
const read = (dir) => readJson(file(dir)) || {};
function save(dir, more) {
  const tmp = `${file(dir)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...read(dir), ...more }));
  fs.renameSync(tmp, file(dir));
}
const allowed = (config) => Boolean(config && config.office === true); // set once the table exists (office-schema.sql)

function status({ dir = defaultDir(), configFile = cloud.CONFIG, keyFile = cloud.FILE } = {}) {
  const s = read(dir), key = readJson(keyFile) || {};
  return { available: allowed(readJson(configFile)), connected: Boolean(key.key && key.ok), on: s.on === true, clearing: s.clear === true, ok: s.ok || null, error: s.error || null };
}
function setSync(on, dir = defaultDir()) { save(dir, on ? { on: true, clear: false, hash: null, lastTry: 0, error: null } : { on: false, clear: true, lastTry: 0, error: null }); }

async function pushOffice({ dir = defaultDir(), configFile = cloud.CONFIG, keyFile = cloud.FILE, send = fetch, now = Date.now() } = {}) {
  try {
    const s = read(dir), config = readJson(configFile), key = (readJson(keyFile) || {}).key;
    if (!(s.on || s.clear) || !allowed(config) || !key) return;
    const since = now - (s.lastTry || 0);
    if (since < SOON_MS) return;
    let body = null, hash = null;
    if (s.on) {
      const raw = readJson(path.join(dir, 'office.json'));
      if (!raw) return save(dir, { lastTry: now, error: 'The office records could not be read.' });
      body = snapshot(checkState(raw), new Date(now)); hash = hashOf(body);
      if (hash === s.hash && !s.error && since < EVERY_MS) return; // after a failure: again in a minute
    }
    save(dir, { lastTry: now }); // first, so a failing server isn't asked again every 10 s
    const res = await send(`${config.url}/rest/v1/rpc/zincoffice_push`, {
      method: 'POST', headers: { apikey: config.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: key, p_payload: body }), signal: AbortSignal.timeout(6000),
    });
    const said = res.ok ? await res.json() : null;
    if (read(dir).on !== s.on) return; // switched while this was on its way
    if (said === 'stored') save(dir, { hash, ok: now, error: null });
    else if (said === 'cleared') save(dir, { clear: false, hash: null, ok: null, error: null });
    else if (said !== 'wait') save(dir, { error: said === 'unknown' ? 'This PC is not connected to the phone page yet.' : `HTTP ${res.status}` });
  } catch (e) { try { save(dir, { lastTry: now, error: e.message }); } catch {} }
}

module.exports = { snapshot, pushOffice, setSync, status };

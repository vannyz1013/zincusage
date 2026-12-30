// Where the office gets its data on the phone page: the last snapshot the PC sent to Supabase, and the usage numbers
// it already sends. Two reads and nothing else: no task can be changed and no AI started from here, and this file
// knows no address on the PC. cloud/build.js puts it in the place of office/page/source.js and fills in the members.
export const web = true;
export const lost = 'No connection to the internet. This is what was loaded last.';
const { members: MEMBERS, mascots: MASCOTS } = {"members":[{"id":"luo","name":"Luo","role":"CEO / Founder","kind":"human","agent":null,"does":"Final decisions and acceptance."},{"id":"nova","name":"Nova","role":"COO / Chief of Staff","kind":"manual","agent":null,"does":"Coordination, planning, university and personal tasks."},{"id":"claude","name":"Claude","role":"CTO","kind":"cli","agent":"claude","does":"Architecture and development."},{"id":"codex","name":"Codex","role":"Chief Engineer","kind":"cli","agent":"codex","does":"Implementation, testing, review and debugging."},{"id":"gemini","name":"Gemini","role":"Head of Research","kind":"cli","agent":"gemini","does":"Research, alternatives and analysis."}],"mascots":[{"id":"yu","name":"鱼小安","kind":"mascot","does":"Office mascot. Keeps the plants company; takes no tasks."},{"id":"mantou","name":"大馒头","kind":"mascot","does":"Office mascot. Naps near the kitchen; takes no tasks."}]};
const session = window.zincSession, byId = (id) => document.getElementById(id);
const OFFLINE_MS = 11 * 60000; // the PC reports every 5 minutes; two missed reports in a row mean it isn't there
let syncedAt = null, state = null, version = null;

export const signedOut = (e) => { if (!(e instanceof session.SignedOut)) return false; location.reload(); return true; };
export const sync = () => (syncedAt ? { at: syncedAt, online: Date.now() - Date.parse(syncedAt) < OFFLINE_MS } : null);
const read = async (query) => (await session.api(`/rest/v1/${query}`, undefined, await session.token()))[0] || null;

// The snapshot has no details, notes, results or reasons, so these stay empty and the page says where they are.
function unpack(p) {
  const tasks = p.tasks.map(({ blocked, result, review, run, reviewed, ...t }) => ({ ...t, detail: '', blocker: blocked ? { reason: '' } : null, handoffs: [], deliverables: [], notes: [],
    results: result ? [{ ...result, round: t.round }] : [], reviews: review ? [{ ...review, round: t.round }] : [], runs: run ? [{ ...run, status: 'running' }] : [],
    acceptance: t.status === 'accepted' ? { at: t.acceptedAt, reviewed: reviewed === true, note: '' } : null }));
  const busy = tasks.find((t) => t.runs.length), run = busy && busy.runs[0];
  return { state: { projects: p.projects, tasks, meetings: p.meetings.map((m) => ({ agenda: '', outcome: '', taskId: null, ...m })), activity: [], older: p.older }, briefing: p.briefing,
    run: run ? { id: `${busy.id}${run.startedAt}`, taskId: busy.id, by: run.by, kind: run.kind, startedAt: Date.parse(run.startedAt), stage: 'Working', lines: [] } : null };
}
async function officeState() {
  const v = await read('zincoffice_state?select=updated_at');
  if (!v) { syncedAt = null; state = null; version = null; throw new Error('Nothing has been sent yet. On your PC, open Zinc Office, then Records, and switch on "Phone page".'); }
  const changed = v.updated_at !== version;
  if (changed) {
    const row = await read('zincoffice_state?select=payload,updated_at');
    if (!row || row.payload.v !== 1) throw new Error('This page can\'t read what the PC sent. Reload it.');
    state = unpack(row.payload); syncedAt = version = row.updated_at;
  }
  // A run in an old snapshot may be long over, so it is only shown as going while the PC reports.
  const run = sync().online ? state.run : null;
  return { rev: version, briefing: state.briefing, run, ...(changed ? { state: { ...state.state, rev: version }, members: MEMBERS, mascots: MASCOTS, repos: [], backups: [] } : {}) };
}
async function usage() {
  const row = await read('zincusage_state?select=usage:payload->usage,updated_at'), out = {};
  for (const m of MEMBERS.filter((x) => x.agent)) { const u = row && row.usage && row.usage[m.agent]; out[m.agent] = { cli: null, guard: null, tokensToday: null, usage: u && u.asOf ? { ...u, source: 'ZincUsage on your PC' } : null }; }
  return out;
}
export async function request(path, body) {
  if (body) throw new Error('This page is read-only. Use Zinc Office on your PC.');
  const what = path.split('?')[0];
  if (what === 'state') return { status: 200, data: await officeState() };
  if (what === 'usage') return { status: 200, data: await usage() };
  throw new Error('This page is read-only. Use Zinc Office on your PC.');
}
export function start(go) {
  const show = () => { const s = Boolean(session.saved()); byId('gate').hidden = s; byId('out').hidden = !s; document.body.classList.toggle('signedout', !s); if (s) go(); };
  session.form(show);
  byId('out').onclick = async () => { document.body.replaceChildren(); await session.signOut(); location.reload(); };
  addEventListener('storage', (e) => { if (e.key === session.STORE && !e.newValue) location.reload(); }); // signed out in another tab
  show();
}

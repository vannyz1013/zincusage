// Zinc Office's page. It shows what the records and the usage readings say, and how each fact is known:
//   "real run" = this office started the program and watched it. "session" = opened outside the office and seen from its
//   own status or log (office/sessions.js). "by hand" = Luo recorded it. Nothing else is claimed.
import { $, el, button, pill, today, day, when, span, ago, copy } from './dom.js?v=bd23bdb6fc';
import * as source from './source.js?v=bd23bdb6fc';

const web = source.web; // the phone page: a snapshot to look at, nothing to change or start
const STATUS = { todo: 'To do', doing: 'In progress', review: 'In review', accepted: 'Accepted', cancelled: 'Cancelled' };
const TONE = { todo: '', doing: 'blue', review: 'violet', accepted: 'good', cancelled: '' };
const VIEWS = { office: 'Office', board: 'Tasks', briefing: 'Briefing', meetings: 'Meetings', ...(web ? {} : { records: 'Records' }) };
const NOTE = { todo: '#efe6fb', doing: '#cfe5f9', review: '#d9c8fb', blocked: '#f8c9d6' };
const RUN = { running: 'Running', done: 'Finished', failed: 'Failed', cancelled: 'Stopped by you', interrupted: 'Cut off' };

let S = null, B = null, live = null, seen = null, people = [], repos = [], info = {}, usage = null, usageError = null;
let view = 'office', panel = null, scene = null, offline = false, filter = { project: '', member: '' }, dirtyForm = false;
const saved = (k, v) => { try { if (v === undefined) return localStorage.getItem(`zinc-office-${k}`); localStorage.setItem(`zinc-office-${k}`, v); } catch {} return null; };

const who = (id) => people.find((m) => m.id === id) || { name: 'Nobody', role: '' };
const taskOf = (id) => S.tasks.find((t) => t.id === id);
const projectName = (id) => (S.projects.find((p) => p.id === id) || {}).name || 'No project';
const isOpen = (t) => !['accepted', 'cancelled'].includes(t.status);
const waiting = (t) => t.dependsOn.map(taskOf).filter((x) => x && x.status !== 'accepted');
const reviewOf = (t) => t.reviews.filter((r) => r.round === t.round && r.verdict !== 'none').at(-1);
const resultOf = (t) => t.results.filter((r) => r.round === t.round).at(-1);
const RANK = { urgent: 0, high: 1, normal: 2, low: 3 };
const byRank = (a, b) => RANK[a.priority] - RANK[b.priority] || (a.due || '9').localeCompare(b.due || '9');

async function api(path, body) {
  let res;
  try { res = await source.request(path, body); } catch (e) { if (source.signedOut(e)) return new Promise(() => {}); if (e instanceof TypeError || !web) setOffline(true); throw e instanceof TypeError ? new Error(source.lost) : e; }
  setOffline(false);
  const { status, data } = res;
  if (data.reload) showBanner('ZincUsage was restarted. Reload to go on.', true, button('Reload', () => location.reload()));
  if (status !== 200) throw new Error(data.error || `Error ${status}`);
  return data;
}
function showBanner(text, bad, ...more) { const b = $('banner'); b.hidden = !text; b.className = bad ? 'bad' : ''; b.replaceChildren(text || '', ...more.filter(Boolean)); }
function setOffline(on) {
  if (on === offline) return; offline = on; document.body.classList.toggle('offline', on);
  if (on) showBanner(source.lost, true); else standing();
}
// Things that stay true until dealt with.
function standing() {
  if (info.recovered) showBanner(`The records file was damaged. This is the backup "${info.recovered.from}"; the damaged file is kept at ${info.recovered.kept}.`, true);
  else if (info.demo) showBanner('Demo records, in a separate folder. This is not your real office.', false); else showBanner('');
}

/* ---------- loading ---------- */
// What the office shows besides the records: redrawn when this changes, not at every new time.
const facts = () => JSON.stringify([live && [live.id, live.stage], seen && [seen.ok, seen.list.map((x) => [x.agent, x.state, x.project, x.why])]]);
async function load(force) {
  const d = await api(`state${S && !force ? `?rev=${S.rev}` : ''}`), changed = Boolean(d.state), before = facts(), old = changed && S;
  if (d.state) { S = d.state; people = d.members; repos = d.repos; info = { recovered: d.recovered, dir: d.dir, backups: d.backups, demo: d.demo }; standing(); }
  B = d.briefing; live = d.run; seen = d.sessions || null; info.freeMb = d.freeMb; info.sync = d.sync; drawSync();
  if (changed) draw(); else if (before !== facts()) { drawOffice(); drawLive(); } else drawLive();
  if (old) handoffs(old);
}
// Tasks that changed hands since the last look: a sheet goes from desk to desk.
function handoffs(old) {
  if (!scene || view !== 'office' || simple || document.hidden) return;
  const was = new Map(old.tasks.map((t) => [t.id, t])), has = (t) => (t.status === 'review' ? (t.reviewer && !reviewOf(t) ? t.reviewer : 'luo') : t.assignee);
  for (const t of S.tasks) { const o = was.get(t.id), a = o ? has(o) : 'luo', b = has(t); if (isOpen(t) && a && b && a !== b) scene.pass(a, b, NOTE[t.blocker ? 'blocked' : t.status]); }
}
async function loadUsage(fresh) {
  try { usage = await api(`usage${fresh ? '?fresh=1' : ''}`); usageError = null; } catch (e) { usageError = e.message; }
  drawOffice(); if (panel && panel.kind === 'member') drawDrawer();
}
async function send(action) { const r = await api('action', action); dirtyForm = false; await load(true); return r; }

// The phone page always says how old it is. "Offline" covers both a PC that is off and ZincUsage being closed.
function drawSync() {
  const s = source.sync(), box = $('sync'); if (!web || !box) return; box.hidden = !s; if (!s) return;
  box.className = s.online ? 'on' : 'off'; box.replaceChildren(el('i', `dot ${s.online ? 'run' : 'hand'}`), el('span', {}, el('b', {}, s.online ? 'PC connected' : 'PC offline or ZincUsage closed'), ` Last sync ${when(s.at)}, ${ago(Date.now() - Date.parse(s.at))}`));
}
const pcOff = () => web && !(source.sync() || {}).online;

/* ---------- what is true about a member ---------- */
const mine = (id) => S.tasks.filter((t) => isOpen(t) && (t.assignee === id || (t.reviewer === id && t.status === 'review'))).sort(byRank);
// Sessions opened outside the office, by program. A member is one program, so all of its sessions are at one desk.
const sessionsOf = (id) => { const m = people.find((x) => x.id === id); return seen && seen.ok && m && m.agent ? seen.list.filter((x) => x.agent === m.agent) : []; };
const SEEN = { waiting: ['waiting for you', 'rose'], active: ['working', 'good'], unknown: ['unclear', 'amber'], idle: ['open, idle', 'blue'] };
const DOT = { work: 'run', active: 'run', wait: 'wait', hand: 'hand', unsure: 'unsure', open: 'open', idle: 'idle' };
const LEGEND = [['run', 'Working'], ['wait', 'Waiting for you'], ['hand', 'Started, by hand'], ['open', 'Open, idle'], ['unsure', 'Unclear'], ['idle', 'Nothing open']];
const sum = (list) => Object.entries(SEEN).map(([k, [t]]) => [list.filter((x) => x.state === k).length, t]).filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(', ');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function stateOf(id) {
  if (live && live.by === id) return 'work';
  const s = sessionsOf(id).map((x) => x.state); if (s.includes('waiting')) return 'wait'; if (s.includes('active')) return 'active';
  if (S.tasks.some((t) => t.status === 'doing' && t.assignee === id && !t.runs.some((r) => r.status === 'running'))) return 'hand';
  return s.includes('unknown') ? 'unsure' : s.length ? 'open' : 'idle';
}
function statusLine(m) {
  const s = stateOf(m.id), t = s === 'work' ? taskOf(live.taskId) : S.tasks.find((x) => x.status === 'doing' && x.assignee === m.id);
  if (s === 'work') return `Real run: ${live.kind === 'review' ? 'reviewing' : 'working on'} "${t.title}"`;
  const open = sessionsOf(m.id); if (open.length) return `${plural(open.length, 'session')} of yours: ${sum(open)}`;
  if (s === 'hand') return `Marked as started by hand: "${t.title}"`;
  const was = S.tasks.find((x) => x.runs.some((r) => r.status === 'running' && r.by === m.id)); if (was) return `At the last sync a real run was going: "${was.title}"`;
  const n = mine(m.id).length; return n ? `${n} open task${n > 1 ? 's' : ''}, none started` : 'No open tasks';
}
function connection(m) {
  if (m.kind === 'human') return ['', 'Human owner'];
  if (m.kind === 'manual') return ['amber', 'Not connected: prompts by hand'];
  if (web) return pcOff() ? ['amber', 'Can\'t be started: your PC is offline'] : ['', 'Works on your PC only'];
  if (!usage) return ['', usageError ? 'Could not check' : 'Checking…'];
  const c = usage[m.agent].cli, u = usage[m.agent].usage, fresh = u && Date.now() / 1000 - u.asOf < 900;
  if (!c.found) return ['rose', 'Disconnected: program not found'];
  if (c.signedIn === false) return ['rose', 'Disconnected: not signed in with a plan'];
  if (c.signedIn) return ['good', 'Ready: installed and signed in'];
  return fresh ? ['good', 'Ready: installed, usage answers'] : ['amber', 'Installed; sign-in not confirmed'];
}

/* ---------- drawing ---------- */
function draw() {
  const count = { board: S.tasks.filter(isOpen).length, briefing: B.decide.length + B.blocked.length + B.overdue.length, meetings: S.meetings.filter((m) => m.status === 'proposed').length };
  $('nav').replaceChildren(...Object.entries(VIEWS).map(([k, label]) => el('button', { type: 'button', 'aria-current': k === view ? 'page' : null, onclick: () => go(k) }, label, count[k] ? el('b', {}, String(count[k])) : null)));
  $('office').hidden = view !== 'office'; $('view').hidden = view === 'office';
  if (scene) scene.show(view === 'office');
  drawOffice();
  if (view !== 'office' && !(dirtyForm && $('view').contains(document.activeElement))) $('view').replaceChildren(...{ board: boardView, briefing: briefingView, meetings: meetingsView, records: recordsView }[view]());
  if (!dirtyForm) drawDrawer(); else drawLive();
}
function go(v) { view = v; dirtyForm = false; if (panel && panel.kind !== 'task') panel = null; draw(); if (v !== 'office') $('view').scrollTop = 0; }
function openPanel(p) { panel = p; dirtyForm = false; drawDrawer(); if (scene && p && p.kind === 'member') { const f = scene.floorOf(p.id); if (f && floor !== 'all' && f !== floor) setFloor(f); scene.focus(p.id); } const x = $('drawer').querySelector('.shut'); if (x) x.focus({ preventScroll: true }); $('drawer').scrollTop = 0; drawOffice(); }
function closePanel() { panel = null; dirtyForm = false; $('drawer').hidden = true; if (scene) scene.home(); drawOffice(); }

/* ---------- the office ---------- */
let floor = 'down', tags = new Map(), simple = saved('simple') === '1';
const FLOORS = { up: 'Upstairs', down: 'Studio', all: 'Whole house' };
function setFloor(f) { floor = f; if (scene) scene.floor(f); drawOffice(); }
const drawn = {}; const once = (k, v, fn) => { const s = JSON.stringify(v); if (drawn[k] !== s) { drawn[k] = s; fn(); } }; // a texture is only painted when it changes
// One line over the office: what needs Luo, then what is open on this PC.
function drawNow() {
  const list = seen && seen.ok ? seen.list : [], asks = list.filter((x) => x.state === 'waiting').length, n = B.decide.length, need = [asks ? `${plural(asks, 'session')} waiting` : null, n ? `${plural(n, 'result')} to decide` : null].filter(Boolean).join(', ');
  const places = new Set(list.map((x) => x.project).filter(Boolean)).size, open = !seen ? (web ? 'Open sessions not known' : 'Checking for open sessions') : !seen.ok ? 'Open sessions could not be read' : list.length ? `${plural(list.length, 'session')}${places ? ` in ${plural(places, 'project')}` : ''}: ${sum(list)}` : 'No session open';
  const b = $('now'); b.className = need ? 'float need' : 'float'; b.replaceChildren(...(need ? [el('b', {}, `Needs you: ${need}`)] : []), el('span', {}, open)); b.onclick = () => openPanel({ kind: 'sessions' }); b.setAttribute('aria-pressed', String(Boolean(panel && panel.kind === 'sessions')));
}
function drawOffice() {
  if (!S) return;
  const states = Object.fromEntries(people.map((m) => [m.id, stateOf(m.id)]));
  $('floors').hidden = simple; $('zoom').hidden = false; $('legend').hidden = simple; $('scene').style.visibility = simple ? 'hidden' : ''; $('labels').hidden = simple; $('simple').hidden = !simple;
  $('floors').replaceChildren(...Object.entries(FLOORS).map(([k, t]) => button(t, () => setFloor(k), '', { 'aria-pressed': String(k === floor) })));
  $('zoom').replaceChildren(...(simple ? [] : [button('−', () => scene && scene.zoomBy(0.8), '', { 'aria-label': 'Zoom out' }), button('+', () => scene && scene.zoomBy(1.25), '', { 'aria-label': 'Zoom in' }), button('Reset', () => scene && scene.home(), '')]), button(simple ? '3D office' : 'List', () => { simple = !simple; saved('simple', simple ? '1' : '0'); startScene(); drawOffice(); }, ''));
  const shown = new Set(Object.values(states).map((s) => DOT[s])); $('legend').replaceChildren(...LEGEND.filter(([k]) => shown.has(k)).map(([k, t]) => el('span', {}, el('i', `dot ${k}`), t)));
  drawNow();
  if (simple) { $('simple').replaceChildren(el('div', 'people', ...people.map((m) => el('button', { type: 'button', onclick: () => openPanel({ kind: 'member', id: m.id }) }, el('span', 'row', el('i', `dot ${DOT[states[m.id]]}`), el('b', {}, m.name)), el('span', 'soft', m.role), el('span', 'soft', statusLine(m)))))); return; }
  if (!scene) return;
  scene.states(states);
  const paper = {}; for (const t of S.tasks.filter(isOpen).sort(byRank)) { const at = t.status === 'review' ? (t.reviewer && !reviewOf(t) ? t.reviewer : 'luo') : t.assignee; if (at) (paper[at] ||= []).push(NOTE[t.blocker ? 'blocked' : t.status]); }
  const next = S.meetings.filter((m) => m.status === 'confirmed' && (!m.when || Date.parse(m.when) > Date.now() - 36e5)).sort((a, b) => String(a.when || '9').localeCompare(String(b.when || '9')))[0], asked = S.meetings.filter((m) => m.status === 'proposed').length;
  once('papers', paper, () => scene.papers(paper));
  const plan = { title: next ? next.title : 'No meeting planned', line: next ? (next.when ? when(next.when) : 'No time set') : asked ? `${asked} to confirm` : '' }; once('board', plan, () => scene.board(plan));
  const notes = S.tasks.filter(isOpen).sort(byRank).map((t) => ({ id: t.id, text: t.title, color: NOTE[t.blocker ? 'blocked' : t.status] })); once('wall', notes, () => scene.wall(notes));
  const want = [...people.map((m) => [m.id, m.name, states[m.id], `${m.name}, ${m.role}. ${statusLine(m)}`, m.id === 'luo' ? (B.decide.length ? `${B.decide.length} to decide` : '') : { wait: 'needs you', active: 'working', work: 'working' }[states[m.id]] || '']), ['wall', 'Project wall', null, 'Project wall: open the tasks'], ['meet', 'Meeting room', null, 'Meeting room: open the meetings', asked ? `${asked} to confirm` : '']];
  for (const [id, name, state, title, more] of want) {
    let b = tags.get(id); if (!b) { b = el('button', { type: 'button', class: 'tag', onclick: () => pick(id) }); tags.set(id, b); $('labels').append(b); }
    const key = `${name}|${state}|${title}|${more}`; if (b.dataset.key !== key) { b.dataset.key = key; b.replaceChildren(...(state ? [el('i', `dot ${DOT[state]}`)] : []), name, ...(more ? [el('small', {}, more)] : [])); b.title = title; b.setAttribute('aria-label', title); }
    b.className = state ? 'tag' : 'tag minor'; b.setAttribute('aria-pressed', String(Boolean(panel && panel.id === id)));
  }
}
function pick(id, note) {
  if (id === 'lost') { simple = true; scene = null; showBanner('The 3D view stopped, so this is the list. Reload to try 3D again.', false); return drawOffice(); }
  if (id === null) return panel && closePanel();
  if (id === 'lift') return setFloor(floor === 'down' ? 'up' : 'down');
  if (id === 'wall') return note && taskOf(note) ? openPanel({ kind: 'task', id: note }) : go('board');
  if (id === 'meet') return go('meetings');
  openPanel({ kind: 'member', id });
}
async function startScene() {
  if (simple) { if (scene) scene.show(false); return; }
  if (scene) { scene.show(view === 'office'); return; }
  try {
    const { createScene } = await import('./scene.js?v=bd23bdb6fc');
    scene = createScene($('scene'), { onPick: pick, still: matchMedia('(prefers-reduced-motion: reduce)').matches, onFrame: (where) => { for (const [id, b] of tags) { const p = where(id); b.style.visibility = p ? '' : 'hidden'; if (p) b.style.transform = `translate(${Math.round(p.x)}px,${Math.round(p.y)}px) translate(-50%,-100%)`; } } });
    scene.night(night); scene.floor(floor); scene.show(view === 'office');
  } catch (e) { console.error(e); simple = true; showBanner('This PC could not start the 3D view, so this is the list.', false); }
  drawOffice();
}
const hour = new Date().getHours(); let night = saved('night') ? saved('night') === '1' : hour >= 19 || hour < 7;
function setNight(on) { night = on; document.documentElement.toggleAttribute('data-night', on); $('light').textContent = on ? 'Day' : 'Night'; $('light').setAttribute('aria-label', on ? 'Switch to day' : 'Switch to night'); if (scene) scene.night(on); }
$('light').onclick = () => { setNight(!night); saved('night', night ? '1' : '0'); };

/* ---------- forms ---------- */
const wrong = () => el('p', { class: 'wrong', role: 'alert' });
// Runs fn, shows a refusal under the form, and never sends twice.
function form(kids, submit, fn, cls = 'main') {
  const bad = wrong(), b = el('button', { type: 'submit', class: cls }, submit);
  const f = el('form', { oninput: () => { dirtyForm = true; }, onsubmit: async (e) => { e.preventDefault(); if (b.disabled) return; b.disabled = true; bad.textContent = ''; try { await fn(f); } catch (x) { bad.textContent = x.message; } finally { b.disabled = false; } } }, ...kids, bad, el('div', 'row', b));
  return f;
}
const field = (label, control) => el('label', {}, label, control);
const input = (name, value = '', more = {}) => el('input', { name, value: value ?? '', ...more });
const area = (name, value = '', more = {}) => { const a = el('textarea', { name, ...more }); a.value = value ?? ''; return a; };
const select = (name, options, value) => { const s = el('select', { name }, ...options.map(([v, t]) => el('option', { value: v }, t))); s.value = value ?? ''; return s; };
const tick = (name, text, checked) => el('label', 'tick', el('input', { type: 'checkbox', name, checked: Boolean(checked) }), el('span', {}, text));
const val = (f, n) => f.elements[n].value;
const folded = (title, body, open) => { const d = el('details', { open: Boolean(open) }, el('summary', {}, title), typeof body === 'string' ? el('div', 'say', body) : body); return d; };
const staff = (none) => [['', none], ...people.map((m) => [m.id, `${m.name}, ${m.role}`])];

function taskForm(t = {}, submit, fn) {
  const others = S.tasks.filter((x) => x.id !== t.id && x.status !== 'cancelled' && (isOpen(x) || (t.dependsOn || []).includes(x.id)));
  return form([
    field('Title', input('title', t.title, { required: true, maxLength: 200 })), field('Details', area('detail', t.detail, { placeholder: 'What should be done, and how will you know it is right?' })),
    el('div', 'pair', field('Project', select('project', [['', 'No project'], ...S.projects.map((p) => [p.id, p.name])], t.project)), field('Priority', select('priority', [['urgent', 'Urgent'], ['high', 'High'], ['normal', 'Normal'], ['low', 'Low']], t.priority || 'normal'))),
    el('div', 'pair', t.startedAt ? field('Assignee (use a handoff to change)', input('x', who(t.assignee).name, { disabled: true })) : field('Assignee', select('assignee', staff('Nobody yet'), t.assignee)), field('Reviewer', select('reviewer', staff('No reviewer'), t.reviewer))),
    el('div', 'pair', field('Start', input('start', t.start, { type: 'date' })), field('Due', input('due', t.due, { type: 'date' }))),
    others.length ? folded(`Waits for other tasks${(t.dependsOn || []).length ? ` (${t.dependsOn.length})` : ''}`, el('div', 'stack tight', ...others.map((x) => el('label', 'tick', el('input', { type: 'checkbox', name: 'dep', value: x.id, checked: (t.dependsOn || []).includes(x.id) }), el('span', {}, x.title))))) : null,
    tick('highRisk', 'High risk: every real run needs my typed approval', t.highRisk),
  ], submit, (f) => fn({ title: val(f, 'title'), detail: val(f, 'detail'), project: val(f, 'project'), priority: val(f, 'priority'), ...(t.startedAt ? {} : { assignee: val(f, 'assignee') }), reviewer: val(f, 'reviewer'), start: val(f, 'start'), due: val(f, 'due'),
    dependsOn: [...f.querySelectorAll('[name=dep]:checked')].map((x) => x.value), highRisk: f.elements.highRisk.checked }));
}

/* ---------- drawer ---------- */
const head = (title, sub) => el('div', 'row between', el('div', 'grow', el('h2', {}, title), sub ? el('p', 'soft', sub) : null), button('✕', closePanel, 'shut', { 'aria-label': 'Close' }));
const sect = (title, ...kids) => el('section', 'sect', title ? el('h3', {}, title) : null, ...kids);
function drawDrawer() {
  const d = $('drawer'); if (!panel || !S) { d.hidden = true; return; }
  const kids = { member: memberPanel, task: taskPanel, new: newPanel, sessions: sessionsPanel }[panel.kind](); if (!kids) { panel = null; d.hidden = true; return; }
  const top = d.scrollTop; d.hidden = false; d.replaceChildren(...kids.filter(Boolean)); d.scrollTop = top; drawLive();
}
function newPanel() { return [head('New task'), taskForm({ assignee: panel.assignee, project: filter.project }, 'Create task', async (a) => { const r = await send({ type: 'task.create', ...a }); openPanel({ kind: 'task', id: r.id }); })]; }

function limit(name, w) {
  const left = Math.max(0, Math.round((100 - w.pct) * 10) / 10), fill = el('i', left <= 10 ? 'high' : ''); fill.style.width = `${left}%`;
  const reset = !w.resetsAt ? 'Not started' : w.resetsAt * 1000 < Date.now() ? 'Its reset time has passed; waiting for a new reading' : `Resets in ${span(w.resetsAt * 1000 - Date.now())}, ${when(w.resetsAt * 1000)}`;
  return el('div', 'stack tight', el('div', 'row between', el('span', {}, name), el('b', {}, `${left}% left`)), el('div', 'bar', fill), el('p', 'soft', reset));
}
const windowName = (w, fallback) => `${(w.span || fallback).replace('h', '-hour').replace('d', '-day')} limit`;
function usagePart(m) {
  const u = usage && usage[m.agent], r = u && u.usage;
  if (!r) return sect('Usage', el('p', 'soft', usageError ? `No reading: ${usageError}` : usage ? 'No reading. ZincUsage has not been able to get one.' : 'Loading…'));
  const old = Date.now() / 1000 - r.asOf > 900;
  return sect('Usage', ...[['fiveHour', '5h'], ['weekly', '7d']].filter(([k]) => r[k]).map(([k, l]) => limit(windowName(r[k], l), r[k])),
    u.guard && u.guard.state === 'blocking' ? el('p', {}, pill(`Stopped by the usage guard at ${u.guard.pct}%`, 'rose')) : null,
    el('p', 'soft', `Source: ${r.source}. Read ${ago(Date.now() - r.asOf * 1000)}, ${when(r.asOf * 1000)}.${old ? ' This is an old reading.' : ''}${u.tokensToday != null ? ` Tokens today on this PC: ${u.tokensToday.toLocaleString('en-GB')} (ccusage).` : ''}`),
    web ? null : el('div', 'row', button('Refresh usage', async (e) => { e.target.disabled = true; await loadUsage(true); }, 'plain needs')));
}
function memberPanel() {
  const m = people.find((x) => x.id === panel.id), [tone, text] = connection(m), list = mine(m.id), cli = usage && m.agent && usage[m.agent].cli;
  const past = S.activity.filter((a) => a.by === m.id).slice(-6).reverse();
  return [head(m.name, m.role), el('div', 'stack tight', el('p', {}, m.does), el('p', {}, pill(text, tone)), cli && cli.found ? el('p', 'soft', `${cli.label}${cli.version ? ` ${cli.version}` : ''}`) : null),
    sect('Right now', el('p', {}, statusLine(m)), m.kind === 'cli' ? el('div', { class: 'sess stack tight', 'data-id': m.id }) : m.kind === 'manual' && !web ? el('p', 'soft', 'No AI program is linked to Nova. Open a task, copy the prompt into any chat, and bring the result back.') : null, live && live.by === m.id ? liveBox() : null),
    m.agent ? usagePart(m) : null,
    sect('Open tasks', ...(list.length ? list.map((t) => card(t, t.assignee !== m.id ? 'to review' : '')) : [el('p', 'soft', 'None.')]), web ? null : el('div', 'row', button('New task', () => openPanel({ kind: 'new', assignee: m.id }), 'plain needs'))),
    past.length ? sect('Recently', history(past)) : null];
}
const history = (list) => el('ul', 'log', ...list.map((a) => el('li', {}, el('span', {}, a.text), el('span', 'soft', `${a.title ? `${a.title}. ` : ''}${when(a.at)}, ${a.how === 'cli' ? 'seen by the runner' : a.how === 'office' ? 'office' : 'recorded by hand'}`))));

/* ---------- a task ---------- */
function flags(t) {
  const w = isOpen(t) ? waiting(t) : [], late = isOpen(t) && t.due && t.due < today(), rv = reviewOf(t);
  return [t.blocker && pill('Blocked', 'rose'), w.length && pill(`Waits for ${w.length}`, 'amber'), late && pill('Overdue', 'rose'), ['urgent', 'high'].includes(t.priority) && isOpen(t) && pill(t.priority === 'urgent' ? 'Urgent' : 'High', 'amber'), live && live.taskId === t.id && pill('Real run going', 'good'),
    t.status === 'review' && pill(rv ? (rv.verdict === 'pass' ? 'Review passed' : 'Review: changes') : 'Not reviewed', rv ? (rv.verdict === 'pass' ? 'good' : 'amber') : ''), t.round > 1 && isOpen(t) && pill(`Round ${t.round}`), t.highRisk && pill('High risk', 'rose')].filter(Boolean);
}
const card = (t, extra) => el('button', { type: 'button', class: 'task', onclick: () => openPanel({ kind: 'task', id: t.id }) }, el('b', {}, t.title), el('span', 'soft', [projectName(t.project), t.assignee ? who(t.assignee).name : 'Unassigned', t.due && `due ${day(t.due)}`, extra].filter(Boolean).join(' · ')), el('span', 'row', ...flags(t)));
const how = (r) => (r.how === 'cli' ? pill('Real run', 'good') : pill('By hand', 'amber'));

let doing = null; // which small form is open in the task drawer
// The phone page's task: states, people and dates. The words stay on the PC.
function taskSummary(t) {
  const line = (label, r, extra) => (r ? el('div', 'row', el('b', {}, `${who(r.by).name}'s ${label}`), how(r), extra, el('span', 'soft', `round ${t.round}, ${when(r.at)}`)) : null), res = resultOf(t), rv = reviewOf(t), w = waiting(t);
  return [head(t.title, projectName(t.project)), el('div', 'row', pill(STATUS[t.status], TONE[t.status]), ...flags(t)), live && live.taskId === t.id ? el('div', 'say live', '') : null,
    el('table', 'facts', ...[['Assignee', t.assignee ? who(t.assignee).name : 'Nobody yet'], ['Reviewer', t.reviewer ? who(t.reviewer).name : 'None'], ['Start', t.start && day(t.start)], ['Due', t.due && day(t.due)], ['Created', when(t.createdAt)], ['Started', t.startedAt && when(t.startedAt)], ['Accepted', t.acceptance && `${when(t.acceptance.at)}${t.acceptance.reviewed ? '' : ', without a passed review'}`], ['Last change', when(t.updatedAt)]].filter(([, v]) => v).map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))),
    w.length && isOpen(t) ? sect('Waits for', ...w.map((x) => card(x))) : null, res || rv ? sect('This round', line('result', res), rv ? line('review', rv, pill(rv.verdict === 'pass' ? 'Passed' : 'Changes needed', rv.verdict === 'pass' ? 'good' : 'amber')) : null) : null,
    el('p', 'soft', `Details, results and notes stay on your PC. ${isOpen(t) ? `Runs and decisions are made there too${pcOff() ? ', and it is offline now' : ''}.` : ''}`)];
}
function taskPanel() {
  const t = taskOf(panel.id); if (!t) return null;
  if (web) return taskSummary(t);
  if (doing && doing.id !== t.id) doing = null;
  const act = (type, more = {}) => send({ type, id: t.id, seen: t.updatedAt, ...more }), step = (name) => { doing = doing && doing.name === name ? null : { id: t.id, name }; dirtyForm = false; drawDrawer(); const f = $('drawer').querySelector('form :is(input,textarea,select)'); if (f) f.focus(); };
  const done = async (type, more) => { await act(type, more); doing = null; drawDrawer(); };
  const a = people.find((m) => m.id === t.assignee), r = people.find((m) => m.id === t.reviewer), res = resultOf(t), rv = reviewOf(t), busy = live && live.taskId === t.id, stuck = t.blocker || waiting(t).length;
  const B2 = (text, name, cls) => button(text, () => step(name), `${cls || 'plain'} needs`, { 'aria-expanded': String(Boolean(doing && doing.name === name)) });
  const moves = [];
  if (!busy && ['todo', 'doing'].includes(t.status) && !stuck && a) {
    if (a.kind === 'cli') moves.push(B2(`Run ${a.name}`, 'run', 'main'));
    moves.push(B2('Prompt by hand', 'prompt', a.kind === 'manual' ? 'main' : 'plain'));
    if (t.status === 'todo') moves.push(button('Mark as started', (e) => quick(e, () => act('task.start')), 'plain needs'));
    moves.push(B2('Bring back a result', 'submit', a.kind === 'human' ? 'main' : 'plain'));
  }
  if (!busy && t.status === 'review') {
    if (r && r.kind === 'cli' && (!res || res.by !== r.id)) moves.push(B2(`Ask ${r.name} to review`, 'review', rv ? 'plain' : 'main'));
    moves.push(B2('Record a review', 'verdict'), B2('Accept', 'accept', rv && rv.verdict === 'pass' ? 'main' : 'plain'), B2('Send back', 'rework'));
  }
  const side = [];
  if (isOpen(t)) { if (!busy) side.push(B2('Edit', 'edit'), B2('Hand off', 'handoff')); side.push(t.blocker ? B2('Unblock', 'unblock') : B2('Block', 'block'), B2('Add deliverable', 'deliverable')); }
  side.push(B2('Note', 'note')); if (isOpen(t)) { if (!busy) side.push(B2('Cancel task', 'cancel')); } else side.push(button('Reopen', (e) => quick(e, () => act('task.reopen')), 'plain needs'));
  const forms = {
    run: () => runForm(t, 'work'), review: () => runForm(t, 'review'), prompt: () => promptBox(t, 'work'),
    edit: () => taskForm(t, 'Save', (x) => done('task.update', x)),
    submit: () => form([el('p', 'soft', `This is recorded as ${who(t.assignee).name}'s work, brought back by hand.`), field('Result', area('result', '', { required: true })), field('Evidence: how can it be checked?', area('evidence', '', { required: true, placeholder: 'A file, a commit, a test output, a link' }))], 'Send to review', (f) => done('task.submit', { result: val(f, 'result'), evidence: val(f, 'evidence') })),
    verdict: () => el('div', 'stack', form([field('Who reviewed it?', select('by', staff('Choose'), t.reviewer && (!res || t.reviewer !== res.by) ? t.reviewer : 'luo')), field('Verdict', select('verdict', [['pass', 'Passed'], ['changes', 'Changes needed']], 'pass')), field('What was checked?', area('notes', '', { required: true }))], 'Record review', (f) => done('task.review', { by: val(f, 'by'), verdict: val(f, 'verdict'), notes: val(f, 'notes') })), t.reviewer ? promptBox(t, 'review') : null),
    accept: () => { const ok = rv && rv.verdict === 'pass'; return form([el('p', {}, ok ? `${who(rv.by).name}'s review passed. Your acceptance closes the task.` : rv ? 'The last review asked for changes.' : 'Nobody has reviewed this result.'), ok ? null : tick('without', 'Accept it anyway, without a passed review'), field('Note (optional)', area('note'))].filter(Boolean), 'Accept as Luo', (f) => done('task.accept', { confirm: true, withoutReview: !ok && f.elements.without.checked, note: val(f, 'note') })); },
    rework: () => form([field('What has to change?', area('notes', '', { required: true }))], 'Send back', (f) => done('task.rework', { notes: val(f, 'notes') })),
    handoff: () => form([field('Hand to', select('to', staff('Choose').filter(([id]) => id !== t.assignee), '')), field('What should they know?', area('note', '', { required: true }))], 'Hand off', (f) => done('task.handoff', { to: val(f, 'to'), note: val(f, 'note') })),
    block: () => form([field('What is in the way?', area('reason', '', { required: true }))], 'Mark as blocked', (f) => done('task.block', { reason: val(f, 'reason') })),
    unblock: () => form([field('How was it solved? (optional)', area('note'))], 'Unblock', (f) => done('task.unblock', { note: val(f, 'note') })),
    deliverable: () => form([field('Name', input('label', '', { required: true })), field('Link or path', input('ref', '', { required: true }))], 'Add', (f) => done('task.deliverable', { label: val(f, 'label'), ref: val(f, 'ref') })),
    note: () => form([field('Note', area('text', '', { required: true }))], 'Add note', (f) => done('task.note', { text: val(f, 'text') })),
    cancel: () => form([field('Why? (optional)', area('reason'))], 'Cancel this task', (f) => done('task.cancel', { reason: val(f, 'reason') }), 'plain danger'),
  };
  const items = [...t.results.map((x) => ({ at: x.at, round: x.round, node: () => el('div', 'stack tight', el('div', 'row', el('b', {}, `${who(x.by).name}'s result`), how(x), el('span', 'soft', `round ${x.round}, ${when(x.at)}`)), folded('Read the result', x.text, x === res && t.status === 'review'), x.evidence ? el('p', 'soft', `Evidence: ${x.evidence}`) : null, x.runId ? filesOf(t, x.runId) : null) })),
    ...t.reviews.map((x) => ({ at: x.at, node: () => el('div', 'stack tight', el('div', 'row', el('b', {}, `${who(x.by).name}'s review`), how(x), pill({ pass: 'Passed', changes: 'Changes needed', none: 'No clear verdict: read it' }[x.verdict], { pass: 'good', changes: 'amber' }[x.verdict]), el('span', 'soft', `round ${x.round}, ${when(x.at)}`)), folded('Read the review', x.notes, false)) })),
    ...t.notes.map((x) => ({ at: x.at, node: () => el('div', 'stack tight', el('div', 'row', el('b', {}, x.kind === 'rework' ? 'Luo sent it back' : 'Note'), el('span', 'soft', when(x.at))), el('p', { style: 'white-space:pre-wrap' }, x.text)) })),
    ...t.runs.filter((x) => !['running', 'done'].includes(x.status)).map((x) => ({ at: x.endedAt || x.startedAt, node: () => el('div', 'stack tight', el('div', 'row', el('b', {}, `${who(x.by).name}'s ${x.kind} run`), pill(RUN[x.status], x.status === 'cancelled' ? '' : 'rose'), el('span', 'soft', when(x.endedAt || x.startedAt))), x.error ? el('p', 'soft', x.error) : null) }))].sort((x, y) => y.at.localeCompare(x.at));
  const log = S.activity.filter((x) => x.ref === t.id).reverse();
  return [head(t.title, `${projectName(t.project)} · ${t.assignee ? who(t.assignee).name : 'unassigned'}${t.reviewer ? `, reviewed by ${who(t.reviewer).name}` : ''}`), el('div', 'row', pill(STATUS[t.status], TONE[t.status]), ...flags(t)),
    t.detail ? el('div', 'say', t.detail) : null, t.start || t.due ? el('p', 'soft', [t.start && `Starts ${day(t.start)}`, t.due && `Due ${day(t.due)}`].filter(Boolean).join(' · ')) : null,
    t.blocker ? el('p', {}, el('b', {}, 'Blocked: '), t.blocker.reason) : null, waiting(t).length && isOpen(t) ? el('div', 'stack tight', el('b', {}, 'Waits for'), ...waiting(t).map((x) => card(x))) : null, !a && isOpen(t) ? el('p', 'soft', 'Assign it to someone (Edit) to go on.') : null,
    t.acceptance ? el('p', {}, pill(`Accepted by Luo, ${when(t.acceptance.at)}`, 'good'), t.acceptance.reviewed ? '' : ' Without a passed review.', t.acceptance.note ? ` ${t.acceptance.note}` : '') : null,
    busy ? liveBox() : null, moves.length ? el('div', 'row', ...moves) : null, el('div', 'row', ...side), wrongBox = wrong(), doing && forms[doing.name] ? sect(null, forms[doing.name]()) : null,
    t.deliverables.length ? sect('Deliverables', ...t.deliverables.map((d) => el('div', 'stack tight', el('b', {}, d.label), el('span', { class: 'soft', style: 'overflow-wrap:anywhere' }, d.ref)))) : null,
    items.length ? sect('Work and reviews', ...items.map((i) => i.node())) : null, sect('History', folded(`${log.length} entries`, history(log)), el('p', 'soft', `Created ${when(t.createdAt)}. Last change ${when(t.updatedAt)}.`))];
}
let wrongBox = null;
async function quick(e, fn) { e.target.disabled = true; try { await fn(); } catch (x) { if (wrongBox) wrongBox.textContent = x.message; e.target.disabled = false; } }

function filesOf(t, runId) {
  const run = t.runs.find((r) => r.id === runId), box = el('div', 'stack tight');
  if (run && run.files && run.files.length) box.append(el('p', 'soft', `Changed: ${run.files.map((f) => f.name).slice(0, 12).join(', ')}${run.files.length > 12 ? ` and ${run.files.length - 12} more` : ''}. Not applied to the project.`));
  if (run && run.tokens) box.append(el('p', 'soft', `Tokens: ${run.tokens.in.toLocaleString('en-GB')} in, ${run.tokens.out.toLocaleString('en-GB')} out. Paid by your plan, no API key.`));
  box.append(el('div', 'row', button('Prompt, full answer and changes', async (e) => {
    e.target.disabled = true;
    try {
      const f = await api(`run?id=${runId}`); const p = S.projects.find((x) => x.id === t.project);
      box.append(...[folded('Prompt it got', f.prompt || 'No longer on this PC.'), f.answer && f.answer.length > 200000 ? folded('Full answer', f.answer) : null, f.patch ? el('details', { open: true }, el('summary', {}, 'Changes'), el('div', 'say code', f.patch)) : null,
        f.patch && p && p.path ? el('div', 'stack tight', el('p', 'soft', 'To use the changes, run this yourself:'), el('div', 'say code', `git -C "${p.path}" apply --3way "${f.folder}\\changes.patch"`)) : null, el('p', 'soft', `Files: ${f.folder}`)].filter(Boolean)); e.target.remove();
    } catch (x) { e.target.disabled = false; box.append(el('p', 'wrong', x.message)); }
  })));
  return box;
}
function promptBox(t, kind) {
  const box = el('div', 'stack tight', el('p', 'soft', 'Loading…'));
  api(`prompt?task=${t.id}&kind=${kind}`).then(({ prompt }) => box.replaceChildren(el('p', 'soft', kind === 'review' ? 'Paste this into the reviewer\'s chat, then record what it said above.' : `Paste this into ${t.assignee === 'nova' ? 'the chat you use for Nova' : 'any AI chat, or give it to the person'}. Nothing is sent from here. Then use "Bring back a result".`), el('div', 'say', prompt), el('div', 'row', button('Copy prompt', (e) => copy(prompt, e.target), 'main'))), (e) => box.replaceChildren(el('p', 'wrong', e.message)));
  return box;
}
// Shows exactly what will be started before asking for a yes.
function runForm(t, kind) {
  const m = people.find((x) => x.id === (kind === 'review' ? t.reviewer : t.assignee)), box = el('div', 'stack'), modes = (usage && usage[m.agent].cli.modes) || ['read'];
  let mode = 'read', extra = '', turn = 0;
  async function show() {
    const now = ++turn; box.replaceChildren(el('p', 'soft', 'Checking…'));
    let p; try { p = await api('preflight', { taskId: t.id, kind, mode, extra }); } catch (e) { if (now === turn) box.replaceChildren(el('p', 'wrong', e.message)); return; } if (now !== turn) return;
    const top = [kind === 'work' && modes.includes('edit') && t.project && repos.includes(t.project) ? field('What may it do?', (() => { const s = select('mode', [['read', 'Look and answer only'], ['edit', 'Also change files, in a throwaway copy']], mode); s.onchange = () => { mode = s.value; show(); }; return s; })()) : null,
      field('Anything to add? (optional)', (() => { const a = area('extra', extra); a.style.minHeight = '60px'; a.onchange = () => { extra = a.value; show(); }; return a; })()),
      el('p', 'soft', `${p.project && repos.includes(t.project) ? `Works on a copy of ${p.project}'s last commit.` : 'Works without project files.'} ${p.limits || ''} At most ${p.minutes} minutes, one run at a time. Uses ${m.name}'s plan, never an API key.`), folded('Exact prompt', p.prompt), p.command ? folded('Exact command', p.command) : null].filter(Boolean);
    if (p.problems.length) return box.replaceChildren(...top, el('div', 'stack tight', ...p.problems.map((x) => el('p', 'wrong', x))), el('div', 'row', button('Check again', show)));
    box.replaceChildren(form([...top, ...p.approvals.map((a) => (a.word ? field(`${a.text} Type ${a.word} to allow it.`, input(`ok_${a.id}`, '', { required: true, autocomplete: 'off' })) : tick(`ok_${a.id}`, a.text)))], kind === 'review' ? `Start ${m.name}'s review` : `Start ${m.name}`, async (f) => {
      const approved = Object.fromEntries(p.approvals.map((a) => [a.id, a.word ? val(f, `ok_${a.id}`).trim() : f.elements[`ok_${a.id}`].checked]));
      await api('dispatch', { taskId: t.id, kind, mode, extra: val(f, 'extra'), confirm: true, approved }); doing = null; dirtyForm = false; await load(true); poll();
    }));
  }
  show(); return box;
}
function liveBox() { return el('div', 'say live', ''); }
// The open sessions, in a member's panel or all together. Filled in place, so an open form keeps what was typed.
function drawSessions() {
  for (const box of document.querySelectorAll('.sess')) {
    const id = box.dataset.id, list = id ? sessionsOf(id) : seen ? seen.list : [];
    const none = !seen ? (web ? (pcOff() ? 'Your PC is offline, so its open sessions are not known.' : 'Your PC has not sent its open sessions yet.') : 'Checking…') : !seen.ok ? 'The running programs could not be read, so open sessions are not known.' : 'No session is open.';
    box.replaceChildren(...(list.length && seen.ok ? list.map((x) => el('div', 'session', el('i', `dot ${{ active: 'run', waiting: 'wait', idle: 'open', unknown: 'unsure' }[x.state]}`), el('div', 'grow', el('b', {}, x.project || 'Folder not known'), el('p', 'soft', `${id ? '' : `${people.find((m) => m.agent === x.agent)?.name}. `}${x.last ? `Last activity ${ago(Date.now() - Date.parse(x.last))}` : 'No activity seen yet'}.${x.why ? ` ${x.why}` : ''}`)), pill(...SEEN[x.state]))) : [el('p', 'soft', none)]));
  }
}
function sessionsPanel() {
  const n = B.decide.length;
  return [head('On this PC', 'Claude Code, Codex and agy sessions opened outside the office'), el('div', { class: 'sess stack tight' }),
    sect('Your decision', ...(n ? B.decide.map((id) => card(taskOf(id))) : [el('p', 'soft', 'No result is waiting for you.')])),
    folded('How this is known', el('div', 'stack tight', el('p', {}, 'Claude Code writes down whether it is busy, waiting or idle. For Codex and agy, the office looks at which kind of event came last in their logs. What was said is not kept, shown or sent.'), el('p', {}, 'Codex and agy do not write down that they are asking for permission. Three quiet minutes in the middle of a turn are shown as unclear.'), el('p', {}, web ? 'Your PC sends the program, the state, an office project\'s name and the time. Other folders are not named.' : 'Runs started by the office are left out here, because they have their own line at the desk.')))];
}
function drawLive() {
  drawSessions();
  for (const box of document.querySelectorAll('.live')) {
    if (!live) { box.textContent = 'The run has ended.'; continue; }
    if (box.dataset.run !== live.id) { box.dataset.run = live.id; const id = live.id; box.style.whiteSpace = 'normal'; box.replaceChildren(el('div', 'stack tight', el('div', 'row between', el('b', 'title'), web ? null : button('Stop', async (e) => { e.target.disabled = true; try { await api('stop', { id }); } catch (x) { e.target.textContent = x.message; } load().catch(() => {}); }, 'plain danger needs')), el('div', 'lines soft'))); }
    box.querySelector('.title').textContent = `${who(live.by).name}: ${live.stage}, ${span(Date.now() - live.startedAt)}`;
    box.querySelector('.lines').replaceChildren(...(live.lines.length ? live.lines.slice(-6).map((l) => el('p', { style: 'overflow-wrap:anywhere' }, l.text)) : [el('p', {}, web ? 'Its output is on your PC.' : 'No output yet.')]));
  }
}

/* ---------- other views ---------- */
const title = (text, ...more) => el('div', 'row between', el('h2', {}, text), el('div', 'row', ...more));
function boardView() {
  const fits = (t) => (!filter.member || t.assignee === filter.member || t.reviewer === filter.member), all = S.tasks.filter(fits), list = all.filter((t) => !filter.project || t.project === filter.project).sort(byRank);
  const groups = [...S.projects, { id: null, name: 'No project' }].map((p) => ({ p, ts: all.filter((t) => t.project === p.id && t.status !== 'cancelled') })).filter((g) => g.ts.length || g.p.id === filter.project);
  const wall = groups.length ? el('div', 'wall', ...groups.map(({ p, ts }) => { const n = (f) => ts.filter(f).length, parts = [['s-accepted', n((t) => t.status === 'accepted')], ['s-review', n((t) => t.status === 'review' && !t.blocker)], ['s-doing', n((t) => t.status === 'doing' && !t.blocker)], ['s-blocked', n((t) => isOpen(t) && t.blocker)], ['s-todo', n((t) => t.status === 'todo' && !t.blocker)]];
    return el('button', { type: 'button', 'aria-pressed': String(filter.project === p.id), disabled: p.id === null, onclick: () => { filter.project = filter.project === p.id ? '' : p.id; draw(); } }, el('b', {}, p.name), el('div', 'strip', ...parts.filter(([, c]) => c).map(([c, k]) => el('i', { class: c, style: `flex:${k}` }))), el('span', 'soft', `${n(isOpen)} open, ${n((t) => t.status === 'accepted')} accepted`)); })) : null;
  const m = select('member', staff('Everyone'), filter.member); m.setAttribute('aria-label', 'Member'); m.style.width = 'auto'; m.onchange = () => { filter.member = m.value; draw(); };
  const cols = ['todo', 'doing', 'review', 'accepted'].map((s) => { const ts = list.filter((t) => t.status === s); if (s === 'accepted') ts.sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt)); return el('div', 'col', el('h3', {}, `${STATUS[s]} (${ts.length})`), ...(ts.length ? ts.slice(0, s === 'accepted' ? 12 : 200).map((t) => card(t)) : [el('p', 'soft', 'Nothing here.')])); });
  const gone = list.filter((t) => t.status === 'cancelled');
  return [title('Project wall', m, web ? null : button('New task', () => openPanel({ kind: 'new', assignee: filter.member || null }), 'main needs')), wall, S.tasks.length ? el('div', 'board', ...cols) : el('p', 'empty', web ? 'No tasks yet.' : 'No tasks yet. Create one here, or click a member in the office.'), S.older ? el('p', 'soft', `${S.older} older accepted task${S.older > 1 ? 's are' : ' is'} only on your PC and not counted here.`) : null, gone.length ? folded(`Cancelled (${gone.length})`, el('div', 'stack tight', ...gone.map((t) => card(t)))) : null].filter(Boolean);
}
function briefingText() {
  const line = (label, ids) => (ids.length ? `${label}:\n${ids.map((id) => { const t = taskOf(id); return `- ${t.title} (${projectName(t.project)}, ${t.assignee ? who(t.assignee).name : 'unassigned'}${t.due ? `, due ${t.due}` : ''}${t.blocker ? `, blocked${t.blocker.reason ? `: ${t.blocker.reason}` : ''}` : ''})`; }).join('\n')}` : null);
  return [`You are Nova, COO of Luo's small company. This is the office's own record for ${B.day}. Suggest today's order of work, what Luo has to decide, and what to move. Use only what is listed; ask if something is missing.`, line('Waiting for Luo\'s decision', B.decide), line('Waiting for a review', B.review), line('Blocked', B.blocked), line('Overdue', B.overdue), line('Due within 3 days', B.due), line('Ready to start', B.next), line('Accepted in the last 24 hours', B.accepted)].filter(Boolean).join('\n\n');
}
function briefingView() {
  const part = (name, ids, none) => el('section', 'card stack', el('h3', {}, `${name} (${ids.length})`), ...(ids.length ? ids.map((id) => card(taskOf(id))) : [el('p', 'soft', none)]));
  const r = B.runs, say = B.decide.length ? `${B.decide.length} result${B.decide.length > 1 ? 's' : ''} waiting for your decision.` : B.blocked.length ? `${B.blocked.length} task${B.blocked.length > 1 ? 's are' : ' is'} blocked.` : B.overdue.length ? `${B.overdue.length} overdue.` : B.open ? 'Nothing needs your decision right now.' : 'No open tasks.';
  const quota = usage ? people.filter((m) => m.agent).map((m) => { const u = usage[m.agent].usage; if (!u) return el('p', {}, el('b', {}, m.name), ' no reading'); const w = ['fiveHour', 'weekly'].filter((k) => u[k]).map((k) => `${Math.max(0, Math.round(100 - u[k].pct))}% of ${u[k].span || (k === 'fiveHour' ? '5h' : '7d')}`); return el('p', {}, el('b', {}, m.name), ` ${w.join(', ')} left`, el('span', 'soft', ` read ${ago(Date.now() - u.asOf * 1000)}`)); }) : [el('p', 'soft', usageError || 'Loading…')];
  return [title(`Briefing for ${day(B.day)}`, button('Copy for Nova', (e) => copy(briefingText(), e.target))), el('p', { style: 'font-size:19px;font-weight:600' }, say),
    el('div', 'grid', part('Your decision', B.decide, 'Nothing is waiting for you.'), part('Waiting for a review', B.review, 'None.'), part('Blocked', B.blocked, 'None.'), part('Overdue', B.overdue, 'None.'), part('Due within 3 days', B.due, 'None.'), part('Ready to start', B.next, 'None.'), part('Accepted in the last 24 hours', B.accepted, 'None.'),
      el('section', 'card stack', el('h3', {}, 'Plans and real runs'), ...quota, el('p', 'soft', `Real runs in the last 24 hours: ${r.done} finished, ${r.failed} failed, ${r.stopped} stopped.`))),
    el('p', 'soft', `Counted from the office's records ${web ? 'on your PC ' : ''}at ${when(B.at)}.${web && B.day !== today() ? ' That was another day, so due dates may have passed since.' : ''} No AI wrote this.`)];
}
let proposing = false, deciding = null;
function meetingsView() {
  const f = proposing ? el('section', 'card', form([field('Title', input('title', '', { required: true })), field('Agenda', area('agenda')), el('div', 'pair', field('When (optional)', input('when', '', { type: 'datetime-local' })), field('About a task (optional)', select('taskId', [['', 'No task'], ...S.tasks.filter(isOpen).map((t) => [t.id, t.title])], ''))), el('fieldset', { style: 'border:0;padding:0;margin:0' }, el('legend', { style: 'font-weight:600;font-size:14px' }, 'Who'), ...people.map((m) => el('label', 'tick', el('input', { type: 'checkbox', name: 'who', value: m.id, checked: m.id === 'luo' }), el('span', {}, m.name))))], 'Propose', async (x) => {
    await send({ type: 'meeting.propose', title: val(x, 'title'), agenda: val(x, 'agenda'), when: val(x, 'when'), taskId: val(x, 'taskId') || null, attendees: [...x.querySelectorAll('[name=who]:checked')].map((i) => i.value) }); proposing = false; draw(); })) : null;
  const item = (m) => { const bad = wrong(), decide = (status) => button({ confirmed: 'Confirm', declined: 'Decline' }[status], async (e) => { e.target.disabled = true; try { await send({ type: 'meeting.decide', id: m.id, status }); } catch (x) { bad.textContent = x.message; e.target.disabled = false; } }, 'plain needs');
    return el('section', 'card stack tight', el('div', 'row between', el('h3', {}, m.title), pill({ proposed: 'Proposed', confirmed: 'Confirmed', declined: 'Declined', held: 'Held' }[m.status], { proposed: 'violet', confirmed: 'blue', held: 'good' }[m.status])), el('p', 'soft', [m.when ? when(m.when) : 'No time set', m.attendees.map((i) => who(i).name).join(', ')].join(' · ')), m.agenda ? el('p', { style: 'white-space:pre-wrap' }, m.agenda) : null, m.taskId && taskOf(m.taskId) ? card(taskOf(m.taskId)) : null, m.outcome ? el('div', 'say', m.outcome) : null,
      !web && ['proposed', 'confirmed'].includes(m.status) ? el('div', 'row', m.status === 'proposed' ? decide('confirmed') : null, decide('declined'), button('Record what was decided', () => { deciding = deciding === m.id ? null : m.id; dirtyForm = false; draw(); }, 'plain needs')) : null, bad, deciding === m.id ? form([field('What was decided?', area('outcome', '', { required: true }))], 'Save', async (x) => { await send({ type: 'meeting.decide', id: m.id, status: 'held', outcome: val(x, 'outcome') }); deciding = null; draw(); }) : null); };
  const list = [...S.meetings].sort((a, b) => ['proposed', 'confirmed'].includes(b.status) - ['proposed', 'confirmed'].includes(a.status) || b.updatedAt.localeCompare(a.updatedAt));
  return [title('Meetings', web ? null : button(proposing ? 'Close' : 'Propose a meeting', () => { proposing = !proposing; dirtyForm = false; draw(); }, proposing ? 'plain' : 'main needs')), el('p', 'soft', web ? 'Agendas and decisions stay on your PC.' : 'Proposals and notes only. No calendar is changed and no AI is called.'), f, list.length ? el('div', 'grid', ...list.map(item)) : proposing ? null : el('p', 'empty', 'No meetings yet.')].filter(Boolean);
}
function phoneCard() {
  const y = info.sync || {}, bad = wrong(), box = el('div', 'stack tight'), set = (on) => async (e) => { e.target.disabled = true; try { await api('sync', { on, confirm: true }); await load(true); } catch (x) { bad.textContent = x.message; e.target.disabled = false; } };
  const what = 'It gets titles, projects, members, states, dates, meeting titles, the briefing, and which AI sessions are open: program, state, office project and time. Never details, notes, reasons, results, reviews\' text, prompts, files or folders.';
  const kids = !y.available ? [el('p', 'soft', 'Off. Nothing leaves this PC. The phone page isn\'t set up for the office yet.')] : y.on ? [el('p', {}, pill('On', 'good'), ` ${y.ok ? `Last sent ${ago(Date.now() - y.ok)}.` : 'Nothing sent yet; it takes about a minute.'}`), y.error ? el('p', 'wrong', `Last problem: ${y.error}`) : null, el('p', 'soft', `${what} Sent while the ZincUsage widget runs.`), el('div', 'row', button('Switch off and remove it there', set(false), 'plain danger needs'))]
    : [el('p', {}, pill(y.clearing ? 'Off, removing the copy' : 'Off')), y.clearing && y.error ? el('p', 'wrong', `Not removed yet: ${y.error}`) : null, el('p', 'soft', `See this office on your phone, read-only, with your ZincLog sign-in. ${what}`), y.connected ? el('div', 'row', button('Switch on', set(true), 'main needs')) : el('p', 'soft', 'First connect this PC: tray menu, Phone page.')];
  return el('section', 'card stack', el('h3', {}, 'Phone page'), ...kids, el('div', 'row', button('Show exactly what is sent', async (e) => { e.target.disabled = true; try { box.replaceChildren(el('div', 'say code', JSON.stringify(await api('snapshot'), null, 1))); } catch (x) { bad.textContent = x.message; } e.target.disabled = false; })), box, bad);
}
let shown = 40;
function recordsView() {
  const say = el('p', { class: 'soft', role: 'status' }), bad = wrong(); let picked = null;
  const file = el('input', { type: 'file', accept: '.json,application/json' }), go2 = button('Replace the records with this backup', async () => { go2.disabled = true; bad.textContent = ''; try { await api('restore', { confirm: true, backup: picked }); await load(true); } catch (e) { bad.textContent = e.message; go2.disabled = false; } }, 'plain danger needs'); go2.hidden = true;
  file.onchange = async () => { bad.textContent = ''; go2.hidden = true; try { picked = JSON.parse(await file.files[0].text()); say.textContent = `${(picked.tasks || []).length} tasks, ${(picked.meetings || []).length} meetings in this file. You now have ${S.tasks.length} and ${S.meetings.length}. A copy of the records as they are now is kept first.`; go2.hidden = false; } catch { bad.textContent = 'That file is not a backup.'; } };
  const save = async (e) => { try { const d = await api('export'), a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' })), download: `zinc-office-${today()}.json` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } catch (x) { e.target.textContent = x.message; } };
  const log = [...S.activity].reverse();
  return [title('Records'), el('div', 'grid',
    el('section', 'card stack', el('h3', {}, 'Backup'), el('p', 'soft', `Everything stays on this PC, in ${info.dir}. It is separate from your usage numbers and ZincLog.`), el('div', 'row', button('Save a backup file', save, 'main needs')), el('p', 'soft', info.backups.length ? `Automatic copies: ${info.backups.length}, newest from ${when(info.backups[0].at)}.` : 'The first automatic copy is made with the next change.'), field('Restore from a file', file), say, el('div', 'row', go2), bad),
    phoneCard(), el('section', 'card stack', el('h3', {}, 'Projects'), ...S.projects.map((p) => el('div', 'stack tight', el('b', {}, p.name), el('span', { class: 'soft', style: 'overflow-wrap:anywhere' }, !p.path ? 'No folder: prompts by hand, or runs without files' : repos.includes(p.id) ? p.path : `${p.path} (not a Git repository, so no runs)`))), folded('Add a project', form([field('Name', input('name', '', { required: true })), field('Folder (optional, a Git repository)', input('path'))], 'Add', (f) => send({ type: 'project.add', name: val(f, 'name'), path: val(f, 'path') }).then(() => draw()))))),
    el('section', 'card stack', el('h3', {}, `Activity (${log.length})`), log.length ? history(log.slice(0, shown)) : el('p', 'soft', 'Nothing yet.'), log.length > shown ? el('div', 'row', button('Show more', () => { shown += 100; draw(); })) : null)];
}

/* ---------- running ---------- */
let timer = null;
function poll() { clearTimeout(timer); timer = setTimeout(async () => { try { if (!(web && document.hidden)) { const first = !S; await load(); if (first) { standing(); startScene(); loadUsage(); } } } catch (e) { if (web) { showBanner(e.message, offline); drawSync(); } } poll(); }, web ? 60000 : live ? 2000 : document.hidden ? 12000 : 5000); }
addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel) closePanel(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S) { drawSync(); load().catch(() => {}); loadUsage(); } });
setNight(night);
source.start(async () => {
  try { await load(); } catch (e) { showBanner(e.message, !web); }
  if (S) { startScene(); loadUsage(); }
  poll(); setInterval(() => { if (!document.hidden && S) loadUsage(); }, 60000);
  if (web) setInterval(() => { if (!document.hidden) { drawSync(); if (S && pcOff() && (live || seen)) { live = null; seen = null; draw(); } } }, 30000);
});

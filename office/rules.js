// What can happen to a task, as one pure function: act(state, action) -> the changed record's id, or throws Refused.
// The page, the runner and the tests all go through here, so a task can't reach "accepted" by any other way.
//
//   todo -> doing -> review -> accepted        blocked and waiting-for-another-task are flags on top of these
//            ^---- rework ----'                cancelled can be reopened
//
// how: 'manual' = Luo recorded it; 'cli' = the runner saw the real program do it; 'office' = bookkeeping.
const crypto = require('crypto');
const { MEMBERS, memberOf } = require('./members');

const VERSION = 1;
const STATUSES = ['todo', 'doing', 'review', 'accepted', 'cancelled'];
const PRIORITIES = ['urgent', 'high', 'normal', 'low'];
const ACTIVITY_MAX = 5000;

class Refused extends Error {}
const refuse = (message) => { throw new Refused(message); };
const newId = (p) => `${p}_${crypto.randomBytes(6).toString('hex')}`;
const emptyState = () => ({ v: VERSION, rev: 0, projects: [], tasks: [], meetings: [], activity: [] });

function text(v, name, max, required = false) {
  if (v == null || v === '') return required ? refuse(`${name} is needed.`) : '';
  if (typeof v !== 'string') refuse(`${name} must be text.`);
  const s = v.trim();
  if (required && !s) refuse(`${name} is needed.`);
  if (s.length > max) refuse(`${name} is too long (${s.length} characters, at most ${max}).`);
  return s;
}
function day(v, name) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) refuse(`${name} is not a date.`);
  return v;
}
const oneOf = (v, list, name) => (list.includes(v) ? v : refuse(`${name} is not one of: ${list.join(', ')}.`));
const member = (v, name) => (v == null || v === '' ? null : memberOf(v) ? v : refuse(`${name} is not a member who takes tasks.`));

const round = (t) => t.results.filter((r) => r.round === t.round);
const lastResult = (t) => round(t).at(-1) || null;
const lastReview = (t) => t.reviews.filter((r) => r.round === t.round && r.verdict !== 'none').at(-1) || null;
const running = (t) => t.runs.some((r) => r.status === 'running');
const waitingFor = (state, t) => t.dependsOn.map((id) => state.tasks.find((x) => x.id === id)).filter((x) => x && x.status !== 'accepted');

// A task may not wait for itself, directly or through others.
function checkDepends(state, id, dependsOn) {
  if (!Array.isArray(dependsOn)) refuse('Dependencies must be a list.');
  const list = [...new Set(dependsOn)];
  const seen = new Set();
  const visit = (x) => {
    if (x === id) refuse('That would make the task wait for itself.');
    if (seen.has(x)) return;
    seen.add(x);
    const t = state.tasks.find((y) => y.id === x) || refuse('A task it depends on does not exist.');
    t.dependsOn.forEach(visit);
  };
  list.forEach(visit);
  return list;
}

const FIELDS = {
  title: (s, t, v) => text(v, 'Title', 200, true),
  detail: (s, t, v) => text(v, 'Details', 20000),
  project: (s, t, v) => (v == null || v === '' ? null : s.projects.some((p) => p.id === v) ? v : refuse('That project does not exist.')),
  priority: (s, t, v) => oneOf(v, PRIORITIES, 'Priority'),
  assignee: (s, t, v) => member(v, 'Assignee'),
  reviewer: (s, t, v) => member(v, 'Reviewer'),
  start: (s, t, v) => day(v, 'Start date'),
  due: (s, t, v) => day(v, 'Due date'),
  dependsOn: (s, t, v) => checkDepends(s, t.id, v),
  highRisk: (s, t, v) => v === true,
};
function setFields(state, t, a) {
  const changed = [];
  for (const k of Object.keys(FIELDS)) {
    if (!(k in a)) continue;
    const v = FIELDS[k](state, t, a[k]);
    if (JSON.stringify(v) !== JSON.stringify(t[k])) { t[k] = v; changed.push(k); }
  }
  if (t.start && t.due && t.start > t.due) refuse('The start date is after the due date.');
  return changed;
}

const name = (id) => (memberOf(id) || { name: 'nobody' }).name;
const open = (t) => (['accepted', 'cancelled'].includes(t.status) ? refuse(`This task is ${t.status}. Reopen it first.`) : t);
const idle = (t) => (running(t) ? refuse('An AI is working on this task right now. Wait, or stop it first.') : t);
function ready(state, t) {
  open(idle(t));
  if (t.blocker) refuse(`This task is blocked: ${t.blocker.reason}`);
  const w = waitingFor(state, t);
  if (w.length) refuse(`This task waits for: ${w.map((x) => x.title).join(', ')}.`);
  return t;
}

const ACTIONS = {
  'task.create': (s, a, c) => {
    const t = { id: newId('t'), title: '', detail: '', project: null, priority: 'normal', assignee: null, reviewer: null, start: null, due: null,
      dependsOn: [], highRisk: false, status: 'todo', blocker: null, round: 1, handoffs: [], deliverables: [], results: [], reviews: [], runs: [], notes: [],
      createdAt: c.at, updatedAt: c.at, startedAt: null, submittedAt: null, acceptedAt: null };
    setFields(s, t, { ...a, title: a.title });
    if (!t.title) refuse('Title is needed.');
    s.tasks.push(t);
    return [t, `Created${t.assignee ? ` for ${name(t.assignee)}` : ''}`];
  },
  'task.update': (s, a, c) => {
    const t = idle(open(c.task));
    if ('assignee' in a && a.assignee !== t.assignee && t.startedAt) refuse('Work has started. Use a handoff, so the change is on record.');
    const changed = setFields(s, t, a);
    return changed.length ? [t, `Changed ${changed.join(', ')}`] : null;
  },
  'task.start': (s, a, c) => {
    const t = ready(s, c.task);
    if (t.status !== 'todo') refuse('This task has already started.');
    if (!t.assignee) refuse('Assign it to someone first.');
    t.status = 'doing'; t.startedAt ||= c.at;
    return [t, `Marked as started by ${name(t.assignee)}`, t.assignee];
  },
  'task.handoff': (s, a, c) => {
    const t = idle(open(c.task));
    const to = member(a.to, 'The new owner') || refuse('Choose who takes over.');
    if (to === t.assignee) refuse(`${name(to)} already has this task.`);
    const note = text(a.note, 'The handoff note', 5000, true);
    t.handoffs.push({ from: t.assignee, to, note, at: c.at });
    t.assignee = to;
    return [t, `Handed from ${name(t.handoffs.at(-1).from)} to ${name(to)}: ${note}`];
  },
  'task.block': (s, a, c) => {
    const t = open(c.task);
    t.blocker = { reason: text(a.reason, 'The reason', 2000, true), at: c.at };
    return [t, `Blocked: ${t.blocker.reason}`];
  },
  'task.unblock': (s, a, c) => {
    const t = open(c.task);
    if (!t.blocker) refuse('This task is not blocked.');
    const note = text(a.note, 'The note', 2000);
    t.blocker = null;
    return [t, `Unblocked${note ? `: ${note}` : ''}`];
  },
  // A result someone brought back by hand. The evidence is what makes it checkable, so it is not optional.
  'task.submit': (s, a, c) => {
    const t = ready(s, c.task);
    if (t.status === 'review') refuse('This task is already in review.');
    if (!t.assignee) refuse('Assign it to someone first.');
    addResult(t, { by: t.assignee, how: 'manual', text: text(a.result, 'The result', 200000, true), evidence: text(a.evidence, 'Evidence', 20000, true) }, c);
    return [t, `Result from ${name(t.assignee)} recorded by hand, sent to review`, t.assignee];
  },
  'task.deliverable': (s, a, c) => {
    const t = open(c.task);
    t.deliverables.push({ label: text(a.label, 'The name', 200, true), ref: text(a.ref, 'The link or path', 2000, true), at: c.at });
    return [t, `Deliverable added: ${t.deliverables.at(-1).label}`];
  },
  'task.review': (s, a, c) => {
    const t = idle(c.task);
    if (t.status !== 'review') refuse('Only a task in review can be reviewed.');
    const by = member(a.by, 'The reviewer') || refuse('Choose who reviewed it.');
    addReview(t, { by, how: 'manual', verdict: oneOf(a.verdict, ['pass', 'changes'], 'The verdict'), notes: text(a.notes, 'Review notes', 50000, true) }, c);
    return [t, `Review by ${name(by)} recorded by hand: ${a.verdict === 'pass' ? 'passed' : 'changes needed'}`, by];
  },
  'task.accept': (s, a, c) => {
    const t = idle(c.task);
    if (t.status !== 'review') refuse('Only a task in review can be accepted.');
    if (a.confirm !== true) refuse('Accepting needs your confirmation.');
    if (t.blocker) refuse(`This task is blocked: ${t.blocker.reason}`);
    const r = lastReview(t), passed = r && r.verdict === 'pass';
    if (!passed && a.withoutReview !== true) refuse(r ? 'The last review asked for changes. Accept anyway only on purpose.' : 'Nobody has reviewed this yet. Accept anyway only on purpose.');
    t.status = 'accepted'; t.acceptedAt = c.at;
    t.acceptance = { at: c.at, note: text(a.note, 'The note', 5000), reviewed: Boolean(passed) };
    return [t, `Accepted by Luo${passed ? '' : ' without a passed review'}`];
  },
  'task.rework': (s, a, c) => {
    const t = idle(c.task);
    if (t.status !== 'review') refuse('Only a task in review can be sent back.');
    const notes = text(a.notes, 'What to change', 20000, true);
    t.notes.push({ at: c.at, kind: 'rework', round: t.round, text: notes });
    t.round += 1; t.status = 'todo'; t.submittedAt = null;
    return [t, `Sent back for rework (round ${t.round}): ${notes}`];
  },
  'task.note': (s, a, c) => {
    const t = c.task;
    t.notes.push({ at: c.at, kind: 'note', round: t.round, text: text(a.text, 'The note', 20000, true) });
    return [t, 'Note added'];
  },
  'task.cancel': (s, a, c) => {
    const t = idle(open(c.task));
    t.status = 'cancelled';
    const reason = text(a.reason, 'The reason', 2000);
    return [t, `Cancelled${reason ? `: ${reason}` : ''}`];
  },
  'task.reopen': (s, a, c) => {
    const t = c.task;
    if (!['accepted', 'cancelled'].includes(t.status)) refuse('This task is still open.');
    t.status = 'todo'; t.round += 1; t.acceptedAt = null; t.acceptance = null; t.submittedAt = null;
    return [t, `Reopened (round ${t.round})`];
  },
  'meeting.propose': (s, a, c) => {
    const who = [...new Set(Array.isArray(a.attendees) ? a.attendees : [])];
    who.forEach((x) => member(x, 'An attendee'));
    if (who.length < 2) refuse('A meeting needs at least two members.');
    const when = text(a.when, 'The time', 40);
    if (when && !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(when)) refuse('The time is not a date and time.');
    const m = { id: newId('m'), title: text(a.title, 'Title', 200, true), agenda: text(a.agenda, 'Agenda', 10000), attendees: who, when: when || null,
      taskId: a.taskId ? (s.tasks.some((t) => t.id === a.taskId) ? a.taskId : refuse('That task does not exist.')) : null,
      status: 'proposed', outcome: '', createdAt: c.at, updatedAt: c.at };
    s.meetings.push(m);
    return [m, `Meeting proposed: ${m.title}`];
  },
  'meeting.decide': (s, a, c) => {
    const m = s.meetings.find((x) => x.id === a.id) || refuse('That meeting does not exist.');
    const to = oneOf(a.status, ['confirmed', 'declined', 'held'], 'The decision');
    if (!(m.status === 'proposed' || (m.status === 'confirmed' && to !== 'confirmed'))) refuse(`This meeting is already ${m.status}.`);
    if (to === 'held') m.outcome = text(a.outcome, 'What was decided', 20000, true);
    m.status = to; m.updatedAt = c.at;
    return [m, `Meeting ${to}: ${m.title}`];
  },
  'project.add': (s, a) => {
    const p = { id: newId('p'), name: text(a.name, 'The project name', 80, true), path: a.checkedPath || null };
    if (s.projects.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) refuse('There is already a project with that name.');
    s.projects.push(p);
    return [p, `Project added: ${p.name}`];
  },
  // Only the runner sends these (api.js refuses them from the page).
  'run.start': (s, a, c) => {
    const t = c.task;
    if (a.run.kind === 'review') { idle(t); if (t.status !== 'review') refuse('Only a task in review can be reviewed.'); } else {
      ready(s, t);
      if (t.status === 'review') refuse('This task is already in review.');
      t.status = 'doing'; t.startedAt ||= c.at;
    }
    t.runs.push({ ...a.run, status: 'running', round: t.round, startedAt: c.at, endedAt: null, error: null });
    return [t, `${name(a.run.by)} started a real ${a.run.kind} run${a.run.approval ? ' (you approved the risk)' : ''}`, a.run.by, 'cli'];
  },
  'run.end': (s, a, c) => {
    const t = c.task, r = t.runs.find((x) => x.id === a.runId && x.status === 'running') || refuse('That run is not running.');
    Object.assign(r, { status: a.status, endedAt: c.at, error: a.error || null, tokens: a.tokens || null, files: a.files || [] });
    const did = { done: 'finished', failed: 'failed', cancelled: 'was stopped by you', interrupted: 'was cut off' }[a.status];
    if (a.status !== 'done') {
      if (r.kind === 'work') t.status = 'todo'; // nobody is working on it any more
    } else if (r.kind === 'review') {
      addReview(t, { by: r.by, how: 'cli', runId: r.id, verdict: a.verdict || 'none', notes: a.text }, c);
    } else addResult(t, { by: r.by, how: 'cli', runId: r.id, text: a.text, evidence: a.evidence }, c);
    const verdict = r.kind === 'review' && a.status === 'done' ? `: ${{ pass: 'passed', changes: 'changes needed' }[a.verdict] || 'no clear verdict'}` : '';
    return [t, `${name(r.by)}'s ${r.kind} run ${did}${verdict}${a.error ? `: ${a.error}` : ''}`, r.by, 'cli'];
  },
};

function addResult(t, r, c) {
  t.results.push({ id: newId('r'), round: t.round, at: c.at, ...r });
  t.status = 'review'; t.startedAt ||= c.at; t.submittedAt = c.at;
}
// Nobody passes their own work. Luo may, because the final say is his anyway.
function addReview(t, r, c) {
  const last = lastResult(t);
  if (last && last.by === r.by && r.by !== 'luo') refuse(`${name(r.by)} did this work, so someone else has to review it.`);
  t.reviews.push({ id: newId('v'), round: t.round, at: c.at, ...r });
}

// Works on `state` in place (store.js hands it a copy). Returns the record that changed, or null if nothing did.
function act(state, action, at = new Date().toISOString()) {
  const type = action && action.type;
  if (!Object.hasOwn(ACTIONS, type)) refuse('Unknown action.');
  const c = { at };
  if (type !== 'task.create' && /^(task|run)\./.test(type)) {
    c.task = state.tasks.find((t) => t.id === action.id) || refuse('That task does not exist.');
    if (action.seen && action.seen !== c.task.updatedAt) refuse('This task changed somewhere else. Look at it again first.');
  }
  const out = ACTIONS[type](state, action, c);
  if (!out) return null;
  const [rec, line, by = 'luo', how = type.startsWith('run.') ? 'cli' : 'manual'] = out;
  rec.updatedAt = at;
  state.activity.push({ id: newId('a'), at, type, ref: rec.id, title: rec.title || rec.name, by, how, text: line.slice(0, 500) });
  if (state.activity.length > ACTIVITY_MAX) state.activity.splice(0, state.activity.length - ACTIVITY_MAX);
  return rec;
}

// For a backup file being restored: everything the page and rules rely on has to be there and the right kind.
function checkState(s) {
  const bad = (m) => refuse(`This is not a usable Zinc Office backup: ${m}.`);
  if (!s || typeof s !== 'object' || s.v !== VERSION) bad(s && s.v > VERSION ? 'it comes from a newer version' : 'wrong or missing version');
  for (const k of ['projects', 'tasks', 'meetings', 'activity']) if (!Array.isArray(s[k]) || s[k].some((x) => !x || typeof x !== 'object' || typeof x.id !== 'string')) bad(`"${k}" is damaged`);
  const ids = new Set();
  for (const x of [...s.projects, ...s.tasks, ...s.meetings]) { if (!/^[a-z]+_[\w-]{1,60}$/.test(x.id) || ids.has(x.id)) bad(`bad or repeated id ${String(x.id).slice(0, 40)}`); ids.add(x.id); }
  for (const p of s.projects) if (typeof p.name !== 'string' || !(p.path === null || typeof p.path === 'string')) bad('a project is damaged');
  for (const t of s.tasks) {
    if (typeof t.title !== 'string' || typeof t.detail !== 'string' || !STATUSES.includes(t.status) || !PRIORITIES.includes(t.priority) || !Number.isInteger(t.round)) bad(`task ${t.id} is damaged`);
    for (const k of ['dependsOn', 'handoffs', 'deliverables', 'results', 'reviews', 'runs', 'notes']) if (!Array.isArray(t[k])) bad(`task ${t.id} is damaged`);
    if ([t.assignee, t.reviewer].some((m) => m && !memberOf(m)) || (t.project && !ids.has(t.project)) || t.dependsOn.some((d) => !s.tasks.some((x) => x.id === d))) bad(`task ${t.id} points at something missing`);
    if (t.results.some((r) => typeof r.text !== 'string') || t.reviews.some((r) => typeof r.notes !== 'string')) bad(`task ${t.id} is damaged`);
  }
  for (const m of s.meetings) if (typeof m.title !== 'string' || !Array.isArray(m.attendees)) bad('a meeting is damaged');
  return { v: VERSION, rev: Number.isInteger(s.rev) ? s.rev : 0, projects: s.projects, tasks: s.tasks, meetings: s.meetings, activity: s.activity };
}

module.exports = { act, checkState, emptyState, Refused, refuse, text, newId, waitingFor, lastResult, lastReview, running, STATUSES, PRIORITIES, MEMBERS };

// The daily CEO briefing: counted from the records, no AI and no guessing.
const { waitingFor, lastReview } = require('./rules');

const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const RANK = { urgent: 0, high: 1, normal: 2, low: 3 };

function briefing(state, now = new Date()) {
  const today = localDay(now), since = now.getTime() - 86400000;
  const soon = localDay(new Date(now.getTime() + 3 * 86400000));
  const open = state.tasks.filter((t) => !['accepted', 'cancelled'].includes(t.status));
  const recent = (iso) => iso && Date.parse(iso) >= since && Date.parse(iso) <= now.getTime();
  const order = (a, b) => RANK[a.priority] - RANK[b.priority] || (a.due || '9').localeCompare(b.due || '9');
  const ids = (list) => list.sort(order).map((t) => t.id);
  const runs = state.tasks.flatMap((t) => t.runs).filter((r) => recent(r.startedAt));
  return {
    day: today, at: now.toISOString(),
    decide: ids(open.filter((t) => t.status === 'review' && (lastReview(t) || !t.reviewer))),
    review: ids(open.filter((t) => t.status === 'review' && !lastReview(t) && t.reviewer)),
    blocked: ids(open.filter((t) => t.blocker)),
    overdue: ids(open.filter((t) => t.due && t.due < today)),
    due: ids(open.filter((t) => t.due && t.due >= today && t.due <= soon)),
    next: ids(open.filter((t) => t.status === 'todo' && !t.blocker && !waitingFor(state, t).length && (!t.start || t.start <= today))).slice(0, 5),
    accepted: state.tasks.filter((t) => t.status === 'accepted' && recent(t.acceptedAt)).map((t) => t.id),
    meetings: state.meetings.filter((m) => m.status === 'proposed' || (m.status === 'confirmed' && (!m.when || m.when.slice(0, 10) >= today))).map((m) => m.id),
    runs: { done: runs.filter((r) => r.status === 'done').length, failed: runs.filter((r) => ['failed', 'interrupted'].includes(r.status)).length, stopped: runs.filter((r) => r.status === 'cancelled').length },
    open: open.length,
  };
}

module.exports = { briefing, localDay };

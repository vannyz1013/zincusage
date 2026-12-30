// Finding sessions opened outside the office, on made-up files in a throwaway home folder.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSessions, describe } = require('../office/sessions');

const NOW = Date.UTC(2026, 11, 31, 4), SECRET = 'PRIVATE words';
function pc(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zinc-sess-')), own = path.join(home, 'office'); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const w = { home, own, now: NOW, alive: new Map(), held: new Set(), started: new Map(), run: null, looks: 0 };
  const put = (f, text, at = w.now) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); fs.utimesSync(f, at / 1000, at / 1000); return f; };
  w.put = put;
  w.claude = (pid, status, cwd = 'C:\\w\\app', more = {}) => { w.alive.set(pid, 'claude'); put(path.join(home, '.claude', 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId: `s-${pid}`, cwd, name: SECRET, status, updatedAt: w.now - 5000, ...more })); };
  w.codex = (n, events, cwd = 'C:\\w\\lab', { at = w.now, source = 'cli', held = true } = {}) => {
    const id = `${NOW.toString(16).padStart(12, '0').replace(/^(.{8})(.{4})$/, '$1-$2')}-7000-8000-${String(n).padStart(12, '0')}`, d = new Date(NOW); w.alive.set(9000, 'codex');
    const lock = put(path.join(home, '.codex', 'thread-writer-locks', `${id}.lock`), ''); if (held) w.held.add(lock);
    const f = path.join(home, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'), `rollout-x-${id}.jsonl`);
    put(f, [{ timestamp: 'x', type: 'session_meta', payload: { id, cwd, source } }, ...events].map((e) => JSON.stringify(e)).join('\n') + '\n', at); return f;
  };
  w.agy = (id, steps, at = w.now) => { w.alive.set(7000, 'agy'); w.started.set(7000, NOW - 60000); return put(path.join(home, '.gemini', 'antigravity-cli', 'brain', id, '.system_generated', 'logs', 'transcript.jsonl'), steps.map((s, i) => JSON.stringify({ step_index: i, source: 'MODEL', type: s[0], status: s[1], created_at: 'x', content: SECRET, ...(s[2] ? { tool_calls: [{ name: 'x' }] } : {}) })).join('\n') + '\n', at); };
  const look = createSessions({ home, ownDir: own, ownRun: () => w.run, processes: async () => { w.looks++; return w.alive; }, startTimes: async () => w.started, held: (f) => w.held.has(f), running: (pid) => w.alive.has(pid), now: () => w.now });
  w.look = async () => { w.now += 9000; return (await look()).sessions; }; w.again = look;
  return w;
}
const ev = (type) => ({ timestamp: 'x', type: 'event_msg', payload: { type, text: SECRET } }), item = (type, more) => ({ timestamp: 'x', type: 'response_item', payload: { type, ...more, content: SECRET } });
const states = (list) => list.map((x) => x.state);

test('Claude Code: its own status, only while it runs, never the office\'s own runs', async (t) => {
  const w = pc(t); w.claude(1, 'busy'); w.claude(2, 'waiting'); w.claude(3, 'idle'); w.claude(4, 'shell'); w.claude(5, 'something new'); w.claude(6, 'busy'); w.claude(7, 'busy'); w.claude(8, 'busy', path.join(w.own, 'work', 'run_1'));
  w.alive.delete(6); w.alive.set(7, 'notepad'); w.put(path.join(w.home, '.claude', 'sessions', '9.json'), '{half'); w.put(path.join(w.home, '.claude', 'sessions', '1.key'), SECRET);
  assert.deepEqual(states(await w.look()).sort(), ['active', 'active', 'idle', 'unknown', 'waiting']);
});
test('Codex: the turn in its log, followed as it grows', async (t) => {
  const w = pc(t), f = w.codex(1, [ev('task_started'), item('message')]), add = (...e) => { fs.appendFileSync(f, e.map((x) => JSON.stringify(x)).join('\n') + '\n'); fs.utimesSync(f, w.now / 1000, w.now / 1000); };
  let [s] = await w.look(); assert.deepEqual([s.agent, s.state, s.cwd], ['codex', 'active', 'C:\\w\\lab']);
  add(item('function_call', { name: 'request_user_input' })); assert.deepEqual(states(await w.look()), ['waiting']); add(item('function_call_output')); assert.deepEqual(states(await w.look()), ['active']);
  add(ev('task_complete')); assert.deepEqual(states(await w.look()), ['idle']); fs.appendFileSync(f, JSON.stringify(ev('task_started')).slice(0, 40)); assert.deepEqual(states(await w.look()), ['idle']);
  fs.appendFileSync(f, `${JSON.stringify(ev('task_started')).slice(40)}\n`); fs.utimesSync(f, w.now / 1000, w.now / 1000); assert.deepEqual(states(await w.look()), ['active']);
  w.now += 4 * 60000; [s] = await w.look(); assert.equal(s.state, 'unknown'); assert.match(s.why, /Quiet/); // a long step or a question: it doesn't say
  add(ev('turn_aborted')); assert.deepEqual(states(await w.look()), ['idle']); w.held.clear(); assert.deepEqual(await w.look(), []);
});
test('Codex: leftover locks, helpers, the office\'s own runs and a long turn', async (t) => {
  const w = pc(t); w.codex(1, [ev('task_started')], 'C:\\w', { held: false }); w.codex(2, [ev('task_started')], 'C:\\w', { source: { subagent: 'review' } }); w.codex(3, [ev('task_started')], path.join(w.own, 'work', 'run_2'));
  w.codex(4, [ev('task_started'), ...Array.from({ length: 900 }, () => item('message', { text: 'x'.repeat(1000) }))], 'C:\\long'); w.codex(5, []);
  assert.deepEqual((await w.look()).map((x) => [x.cwd, x.state]).sort(), [['C:\\long', 'active'], ['C:\\w\\lab', 'unknown']]);
});
test('agy: the last step in its log; older conversations and the office\'s own run are left out', async (t) => {
  const w = pc(t); w.agy('old', [['USER_INPUT', 'DONE']], NOW - 3600000); const f = w.agy('one', [['USER_INPUT', 'DONE'], ['PLANNER_RESPONSE', 'DONE', true]]);
  assert.deepEqual((await w.look()).map((x) => [x.agent, x.state, x.cwd]), [['gemini', 'active', null]]);
  fs.appendFileSync(f, `${JSON.stringify({ step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: `${SECRET} "type":"USER_INPUT"` })}\n`); fs.utimesSync(f, w.now / 1000, w.now / 1000); assert.deepEqual(states(await w.look()), ['idle']);
  w.run = { by: 'gemini', startedAt: Date.now() - 60000 }; // the folder's real age counts
  assert.deepEqual(await w.look(), []); w.run = null; w.alive.clear(); assert.deepEqual(await w.look(), []);
  w.alive.set(7000, 'agy'); w.started.set(7000, w.now + 1e6); const [s] = await w.look(); assert.equal(s.state, 'unknown'); // open, nothing asked yet
});
test('a running program alone is no work, and nothing said in a session gets out', async (t) => {
  const w = pc(t); w.alive.set(1, 'claude'); w.alive.set(2, 'codex'); assert.deepEqual(await w.look(), []);
  w.claude(3, 'busy', path.join(w.home, 'proj', 'sub')); w.claude(4, 'idle', path.join(w.home, 'thesis-secret')); w.codex(1, [ev('task_started')]); w.agy('a', [['USER_INPUT', 'DONE']]);
  await w.look(); const found = await w.again(), projects = [{ id: 'p', name: 'My project', path: path.join(w.home, 'proj') }];
  const here = describe(found, projects, { home: w.home }), phone = describe(found, projects, { home: w.home, only: true });
  assert.doesNotMatch(JSON.stringify([here, phone]), /PRIVATE/); assert.ok(here.list.some((x) => x.project === 'thesis-secret'));
  assert.doesNotMatch(JSON.stringify(phone), /thesis|proj"|zinc-sess|why|[\\/]/); assert.deepEqual(phone.list.map((x) => x.project).sort(), ['Another folder', 'Another folder', 'My project', null].sort());
});
test('the programs are listed every 30 s, but a new session shows at once and a closed one goes at once', async (t) => {
  const w = pc(t); w.claude(1, 'busy'); await w.look(); await w.look(); assert.equal(w.looks, 1); w.claude(2, 'idle'); assert.equal((await w.look()).length, 2); assert.equal(w.looks, 2);
  w.alive.delete(1); assert.deepEqual(states(await w.look()), ['idle']); assert.equal(w.looks, 3 - 1); w.now += 30000; await w.look(); assert.equal(w.looks, 3);
});
test('several askers share one look, and a failed look says so', async (t) => {
  const w = pc(t); await Promise.all([w.again(), w.again(), w.again()]); assert.equal(w.looks, 1);
  const r = await createSessions({ home: w.home, processes: async () => null })(); assert.deepEqual([r.ok, r.sessions], [false, []]);
});

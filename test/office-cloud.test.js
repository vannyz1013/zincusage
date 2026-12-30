// The office on the phone page: the real cloud/office-schema.sql beside schema.sql, and what the PC sends.
// No network, no real account.
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { open, sql, A, B, skip } = require('./office-db');
const { snapshot, pushOffice, setSync, status } = require('../cloud/office-push');
const { act, emptyState } = require('../office/rules');
const { openStore } = require('../office/store');

const key = (c) => c.repeat(64), hash = (k) => crypto.createHash('sha256').update(k).digest('hex');
const denied = (p) => assert.rejects(p, /permission denied/);
const catalog = async (db, but = '^$') => JSON.stringify((await db.query(`select 'r' k, c.relname n, c.relkind::text || c.relacl::text || c.relrowsecurity d from pg_class c where relnamespace = 'public'::regnamespace and relname !~ $1
  union all select 'a', attrelid::regclass || '.' || attname, atttypid::regtype || coalesce(attacl::text, '') || attnotnull from pg_attribute join pg_class c on c.oid = attrelid where relnamespace = 'public'::regnamespace and attnum > 0 and relname !~ $1
  union all select 'f', proname, pg_get_functiondef(oid) || coalesce(proacl::text, '') from pg_proc where pronamespace = 'public'::regnamespace and proname !~ $1
  union all select 'c', conname, pg_get_constraintdef(oid) from pg_constraint where conrelid::regclass::text !~ $1 and connamespace = 'public'::regnamespace
  union all select 'p', policyname, tablename || cmd || roles::text || qual from pg_policies where tablename !~ $1
  union all select 't', tgname, tgrelid::regclass::text || coalesce(tgconstrrelid::regclass::text, '') from pg_trigger where tgrelid::regclass::text = 'zincusage_state' order by 1, 2, 3`, [but])).rows);

test('two accounts: each sees only its own snapshot, nobody can write, a wrong key does nothing', { skip }, async () => {
  const { db, as } = await open(); await db.exec(sql('schema.sql')); await db.exec(sql('office-schema.sql'));
  const push = async (k, p) => (await as('anon', null, 'select public.zincoffice_push($1, $2) ok', [k, p]))[0].ok, read = async (u) => (await as('authenticated', u, 'select user_id, payload from public.zincoffice_state')).map((r) => r.payload);
  assert.equal(await push(key('a'), { n: 1 }), 'unknown'); // nobody connected yet
  for (const [u, k] of [[A, key('a')], [B, key('b')]]) await as('authenticated', u, 'select public.zincusage_connect($1)', [hash(k)]);
  assert.equal(await push(key('a'), { who: 'A' }), 'stored'); assert.deepEqual(await read(B), []); assert.equal(await push(key('b'), { who: 'B' }), 'stored');
  assert.deepEqual(await read(A), [{ who: 'A' }]); assert.deepEqual(await read(B), [{ who: 'B' }]); assert.deepEqual(await read(null), []);
  assert.deepEqual(await as('authenticated', B, 'select 1 from public.zincoffice_state where user_id = $1', [A]), []); assert.equal((await as('authenticated', A, 'select count(*)::int n from public.zincoffice_state'))[0].n, 1);
  for (const [r, u] of [['anon', null], ['authenticated', A]]) { await denied(as(r, u, "update public.zincoffice_state set payload = '{}'")); await denied(as(r, u, 'delete from public.zincoffice_state')); await denied(as(r, u, `insert into public.zincoffice_state values ('${A}', '{}', now())`)); await denied(as(r, u, 'truncate public.zincoffice_state')); }
  await denied(as('anon', null, 'select * from public.zincoffice_state')); await denied(as('authenticated', A, 'select public.zincoffice_push($1, $2)', [key('a'), {}]));
  for (const bad of [key('c'), hash(key('a')), null, '', "' or 1=1", key('A')]) assert.equal(await push(bad, { n: 9 }), 'unknown');
  assert.equal(await push(key('a'), { n: 2 }), 'wait'); assert.deepEqual(await read(A), [{ who: 'A' }]);
  await db.exec("update public.zincoffice_state set updated_at = now() - interval '2 minutes'"); assert.equal(await push(key('a'), { n: 3 }), 'stored'); assert.deepEqual(await read(A), [{ n: 3 }]); assert.deepEqual(await read(B), [{ who: 'B' }]);
  await db.exec("update public.zincoffice_state set updated_at = now() - interval '2 minutes'"); for (const bad of [[], 'x', { x: crypto.randomBytes(150000).toString('hex') }]) await assert.rejects(push(key('a'), JSON.stringify(bad)), /check constraint/);
  await as('authenticated', A, 'select public.zincusage_connect($1)', [hash(key('d'))]); assert.equal(await push(key('a'), { n: 4 }), 'unknown'); // the old PC is cut off here too
  assert.equal(await push(key('d'), null), 'cleared'); assert.deepEqual(await read(A), []); assert.deepEqual(await read(B), [{ who: 'B' }]);
  await db.exec(`delete from auth.users where id = '${B}'`); assert.equal((await db.query('select count(*)::int n from public.zincoffice_state')).rows[0].n, 0);
});

test('the migration changes nothing of ZincUsage; the check query agrees; undo removes all of it and usage goes on', { skip }, async () => {
  const { db, as } = await open(); await db.exec(sql('schema.sql')); const before = await catalog(db), look = async () => (await db.query(sql('office-verify.sql'))).rows[0], check = async () => Object.values(await look()).slice(0, 6), print = (await look()).everything_else;
  assert.deepEqual(await check(), [false, false, false, false, false, true]);
  await db.exec(sql('office-schema.sql')); assert.deepEqual(await check(), Array(6).fill(true)); assert.equal(await catalog(db, '^zincoffice'), before);
  await assert.rejects(db.exec(sql('office-schema.sql')), /already exists/); await db.exec('rollback'); assert.deepEqual(await check(), Array(6).fill(true)); // twice is refused and harmless
  assert.match(print, /^[0-9a-f]{32}$/); assert.equal((await look()).everything_else, print);
  for (const change of ['grant select on public.zincusage_state to anon', 'alter table public.zincusage_state add column x int', 'drop policy zincusage_state_own on public.zincusage_state', 'alter function public.zincusage_disconnect() reset search_path']) { await db.exec(`begin; ${change}`); assert.notEqual((await look()).everything_else, print, change); await db.exec('rollback'); }
  await db.exec('grant select on public.zincoffice_state to anon'); assert.equal((await check())[3], false); // it does notice
  await as('authenticated', A, 'select public.zincusage_connect($1)', [hash(key('a'))]); await as('anon', null, 'select public.zincoffice_push($1, $2)', [key('a'), {}]);
  await db.exec(sql('office-schema.down.sql')); assert.equal(await catalog(db), before);
  assert.equal((await as('anon', null, 'select public.zincusage_push($1, $2) ok', [key('a'), { n: 1 }]))[0].ok, true);
});

const full = () => { // every free text says PRIVATE
  const s = emptyState(); s.projects.push({ id: 'p_a', name: 'ZincLog', path: 'C:\\PRIVATE\\path' }); const go = (type, a) => act(s, { type, ...a });
  const t = go('task.create', { title: 'Title one', detail: 'PRIVATE detail', project: 'p_a', assignee: 'claude', reviewer: 'codex', due: '2027-01-02' }); go('task.note', { id: t.id, text: 'PRIVATE note' }); go('task.deliverable', { id: t.id, label: 'PRIVATE', ref: 'PRIVATE' });
  go('task.submit', { id: t.id, result: 'PRIVATE result', evidence: 'PRIVATE evidence' }); go('task.review', { id: t.id, by: 'codex', verdict: 'pass', notes: 'PRIVATE review' }); go('task.accept', { id: t.id, confirm: true, note: 'PRIVATE accept' });
  const b = go('task.create', { title: 'Title two', assignee: 'claude', dependsOn: [t.id] }); go('task.handoff', { id: b.id, to: 'codex', note: 'PRIVATE handoff' }); go('task.block', { id: b.id, reason: 'PRIVATE reason' }); const c = go('task.create', { title: 'Gone' }); go('task.cancel', { id: c.id, reason: 'PRIVATE' });
  const r = go('task.create', { title: 'Running', assignee: 'claude' }); go('run.start', { id: r.id, run: { id: 'run_PRIVATE', by: 'claude', kind: 'work', mode: 'edit' } });
  const m = go('meeting.propose', { title: 'Plan', agenda: 'PRIVATE agenda', attendees: ['luo', 'nova'] }); go('meeting.decide', { id: m.id, status: 'held', outcome: 'PRIVATE outcome' }); return s;
};
test('the snapshot holds titles, states and dates, and no other words', () => {
  const p = snapshot(full()), t = p.tasks.find((x) => x.title === 'Title one'); assert.doesNotMatch(JSON.stringify(p), /PRIVATE/);
  assert.deepEqual(p.tasks.map((x) => x.title).sort(), ['Running', 'Title one', 'Title two']); assert.deepEqual([t.status, t.review.verdict, t.result.how, t.reviewed], ['accepted', 'pass', 'manual', true]); assert.equal(p.tasks.find((x) => x.title === 'Title two').blocked, true); assert.equal(p.tasks.find((x) => x.title === 'Running').run.by, 'claude');
  assert.equal(snapshot(full(), new Date(Date.now() + 30 * 60000)).tasks.find((x) => x.title === 'Running').run, null); // longer than a run may take
  // A field added to the records later must not travel by itself.
  assert.deepEqual(Object.keys(t).sort(), ['acceptedAt', 'assignee', 'blocked', 'createdAt', 'dependsOn', 'due', 'highRisk', 'id', 'priority', 'project', 'result', 'review', 'reviewed', 'reviewer', 'round', 'run', 'start', 'startedAt', 'status', 'title', 'updatedAt']); assert.deepEqual(Object.keys(p.projects[0]), ['id', 'name']);
});
test('a very long history: open tasks stay, the oldest accepted ones are left out and counted', () => {
  const s = emptyState(); for (let i = 0; i < 500; i++) { const t = act(s, { type: 'task.create', title: `${'长'.repeat(190)}${i}`, assignee: 'luo' }); if (i < 450) { act(s, { type: 'task.submit', id: t.id, result: 'r', evidence: 'e' }); act(s, { type: 'task.accept', id: t.id, confirm: true, withoutReview: true }, new Date(1.7e12 + i * 1000).toISOString()); } }
  const p = snapshot(s), acc = p.tasks.filter((t) => t.status === 'accepted'); assert.equal(p.tasks.filter((t) => t.status === 'todo').length, 50); assert.equal(acc.length + p.older, 450); assert.ok(acc.length > 20 && acc[0].title.endsWith('449')); assert.ok(Buffer.byteLength(JSON.stringify(p)) <= 150000);
});

test('sending: only when switched on and set up, on change or every 5 minutes, and off removes the copy', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zinc-sync-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configFile = path.join(dir, 'c.json'), keyFile = path.join(dir, 'k.json'), sent = []; let answer = 'stored', now = 1.8e12, looks = 0, open = []; const look = async () => { looks++; return { at: now, ok: true, sessions: open }; };
  const send = async (url, o) => { sent.push(JSON.parse(o.body)); if (answer instanceof Error) throw answer; return { ok: answer !== 500, status: answer, json: async () => answer }; }, go = (ms) => { now += ms; return pushOffice({ dir, configFile, keyFile, send, now, look }); }, st = () => status({ dir, configFile, keyFile });
  const store = openStore({ dir }), files = JSON.stringify(store.get()); fs.writeFileSync(keyFile, JSON.stringify({ key: key('a'), ok: 1 })); fs.writeFileSync(configFile, JSON.stringify({ url: 'http://x', anonKey: 'k' }));
  await go(0); setSync(true, dir); await go(1e6); assert.equal(sent.length, 0); assert.equal(st().available, false); // no "office": true
  fs.writeFileSync(configFile, JSON.stringify({ url: 'http://x', anonKey: 'k', office: true }));
  await go(1e6); assert.equal(sent.length, 1); assert.equal(st().ok, now); await go(70000); assert.equal(sent.length, 1); store.act({ type: 'task.create', title: 'new' }); await go(1000); assert.equal(sent.length, 2); assert.equal(sent[1].p_payload.tasks[0].title, 'new'); store.act({ type: 'task.create', title: 'newer' }); await go(5000); assert.equal(sent.length, 2); await go(300000); assert.equal(sent.length, 3); await go(300000); assert.equal(sent.length, 4);
  { // sessions: looked at once a minute at most; a new state is sent, a new time alone is not
    await go(400000); const n = sent.length, l = looks; await go(10000); await go(10000); assert.equal(looks, l); open = [{ agent: 'codex', state: 'active', cwd: 'C:\\hidden\\place', last: now, why: 'why' }]; await go(70000); assert.equal(sent.length, n + 1);
    assert.deepEqual(sent.at(-1).p_payload.sessions.list, [{ agent: 'codex', state: 'active', project: 'Another folder', last: new Date(open[0].last).toISOString() }]); assert.doesNotMatch(fs.readFileSync(path.join(dir, 'sync.json'), 'utf8') + JSON.stringify(sent), /hidden/); open = [{ ...open[0], last: now }]; await go(70000); assert.equal(sent.length, n + 1); await go(300000);
  }
  answer = new Error('offline'); await go(300000); assert.equal(st().error, 'offline'); assert.equal(st().ok, now - 300000); answer = 'unknown'; await go(70000); assert.match(st().error, /not connected/); answer = 500; await go(300000); assert.equal(st().error, 'HTTP 500'); answer = 'stored'; await go(300000); assert.equal(st().error, null);
  setSync(false, dir); answer = new Error('offline'); await go(1); assert.equal(st().clearing, true); answer = 'cleared'; await go(70000); assert.equal(sent.at(-1).p_payload, null); assert.deepEqual([st().on, st().clearing, st().ok], [false, false, null]); const n = sent.length; await go(1e6); assert.equal(sent.length, n);
  setSync(true, dir); fs.writeFileSync(path.join(dir, 'office.json'), '{broken'); await go(1e6); assert.equal(sent.length, n); assert.match(st().error, /could not be read/); assert.ok(files);
});

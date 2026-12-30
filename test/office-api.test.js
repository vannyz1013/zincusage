// Zinc Office over HTTP: only its own page gets in, and the usage dashboard beside it is as strict as before.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createOffice } = require('../office/api');
const { fakes } = require('./office-fake');

const asOf = Date.now() / 1000;
const usage = async () => ({ claude: { fiveHour: { pct: 40, resetsAt: asOf + 3600 }, weekly: null, plan: 'max', asOf }, codex: null, gemini: null, guard: {}, tokens: { claude: { total: 12 } } });

test('the office over HTTP', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zinc-api-')), office = createOffice({ usage, dir, agents: fakes, runner: { freeMb: () => 8000 }, sessions: async () => ({ at: Date.now(), ok: true, sessions: [{ agent: 'claude', state: 'waiting', cwd: 'C:\\Somewhere\\thesis', last: Date.now(), why: null }] }), syncFiles: { configFile: path.join(dir, 'c.json'), keyFile: path.join(dir, 'k.json') } });
  const server = http.createServer((q, s) => office.handle(q, s, new URL(q.url, 'http://127.0.0.1'))); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.close(); server.closeAllConnections(); office.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const html = await fetch(`${base}/office/`), page = await html.text(), key = /name="office-key" content="([0-9a-f]{64})"/.exec(page)[1], H = { 'X-Office-Key': key, 'Content-Type': 'application/json' };
  const post = async (call, body, headers = H) => { const r = await fetch(`${base}/office/api/${call}`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }); return [r.status, await r.json()]; };

  await t.test('no key, a wrong key, another site or a plain form gets nothing', async () => {
    const a = { type: 'task.create', title: 'x' };
    assert.equal((await post('action', a, { 'Content-Type': 'application/json' }))[0], 403); assert.equal((await post('action', a, { ...H, 'X-Office-Key': 'f'.repeat(64) }))[0], 403); assert.equal((await post('action', a, { ...H, Origin: 'https://evil.example' }))[0], 403); assert.equal((await post('action', a, { ...H, Origin: 'null' }))[0], 403);
    assert.equal((await post('action', 'type=task.create', { ...H, 'Content-Type': 'text/plain' }))[0], 415); for (const c of ['state', 'export', 'usage']) assert.equal((await fetch(`${base}/office/api/${c}`)).status, 403);
    assert.equal(office.store.get().tasks.length, 0); assert.match(html.headers.get('content-security-policy'), /default-src 'none'; script-src 'self';.*frame-ancestors 'none'/); assert.equal(html.headers.get('access-control-allow-origin'), null);
  });
  await t.test('only listed files are served, and the page can not send what only the runner may', async () => {
    for (const p of ['../api.js', '%2e%2e/api.js', 'store.js', 'vendor/../../api.js', 'api/__proto__', 'constructor']) assert.equal((await fetch(`${base}/office/${p}`, { headers: H })).status, 404, p);
    assert.equal((await fetch(`${base}/office/app.js`)).status, 200); const [, { id }] = await post('action', { type: 'task.create', title: 'x', assignee: 'claude' });
    for (const type of ['run.start', 'run.end', '__proto__', 'toString']) assert.equal((await post('action', { type, id, run: {} }))[0], 409);
    assert.equal((await post('action', { type: 'project.add', name: 'W', path: 'C:\\Windows', checkedPath: 'C:\\Windows' }))[0], 409); assert.equal((await post('action', '{bad'))[0], 409); assert.equal((await post('action', { type: 'task.note', id, text: 'y'.repeat(1100000) }))[0], 409);
  });
  await t.test('usage says where it came from and when; missing readings stay missing', async () => {
    const u = await (await fetch(`${base}/office/api/usage`, { headers: H })).json(); assert.equal(u.claude.usage.asOf, asOf); assert.ok(u.claude.usage.source); assert.equal(u.codex.usage, null); assert.equal(u.gemini.usage, null); assert.equal(u.claude.cli.signedIn, true); assert.equal(u.codex.tokensToday, null);
  });
  await t.test('the phone page: off at first, needs a connected PC and a yes, and shows what would go', async () => {
    const get = async (c) => (await fetch(`${base}/office/api/${c}`, { headers: H })).json(), files = (c, k) => { fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify(c)); fs.writeFileSync(path.join(dir, 'k.json'), JSON.stringify(k)); };
    assert.equal((await post('sync', { on: true, confirm: true }, { 'Content-Type': 'application/json' }))[0], 403); assert.equal((await fetch(`${base}/office/api/snapshot`)).status, 403);
    files({}, { key: 'k', ok: 1 }); assert.equal((await post('sync', { on: true, confirm: true }))[0], 409); files({ office: true }, {}); assert.equal((await post('sync', { on: true, confirm: true }))[0], 409);
    files({ office: true }, { key: 'k', ok: 1 }); assert.equal((await post('sync', { on: true }))[0], 409); assert.equal((await get('state')).sync.on, false); assert.equal((await post('sync', { on: true, confirm: true }))[0], 200); const s = await get('state'); assert.equal(s.sync.on, true); assert.doesNotMatch(JSON.stringify(s.sync), /"k"/);
    assert.equal((await post('sync', { on: false }))[0], 200); assert.deepEqual([(await get('state')).sync.on, (await get('state')).sync.clearing], [false, true]); assert.equal((await get('snapshot')).tasks[0].title, 'x');
  });
  await t.test('open sessions: the folder\'s name here, not even that on the phone', async () => {
    const get = async (c) => (await fetch(`${base}/office/api/${c}`, { headers: H })).json(), a = (await get('state')).sessions, b = (await get('snapshot')).sessions; assert.deepEqual([a.list[0].state, a.list[0].project], ['waiting', 'thesis']); assert.deepEqual([b.list[0].state, b.list[0].project], ['waiting', 'Another folder']); assert.doesNotMatch(JSON.stringify([a, b]), /Somewhere/);
  });
  await t.test('dispatch, export and restore work', async () => {
    const id = office.store.get().tasks[0].id; const [pc, pre] = await post('preflight', { taskId: id, extra: '改'.repeat(9000) }); assert.equal(pc, 200); assert.match(pre.prompt, /改{9000}/); assert.equal(office.store.get().tasks[0].runs.length, 0);
    assert.equal((await post('dispatch', { taskId: id }))[0], 409); assert.equal((await post('dispatch', { taskId: id, confirm: true }))[0], 200); for (let i = 0; i < 200 && office.busy(); i++) await new Promise((r) => setTimeout(r, 50));
    const out = await (await fetch(`${base}/office/api/export`, { headers: H })).json(); assert.equal(out.tasks[0].status, 'review'); assert.equal((await post('restore', { backup: out }))[0], 409); assert.equal((await post('restore', { backup: { v: 9 }, confirm: true }))[0], 409); assert.equal((await post('restore', { backup: out, confirm: true }))[0], 200); assert.deepEqual(office.store.get().tasks, out.tasks);
    const s = await (await fetch(`${base}/office/api/state?rev=${office.store.get().rev}`, { headers: H })).json(); assert.equal(s.state, undefined); assert.equal(s.briefing.decide.length, 1);
  });
});

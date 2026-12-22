// node --test test/cloud.test.js   The real cloud/schema.sql on an in-memory Postgres (PGlite, borrowed from
// ..\ZincLog\node_modules; skipped if that isn't there), and what the PC sends. No network, no real account.
const { test, before } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { payload } = require('../cloud/push');

const LITE = path.join(__dirname, '..', '..', 'ZincLog', 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js');
const skip = fs.existsSync(LITE) ? false : 'PGlite not found';
const sql = (f) => fs.readFileSync(path.join(__dirname, '..', 'cloud', f), 'utf8');
const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b';
const key = (c) => c.repeat(64), hash = (k) => crypto.createHash('sha256').update(k).digest('hex');
let db;
const as = async (role, uid, q, params) => {
  await db.query("select set_config('test.uid', $1, false)", [uid || '']);
  await db.exec(`set role ${role}`);
  try { return (await db.query(q, params)).rows; } finally { await db.exec('reset role'); }
};
const connect = (uid, k) => as('authenticated', uid, 'select public.zincusage_connect($1)', [hash(k)]);
const push = async (k, p) => (await as('anon', null, 'select public.zincusage_push($1, $2) as ok', [k, p]))[0].ok;
const read = (uid) => as('authenticated', uid, 'select payload from public.zincusage_state');
const denied = (p) => assert.rejects(p, /permission denied|not signed in/);

before(async () => {
  if (skip) return;
  const { PGlite } = await import(pathToFileURL(LITE));
  db = new PGlite();
  // As on Supabase: anon and authenticated get everything in public by default, so the script must take it away.
  await db.exec(`create role anon; create role authenticated; create schema auth; grant usage on schema auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create table auth.users (id uuid primary key); insert into auth.users values ('${A}'), ('${B}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;`);
  await db.exec(sql('schema.sql'));
});

test('each person sees only their own numbers', { skip }, async () => {
  await connect(A, key('a')); await connect(B, key('b'));
  assert.equal(await push(key('a'), { n: 1 }), true);
  assert.deepEqual((await read(A)).map((r) => r.payload), [{ n: 1 }]);
  assert.deepEqual((await read(B)).map((r) => r.payload), [null]);
  await denied(as('anon', null, 'select * from public.zincusage_state'));
});

test('a wrong key does nothing, and a second push within a minute is not stored', { skip }, async () => {
  assert.equal(await push(key('c'), { n: 9 }), false);
  assert.equal(await push(hash(key('a')), { n: 9 }), false); // the hash is not the key
  assert.equal(await push(null, { n: 9 }), false);
  assert.equal(await push(key('a'), { n: 2 }), true);
  assert.deepEqual((await read(A))[0].payload, { n: 1 });
  await db.exec("update public.zincusage_state set updated_at = now() - interval '2 minutes'");
  await push(key('a'), { n: 3 });
  assert.deepEqual((await read(A))[0].payload, { n: 3 });
});

test('a full week from all three AIs fits with room to spare', { skip }, async () => {
  const now = Math.floor(Date.now() / 1000), w = [50, now], win = { pct: 50, resetsAt: now, startedAt: now, pace: { fullAt: now } };
  const rows = Array.from({ length: 2017 }, (_, i) => ({ t: now - (2016 - i) * 300, claude: { fiveHour: w, weekly: w }, codex: { fiveHour: w, weekly: w }, gemini: { fiveHour: w, weekly: w } }));
  const ai = { asOf: now, fiveHour: win, weekly: win };
  const p = payload({ claude: ai, codex: ai, gemini: ai }, rows, now);
  await db.exec('update public.zincusage_state set updated_at = null');
  assert.equal(await push(key('a'), p), true);
  const size = (await db.query('select pg_column_size($1::jsonb) as n', [JSON.stringify(p)])).rows[0].n;
  assert.ok(size < 120000, `${size} bytes`);
  console.log(`full week: ${size} bytes stored, ${JSON.stringify(p).length} sent, limit 196608`);
});

test('no way around the functions', { skip }, async () => {
  await denied(as('authenticated', A, 'select key_hash from public.zincusage_state'));
  await denied(as('authenticated', A, "update public.zincusage_state set payload = '{}'"));
  await denied(as('authenticated', A, 'delete from public.zincusage_state'));
  await denied(as('anon', null, 'select public.zincusage_connect($1)', [hash(key('d'))]));
  await denied(as('anon', null, 'select public.zincusage_disconnect()'));
  await denied(connect(null, key('d')));
  await assert.rejects(connect(B, key('a')), /unique/); // someone else's PC
  await db.exec('update public.zincusage_state set updated_at = null');
  await assert.rejects(push(key('a'), { big: crypto.randomBytes(200000).toString('hex') }), /check constraint/);
});

test('connecting another PC cuts off the old one; disconnect and the undo script remove everything', { skip }, async () => {
  await connect(A, key('e'));
  assert.equal(await push(key('a'), { n: 4 }), false);
  await as('authenticated', A, 'select public.zincusage_disconnect()');
  assert.deepEqual([(await read(A)).length, (await read(B)).length], [0, 1]);
  await db.exec(sql('schema.down.sql'));
  assert.equal((await db.query("select count(*)::int n from pg_class where relname like 'zincusage%'")).rows[0].n, 0);
  assert.equal((await db.query("select count(*)::int n from pg_proc where proname like 'zincusage%'")).rows[0].n, 0);
});

test('the PC sends only what it says it sends', () => {
  const now = 1.8e9, win = { pct: 5, resetsAt: now + 9, pace: { atReset: 7, SECRET: 1 }, SECRET: 1 };
  const rows = Array.from({ length: 3000 }, (_, i) => ({ t: now - i * 300, claude: { since: 123, weekly: [5, now] } })).reverse();
  const p = payload({ claude: { asOf: now, plan: 'SECRET', weekly: win, SECRET: 1 }, guard: { SECRET: 1 }, tokens: { SECRET: 1 }, accounts: { SECRET: 1 },
    month: { claude: { planDate: '2027-01-22', cancels: true, total: 'SECRET' } }, geminiPlan: { planDate: '2027-09-02', cancels: true, SECRET: 1 }, spotify: { name: 'Spotify', next: '2027-01-17', cancels: false, price: 'SECRET' } }, rows, now);
  const text = JSON.stringify(p);
  assert.deepEqual(p.geminiPlan, { planDate: '2027-09-02', cancels: true });
  assert.ok(!text.includes('SECRET') && !text.includes('since'));
  assert.ok(p.rows.length <= 230 && p.rows.at(-1).t === now && text.length < 65536);
});

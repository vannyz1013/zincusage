// The PROPOSED cloud/office-schema.sql on an in-memory Postgres beside the live schema.sql (PGlite, borrowed from
// ..\ZincLog\node_modules; skipped if that isn't there). No network. Nothing has been applied to a real project.
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const LITE = path.join(__dirname, '..', '..', 'ZincLog', 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js');
const sql = (f) => fs.readFileSync(path.join(__dirname, '..', 'cloud', f), 'utf8');
const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b';
const key = (c) => c.repeat(64), hash = (k) => crypto.createHash('sha256').update(k).digest('hex');

test('office rows: own table, own key, owner only, and removable without touching usage', { skip: fs.existsSync(LITE) ? false : 'PGlite not found' }, async () => {
  const { PGlite } = await import(pathToFileURL(LITE)), db = new PGlite();
  const as = async (role, uid, q, p) => { await db.query("select set_config('test.uid', $1, false)", [uid || '']); await db.exec(`set role ${role}`); try { return (await db.query(q, p)).rows; } finally { await db.exec('reset role'); } };
  const denied = (p) => assert.rejects(p, /permission denied|not signed in/);
  await db.exec(`create role anon; create role authenticated; create schema auth; grant usage on schema auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;
    create table auth.users (id uuid primary key); insert into auth.users values ('${A}'), ('${B}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;`);
  await db.exec(sql('schema.sql')); await db.exec(sql('office-schema.sql'));
  await as('authenticated', A, 'select public.zincusage_connect($1)', [hash(key('a'))]);
  await as('authenticated', A, 'select public.zincoffice_connect($1)', [hash(key('b'))]); await as('authenticated', B, 'select public.zincoffice_connect($1)', [hash(key('c'))]);
  const push = async (k) => (await as('anon', null, 'select public.zincoffice_push($1, $2) as ok', [k, { n: 1 }]))[0].ok;
  assert.equal(await push(key('a')), false); // the usage key opens nothing here
  assert.equal(await push(key('b')), true);
  assert.deepEqual((await as('authenticated', A, 'select payload from public.zincoffice_state')).map((r) => r.payload), [{ n: 1 }]); assert.deepEqual((await as('authenticated', B, 'select payload from public.zincoffice_state')).map((r) => r.payload), [null]);
  await denied(as('anon', null, 'select payload from public.zincoffice_state')); await denied(as('authenticated', A, 'select key_hash from public.zincoffice_state')); await denied(as('authenticated', A, "update public.zincoffice_state set payload = '{}'")); await denied(as('anon', null, 'select public.zincoffice_connect($1)', [hash(key('d'))]));
  await db.exec(sql('office-schema.down.sql'));
  assert.equal((await db.query("select count(*)::int n from pg_class where relname like 'zincoffice%'")).rows[0].n, 0); assert.equal((await db.query("select count(*)::int n from pg_proc where proname like 'zincoffice%'")).rows[0].n, 0); assert.equal((await db.query('select count(*)::int n from public.zincusage_state')).rows[0].n, 1);
});

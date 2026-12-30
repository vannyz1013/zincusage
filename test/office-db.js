// An in-memory Postgres set up like Supabase (PGlite, borrowed from ..\ZincLog\node_modules), for the office tests.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const LITE = path.join(__dirname, '..', '..', 'ZincLog', 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js');
const sql = (f) => fs.readFileSync(path.join(__dirname, '..', 'cloud', f), 'utf8');
const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b';
async function open() {
  const { PGlite } = await import(pathToFileURL(LITE)), db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; grant usage on schema auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;
    create table auth.users (id uuid primary key); insert into auth.users values ('${A}'), ('${B}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;`);
  // One at a time, as in one connection: the role must be reset before the next caller.
  let turn = Promise.resolve();
  const as = (role, uid, q, p) => { const run = turn.then(async () => { await db.query("select set_config('test.uid', $1, false)", [uid || '']); await db.exec(`set role ${role}`); try { return (await db.query(q, p)).rows; } finally { await db.exec('reset role'); } }); turn = run.catch(() => {}); return run; };
  return { db, as };
}
module.exports = { open, sql, A, B, skip: fs.existsSync(LITE) ? false : 'PGlite not found' };

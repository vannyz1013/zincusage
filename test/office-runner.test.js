// Zinc Office's real runs, with a stand-in program (office-fake.js): what starts, what is refused, what is recorded.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { openStore } = require('../office/store');
const { createRunner, riskOf } = require('../office/runner');
const { AGENTS, cleanEnv } = require('../office/agents');
const { fakes } = require('./office-fake');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 300; i++) { if (await fn()) return; await sleep(50); } assert.fail(`never happened: ${what}`); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function setup(t, more = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zinc-run-')), repo = path.join(root, 'my repo'); fs.mkdirSync(repo);
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { encoding: 'utf8' });
  git('init', '-q'); fs.writeFileSync(path.join(repo, 'hello.txt'), 'hello\n'); fs.writeFileSync(path.join(repo, '.gitignore'), '.env\n'); git('add', '-A'); git('commit', '-qm', 'one');
  fs.writeFileSync(path.join(repo, '.env'), 'SECRET=1'); fs.writeFileSync(path.join(repo, 'hello.txt'), 'hello, not committed\n');
  const store = openStore({ dir: path.join(root, 'data'), seed: () => [{ id: 'p_repo', name: 'Repo', path: repo }] });
  const runner = createRunner({ store, agents: fakes, freeMb: () => 8000, ...more });
  t.after(async () => { runner.close(); await until(() => !runner.busy(), 'the run to end'); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const task = (a) => store.act({ type: 'task.create', title: 'Do it', assignee: 'claude', reviewer: 'codex', project: 'p_repo', ...a }).id, get = (id) => store.get().tasks.find((x) => x.id === id);
  const run = async (id, a = {}) => { const r = await runner.start({ taskId: id, confirm: true, ...a }); await until(() => !runner.busy(), 'the run to end'); return r; };
  const untouched = () => { assert.equal(fs.readFileSync(path.join(repo, 'hello.txt'), 'utf8'), 'hello, not committed\n'); assert.ok(!fs.existsSync(path.join(repo, 'new.txt'))); assert.equal(git('status', '--porcelain').trim(), 'M hello.txt'); assert.equal(git('worktree', 'list').trim().split('\n').length, 1); };
  return { root, store, runner, task, get, run, untouched };
}
const no = (p, words) => assert.rejects(p, (e) => e.constructor.name === 'Refused' && words.test(e.message));

test('Claude changes a copy, Codex reviews it, it goes back once, Luo accepts; the project is never touched', async (t) => {
  const o = setup(t), id = o.task();
  await no(o.runner.start({ taskId: id, confirm: true, mode: 'edit' }), /approval/);
  const first = await o.run(id, { mode: 'edit', approved: { edit: true } });
  let x = o.get(id); assert.equal(x.status, 'review'); assert.equal(x.results[0].how, 'cli'); assert.match(x.results[0].text, /env=\[\]/); assert.match(x.results[0].text, /files=\[\.gitignore,hello\.txt,new\.txt\]/); // no .env, no keys
  assert.deepEqual(x.runs[0].files.map((f) => `${f.what} ${f.name}`), ['M hello.txt', 'A new.txt']); assert.match(o.runner.files(first).patch, /\+line from the AI/); assert.match(x.results[0].evidence, /not applied/);
  await o.run(id, { kind: 'review' }); x = o.get(id); assert.deepEqual([x.status, x.reviews[0].verdict, x.reviews[0].by, x.reviews[0].how], ['review', 'pass', 'codex', 'cli']); assert.match(x.reviews[0].notes, /new\.txt/); // it saw the changed files
  o.store.act({ type: 'task.rework', id, notes: 'one more line' });
  const second = await o.run(id, { mode: 'edit', approved: { edit: true } }); assert.equal(o.runner.files(second).patch.match(/\+line from the AI/g).length, 2); // went on from round 1
  await o.run(id, { kind: 'review' }); o.store.act({ type: 'task.accept', id, confirm: true }); assert.equal(o.get(id).status, 'accepted'); o.untouched();
  assert.deepEqual(o.store.get().activity.filter((a) => a.type.startsWith('run.')).map((a) => a.how), Array(8).fill('cli')); await until(() => fs.readdirSync(path.join(o.root, 'data', 'work')).length === 0, 'the copies to be removed');
});

test('a run that fails, or says nothing, is never a result', async (t) => {
  const o = setup(t);
  for (const [word, why] of [['FAKE-CRASH', /code 3.*it broke/], ['FAKE-EMPTY', /without an answer/]]) { const id = o.task({ detail: word }); await o.run(id); const x = o.get(id); assert.deepEqual([x.status, x.results.length, x.runs[0].status], ['todo', 0, 'failed']); assert.match(x.runs[0].error, why); }
});

test('one at a time; stopping ends the program and everything it started', async (t) => {
  const o = setup(t), id = o.task({ detail: 'FAKE-HANG' }), other = o.task();
  const run = await o.runner.start({ taskId: id, confirm: true }); await until(() => o.runner.live() && o.runner.live().lines.length > 1, 'output'); assert.equal(o.get(id).status, 'doing');
  const kid = Number(o.runner.live().lines.at(-1).text.split(' ')[1]); assert.ok(alive(kid));
  await no(o.runner.start({ taskId: other, confirm: true }), /One at a time/); assert.throws(() => o.store.act({ type: 'task.submit', id, result: 'x', evidence: 'y' }), /working on this task/); assert.throws(() => o.runner.stop('run_other'), /not going/);
  o.runner.stop(run); await until(() => !o.runner.busy(), 'the stop'); const x = o.get(id); assert.deepEqual([x.status, x.runs[0].status, x.results.length], ['todo', 'cancelled', 0]); await until(() => !alive(kid), 'the child to end');
});

test('time limit and usage guard stop a run, and say so', async (t) => {
  const a = setup(t, { timeLimit: 700 }), i = a.task({ detail: 'FAKE-HANG' }); await a.run(i); assert.match(a.get(i).runs[0].error, /time limit/);
  let g = { state: 'ok' }; const b = setup(t, { guard: async () => g, guardEvery: 100 }), j = b.task({ detail: 'FAKE-HANG' }), going = b.run(j); await until(() => b.runner.live() && b.runner.live().lines.length, 'output'); g = { state: 'blocking', pct: 91 }; await going; assert.match(b.get(j).runs[0].error, /usage guard stopped it at 91%/); await no(b.runner.start({ taskId: j, confirm: true }), /usage guard has stopped/);
});

test('refused before anything starts', async (t) => {
  const o = setup(t, { freeMb: () => 900 }); await no(o.runner.start({ taskId: o.task(), confirm: true }), /900 MB of memory/);
  const p = setup(t), id = p.task(); await no(p.runner.start({ taskId: id }), /confirmation/); await no(p.runner.start({ taskId: p.task({ assignee: 'nova' }), confirm: true }), /no AI program/); await no(p.runner.start({ taskId: p.task({ assignee: 'gemini' }), confirm: true, mode: 'edit', approved: { edit: true } }), /only look and answer/);
  await no(p.runner.start({ taskId: id, confirm: true, kind: 'review' }), /in review/); await no(p.runner.start({ taskId: id, confirm: true, mode: 'shell' }), /Unknown kind/);
  for (const more of [{ title: 'Deploy to production' }, { highRisk: true }, { detail: '删除旧文件' }]) { const r = p.task(more); await no(p.runner.start({ taskId: r, confirm: true }), /needs your approval/); await no(p.runner.start({ taskId: r, confirm: true, approved: { risk: true } }), /needs your approval/); assert.equal(p.get(r).runs.length, 0); }
  await no(p.runner.start({ taskId: id, confirm: true, extra: 'then push it' }), /mentions: push/);
  const risky = p.task({ highRisk: true }); await p.run(risky, { approved: { risk: 'APPROVE' } }); assert.equal(p.get(risky).runs[0].approval, 'risk'); assert.deepEqual(riskOf({ title: 'Pushing the token', detail: '' }), ['pushing', 'token']); assert.deepEqual(riskOf({ title: 'Add a chart', detail: 'with colours' }), []);
});

test('a run cut off by a restart is recorded as cut off, not as working', (t) => {
  const o = setup(t), id = o.task(); o.store.act({ type: 'run.start', id, run: { id: 'run_x', by: 'claude', kind: 'work', mode: 'read' } }); createRunner({ store: o.store, agents: fakes }); const x = o.get(id); assert.deepEqual([x.status, x.runs[0].status], ['todo', 'interrupted']);
});

test('the real programs are started without keys and without any "skip permissions" option', () => {
  assert.deepEqual(Object.keys(cleanEnv({ Path: 'x', ANTHROPIC_API_KEY: '1', OPENAI_API_KEY: '1', GEMINI_API_KEY: '1', GOOGLE_API_KEY: '1', CLAUDE_CODE_OAUTH_TOKEN: '1', UserProfile: 'u' })), ['Path', 'UserProfile']);
  for (const a of Object.values(AGENTS)) for (const mode of a.modes) assert.doesNotMatch(a.args(mode, 'DIR', 'PROMPT').join(' '), /dangerous|bypass|skip-perm|full-access|--trust|approve-for-me/);
  const c = AGENTS.claude.args('edit').join(' '); assert.match(c, /--restricted/); assert.doesNotMatch(c, /Bash|WebFetch/); assert.match(AGENTS.codex.args('read', 'D').join(' '), /--sandbox read-only/); assert.match(AGENTS.gemini.args('read', 'D', 'P').join(' '), /--mode plan --sandbox/);
});

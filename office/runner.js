// Real runs: starts one AI, for one task, only after Luo pressed the button, and records what truly happened.
//   - One at a time, and not when the PC is short of memory.
//   - Never in the real project: the AI gets a fresh copy of the last commit (so also no ignored files such as
//     .env), and what it changed comes back as a patch that Luo applies himself.
//   - Started directly, never through a shell; the prompt is data, not part of a command.
//   - Changing files, or a task that sounds risky, needs its own approval, which goes on record.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFile } = require('child_process');
const { AGENTS, cleanEnv } = require('./agents');
const { workPrompt, reviewPrompt, verdictOf } = require('./prompts');
const { memberOf } = require('./members');
const { refuse, text, newId, waitingFor, lastResult } = require('./rules');
const { isRepo } = require('./projects');

const MIN_FREE_MB = 2048;
const TIME_LIMIT_MS = 20 * 60000;
const GUARD_EVERY_MS = 60000;
const LOG_MAX = 20 * 1024 * 1024;
const PATCH_MAX = 2 * 1024 * 1024;
const TEXT_MAX = 200000;
const RISK = /\b(deploy\w*|publish\w*|push(es|ed|ing)?|production|prod|migrat\w+|supabase|rls|secrets?|credentials?|passwords?|api[ -]?keys?|tokens?|delet\w+|drop|wipe|purge|force|rewrite history|payments?|billing|invoice)\b|上线|部署|发布|删除|密码|密钥|付款/i;

const git = (dir, args, max = 64 * 1024 * 1024) => new Promise((done, fail) => {
  execFile('git', ['-C', dir, '-c', 'core.hooksPath=', '-c', 'core.fsmonitor=false', ...args], { env: { ...cleanEnv(), GIT_TERMINAL_PROMPT: '0' }, maxBuffer: max, timeout: 120000, windowsHide: true },
    (e, out, err) => (e ? fail(new Error(`git ${args[0]}: ${String(err || e.message).trim().slice(0, 300)}`)) : done(out)));
});
// taskkill takes the tool's own children along; killing only the parent would leave them working unseen.
function killTree(pid) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else { try { process.kill(pid, 'SIGKILL'); } catch {} }
}
const riskOf = (t, extra = '') => [...new Set(`${t.title}\n${t.detail}\n${extra}`.match(new RegExp(RISK, 'gi')) || [])].map((w) => w.toLowerCase());

function createRunner({ store, agents = AGENTS, guard = async (_agent) => null, freeMb = () => os.freemem() / 1048576, timeLimit = TIME_LIMIT_MS, guardEvery = GUARD_EVERY_MS }) {
  const WORK = path.join(store.dir, 'work');
  let live = null; // the one run: { id, taskId, by, kind, mode, startedAt, stage, lines, child, stop }
  let reserved = false; // between "yes" and the program starting

  const task = (id) => store.get().tasks.find((t) => t.id === id) || refuse('That task does not exist.');
  const runDir = (id) => path.join(store.RUNS, id);
  const patchOf = (t) => { const r = t.results.at(-1); try { return r && r.runId ? fs.readFileSync(path.join(runDir(r.runId), 'changes.patch'), 'utf8') : ''; } catch { return ''; } };

  // Nothing survives a restart of ZincUsage, so a run still marked as running was cut off.
  for (const t of store.get().tasks) for (const r of t.runs) if (r.status === 'running') store.act({ type: 'run.end', id: t.id, runId: r.id, status: 'interrupted', error: 'ZincUsage was closed while it ran' });
  fs.rmSync(WORK, { recursive: true, force: true, maxRetries: 3 }); // only this runner's own throwaway copies

  // Everything Luo should see before saying yes. `problems` stop the run; `approvals` need a tick or a typed word.
  async function preflight({ taskId, kind = 'work', mode = 'read', extra = '' }) {
    const state = store.get(), t = task(taskId);
    if (!['work', 'review'].includes(kind) || !['read', 'edit'].includes(mode)) refuse('Unknown kind of run.');
    extra = text(extra, 'The extra instructions', 10000);
    const problems = [], approvals = [], who = memberOf(kind === 'review' ? t.reviewer : t.assignee), agent = who && who.agent && agents[who.agent];
    if (!who) problems.push(kind === 'review' ? 'Choose a reviewer first.' : 'Assign the task to someone first.');
    else if (!agent) problems.push(`${who.name} has no AI program connected. Copy the prompt and bring the result back by hand.`);
    if (['accepted', 'cancelled'].includes(t.status)) problems.push(`This task is ${t.status}.`);
    if (kind === 'review') {
      if (t.status !== 'review') problems.push('Only a task in review can be reviewed.');
      if (mode === 'edit') problems.push('A review never changes files.');
      if (who && lastResult(t) && lastResult(t).by === who.id) problems.push(`${who.name} did this work, so someone else has to review it.`);
    } else {
      if (t.status === 'review') problems.push('This task is already in review.');
      if (t.blocker) problems.push(`Blocked: ${t.blocker.reason}`);
      const w = waitingFor(state, t); if (w.length) problems.push(`Waits for: ${w.map((x) => x.title).join(', ')}`);
    }
    const project = state.projects.find((p) => p.id === t.project), repo = project && project.path;
    if (repo && !isRepo(repo)) problems.push(`${project.name} is not a Git repository, so there is no safe way to copy it. Use a prompt by hand.`);
    if (mode === 'edit' && !repo) problems.push('Changing files needs a project with a folder.');
    if (agent && !agent.modes.includes(mode)) problems.push(`${who.name} can only look and answer here.`);
    const cmd = agent && agent.find();
    if (agent && !cmd) problems.push(`${agent.label} was not found on this PC.`);
    if (live || reserved) problems.push('Another run is going. One at a time, to spare this PC\'s memory.');
    const free = Math.round(freeMb());
    if (free < MIN_FREE_MB) problems.push(`Only ${free} MB of memory is free. A run needs ${MIN_FREE_MB} MB, so close something first.`);
    const g = agent && await guard(who.agent);
    if (g && g.state === 'blocking') problems.push(`The usage guard has stopped ${who.name} at ${g.pct}%.`);
    if (mode === 'edit') approvals.push({ id: 'edit', text: 'Let it change files in a throwaway copy. The real project stays as it is.' });
    const risk = riskOf(t, extra);
    if (t.highRisk || risk.length) approvals.push({ id: 'risk', text: t.highRisk ? 'You marked this task as high risk.' : `This task mentions: ${risk.slice(0, 6).join(', ')}.`, word: 'APPROVE' });
    const before = kind === 'review' || t.round > 1 ? patchOf(t) : '';
    let prompt = '';
    if (who && (kind === 'work' || lastResult(t))) {
      const max = (agent && agent.promptMax) || 60000, opt = { mode, patch: before, patched: Boolean(before && repo), max };
      prompt = kind === 'review' ? reviewPrompt(state, t, opt) : workPrompt(state, t, opt);
      if (agent && agent.note) prompt += `\n\n## Tools\n${agent.note}`;
      if (extra) prompt += `\n\n## Also\n${extra}`;
      if (agent && agent.promptMax && prompt.length > agent.promptMax) problems.push(`The prompt is too long for ${agent.label}. Shorten the details.`);
    }
    return { problems, approvals, prompt, free, before, repo, project: project ? project.name : null, agent: agent ? agent.label : null, by: who ? who.id : null, limits: agent ? agent.limits[mode] : null, minutes: Math.round(timeLimit / 60000), cmd,
      command: cmd ? [...cmd.map((c) => path.basename(c)), ...agent.args(mode, '<copy>', '<prompt>')].join(' ') : null };
  }

  // A copy of the last commit, made by cloning, so the real repository is only read.
  async function makeCopy(dir, repo, patch) {
    fs.mkdirSync(WORK, { recursive: true });
    if (!repo) { fs.mkdirSync(dir); return { base: null }; }
    await git(WORK, ['clone', '--quiet', '--no-local', '--depth', '1', '--no-tags', repo, dir]);
    await git(dir, ['remote', 'remove', 'origin']);
    if (patch) { const f = `${dir}.patch`; fs.writeFileSync(f, patch); try { await git(dir, ['apply', '--whitespace=nowarn', f]); } finally { fs.rmSync(f, { force: true }); } }
    return { base: (await git(dir, ['rev-parse', 'HEAD'])).trim() };
  }
  async function changes(dir, base) {
    await git(dir, ['add', '-A']);
    const files = (await git(dir, ['diff', '--cached', '--name-status', '--no-renames', base])).split(/\r?\n/).filter(Boolean).map((l) => l.split('\t')).map(([what, name]) => ({ what, name }));
    return { files, patch: files.length ? await git(dir, ['diff', '--cached', '--binary', '--no-ext-diff', '--no-textconv', '--no-renames', base]) : '' };
  }

  async function start(req) {
    if (req.confirm !== true) refuse('A run needs your confirmation.');
    const p = await preflight(req);
    if (p.problems.length) refuse(p.problems.join(' '));
    for (const a of p.approvals) if ((req.approved || {})[a.id] !== (a.word || true)) refuse(`This run needs your approval: ${a.text}`);
    if (live || reserved) refuse('Another run is going.'); // someone was faster while we were looking
    reserved = true;
    const id = newId('run'), { kind = 'work', mode = 'read', taskId } = req, dir = path.join(WORK, id);
    try {
      fs.mkdirSync(runDir(id), { recursive: true });
      fs.writeFileSync(path.join(runDir(id), 'prompt.txt'), p.prompt);
      store.act({ type: 'run.start', id: taskId, run: { id, by: p.by, kind, mode, approval: p.approvals.map((a) => a.id).join('+') || null } });
      live = { id, taskId, by: p.by, kind, mode, startedAt: Date.now(), stage: 'Copying the project', lines: [], child: null, stop: null };
    } finally { reserved = false; }
    // Goes on by itself; whatever happens, finish() writes it down.
    go(p, dir).then((end) => finish(end), (e) => finish({ status: 'failed', error: e.message })).finally(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }, () => {}));
    return id;
  }

  async function go(p, dir) {
    const run = live, agent = agents[memberOf(p.by).agent], seen = { text: '', tokens: null, error: null };
    const { base } = await makeCopy(dir, p.repo, p.before);
    if (run.stop) return run.stop;
    run.stage = 'Working';
    const args = agent.args(run.mode, dir, p.prompt);
    const child = spawn(p.cmd[0], [...p.cmd.slice(1), ...args], { cwd: dir, env: cleanEnv(), windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    run.child = child;
    const log = fs.createWriteStream(path.join(runDir(run.id), 'output.log'));
    let size = 0, rest = '', errors = '';
    const keep = (chunk) => { if (size < LOG_MAX) log.write(chunk); size += chunk.length; };
    const line = (l) => { if (!l.trim()) return; const said = agent.read(l, seen); if (said) { run.lines.push({ at: Date.now(), text: said }); if (run.lines.length > 60) run.lines.shift(); } };
    child.stdout.setEncoding('utf8').on('data', (d) => { keep(d); const all = (rest + d).split('\n'); rest = all.pop().slice(-4e6); all.forEach(line); });
    child.stderr.setEncoding('utf8').on('data', (d) => { keep(d); errors = (errors + d).slice(-2000); });
    child.stdin.on('error', () => {}); // it may quit before reading everything; the exit code tells
    child.stdin.end(agent.promptArg ? '' : p.prompt);
    const late = setTimeout(() => stopWith({ status: 'failed', error: `Stopped after ${Math.round(timeLimit / 60000)} minutes, the time limit` }), timeLimit);
    const watch = setInterval(async () => {
      const g = await Promise.resolve(guard(memberOf(p.by).agent)).catch(() => null);
      if (g && g.state === 'blocking' && live === run) stopWith({ status: 'failed', error: `The usage guard stopped it at ${g.pct}%` });
    }, guardEvery);
    const code = await new Promise((done, fail) => { child.on('error', fail); child.on('close', done); }).finally(() => { clearTimeout(late); clearInterval(watch); log.end(); });
    if (rest) line(rest);
    if (run.stop) return { ...run.stop, tokens: seen.tokens };
    if (code !== 0 || seen.error) return { status: 'failed', tokens: seen.tokens, error: seen.error || `It ended with code ${code}. ${errors.trim().split('\n').at(-1) || ''}`.trim() };
    // Some tools report success with nothing to show (agy does when a permission was refused).
    if (!seen.text.trim()) return { status: 'failed', tokens: seen.tokens, error: `It ended without an answer. ${errors.trim().split('\n').at(-1) || ''}`.trim() };
    run.stage = 'Collecting the changes';
    const { files, patch } = base && run.mode === 'edit' ? await changes(dir, base) : { files: [], patch: '' };
    if (run.stop) return { ...run.stop, tokens: seen.tokens };
    if (patch.length > PATCH_MAX) return { status: 'failed', tokens: seen.tokens, error: 'It changed more than 2 MB, which is too much to review' };
    fs.writeFileSync(path.join(runDir(run.id), 'answer.md'), seen.text);
    if (patch) fs.writeFileSync(path.join(runDir(run.id), 'changes.patch'), patch);
    const minutes = ((Date.now() - run.startedAt) / 60000).toFixed(1);
    return { status: 'done', text: seen.text.slice(0, TEXT_MAX), tokens: seen.tokens, files, verdict: run.kind === 'review' ? verdictOf(seen.text) : undefined,
      evidence: [`${agent.label} ended normally after ${minutes} min (exit code 0).`, base ? `Worked on a copy of commit ${base.slice(0, 10)}.` : 'Worked without project files.',
        run.mode === 'edit' ? (files.length ? `Changed ${files.length} file${files.length > 1 ? 's' : ''}; not applied to the project.` : 'Changed no files.') : null, 'Nobody has checked the answer yet.'].filter(Boolean).join(' ') };
  }

  function finish(end) {
    const run = live; live = null;
    if (!run) return;
    try { store.act({ type: 'run.end', id: run.taskId, runId: run.id, ...end }); } catch (e) { console.error('Zinc Office could not record a run:', e.message); }
  }
  function stopWith(end) { if (!live || live.stop) return; live.stop = end; live.stage = 'Stopping'; if (live.child) killTree(live.child.pid); }

  return {
    preflight, start,
    stop: (id) => { if (!live || live.id !== id) refuse('That run is not going.'); stopWith({ status: 'cancelled' }); },
    live: () => (live ? { id: live.id, taskId: live.taskId, by: live.by, kind: live.kind, mode: live.mode, startedAt: live.startedAt, stage: live.stage, lines: live.lines } : null),
    busy: () => Boolean(live || reserved),
    close: () => { if (live && live.child) killTree(live.child.pid); },
    files: (id) => { const read = (f) => { try { return fs.readFileSync(path.join(runDir(id), f), 'utf8'); } catch { return null; } }; return { prompt: read('prompt.txt'), answer: read('answer.md'), patch: read('changes.patch'), folder: runDir(id) }; },
  };
}

module.exports = { createRunner, riskOf, killTree };

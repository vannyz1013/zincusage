// Zinc Office inside the ZincUsage dashboard's server (dashboard-server.js), under /office.
// That server only listens on 127.0.0.1 and checks the Host header first. On top of that, everything here except the
// page's own files needs a key made fresh at each start. It is written into the page, which other sites can't read,
// so no other website open in the browser can look at the tasks or start a run.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { openStore } = require('./store');
const { createRunner } = require('./runner');
const { AGENTS, ask } = require('./agents');
const { MEMBERS, memberOf } = require('./members');
const { findProjects, checkPath, isRepo } = require('./projects');
const { workPrompt, reviewPrompt } = require('./prompts');
const { briefing } = require('./briefing');
const { createSessions, describe } = require('./sessions');
const sync = require('../cloud/office-push');
const { Refused, refuse, lastResult } = require('./rules');

const PAGE = path.join(__dirname, 'page');
const FILES = { 'office.css': 'text/css', 'app.js': 'text/javascript', 'dom.js': 'text/javascript', 'source.js': 'text/javascript', 'scene.js': 'text/javascript', 'people.js': 'text/javascript', 'vendor/three.js': 'text/javascript' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const BODY_MAX = 1024 * 1024;
const RESTORE_MAX = 64 * 1024 * 1024;
const CLI_AGE_MS = 5 * 60000;
const LIVE_FILE = path.join(os.homedir(), '.claude', 'usage-live.json');

function readBody(req, max) {
  return new Promise((done, fail) => {
    const parts = []; let size = 0;
    req.on('data', (d) => { size += d.length; if (size <= max) parts.push(d); });
    req.on('end', () => {
      if (size > max) return fail(new Refused('That is too much data.'));
      try { done(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { fail(new Refused('That is not valid JSON.')); }
    });
    req.on('error', fail);
  });
}

// Which reading a number came from. ZincUsage merges its sources, so compare with the last live answer it saved.
function sourceOf(agent, u) {
  if (agent === 'gemini') return 'agy usage (Antigravity CLI)';
  let at = 0;
  try { at = (JSON.parse(fs.readFileSync(LIVE_FILE, 'utf8'))[agent] || {}).at || 0; } catch {}
  if (Math.abs(at / 1000 - u.asOf) < 1) return agent === 'claude' ? 'Claude\'s usage service' : 'ChatGPT\'s usage service';
  return agent === 'claude' ? 'Claude Code\'s status line on this PC' : 'Codex\'s session files on this PC';
}

function createOffice({ usage, dir = undefined, agents = AGENTS, runner: runnerOptions = {}, syncFiles = {}, sessions = null }) {
  const store = openStore({ dir, seed: findProjects });
  const guard = async (agent) => ((await usage()).guard || {})[agent] || null;
  const runner = createRunner({ store, agents, guard, ...runnerOptions });
  // Sessions opened outside the office. Tests pass their own `sessions`, so they never look at this PC.
  const look = sessions || createSessions({ ownDir: store.dir, ownRun: runner.live });
  const key = crypto.randomBytes(32).toString('hex');
  const goodKey = (k) => typeof k === 'string' && k.length === key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(key));

  // Is each tool here and signed in? Asked at most every 5 minutes; costs no usage.
  let clis = { at: 0, promise: null };
  function tools(fresh) {
    if (!clis.promise || fresh || Date.now() - clis.at > CLI_AGE_MS) {
      clis = { at: Date.now(), promise: Promise.all(Object.entries(agents).map(async ([id, a]) => {
        const cmd = a.find();
        if (!cmd) return [id, { found: false, label: a.label }];
        const [version, signedIn] = await Promise.all([ask(cmd[0], [...cmd.slice(1), '--version']), a.signedIn(cmd)]);
        return [id, { found: true, label: a.label, version: version.error ? null : (/\d+(\.\d+)+/.exec(version.out) || [null])[0], signedIn, modes: a.modes, checkedAt: new Date().toISOString() }];
      })).then(Object.fromEntries) };
    }
    return clis.promise;
  }

  const GET = {
    state: async (q) => {
      const found = await look(), s = store.get(), run = runner.live();
      const base = { rev: s.rev, run, freeMb: Math.round(os.freemem() / 1048576), briefing: briefing(s), sync: sync.status({ dir: store.dir, ...syncFiles }), sessions: describe(found, s.projects) };
      if (q.get('rev') === String(s.rev)) return base;
      return { ...base, state: s, members: MEMBERS, repos: s.projects.filter((p) => p.path && isRepo(p.path)).map((p) => p.id), recovered: store.recovered(), dir: store.dir, demo: Boolean(process.env.ZINC_OFFICE_DIR), backups: store.backups().slice(0, 20) };
    },
    usage: async (q) => {
      const [u, t] = await Promise.all([usage(), tools(q.get('fresh') === '1')]);
      const out = {};
      for (const m of MEMBERS.filter((x) => x.agent)) {
        const a = m.agent, d = u[a];
        out[a] = { cli: t[a] || { found: false }, guard: (u.guard || {})[a] || null, tokensToday: ((u.tokens || {})[a] || {}).total ?? null,
          usage: d && d.asOf ? { fiveHour: d.fiveHour || null, weekly: d.weekly || null, plan: d.plan || null, asOf: d.asOf, source: sourceOf(a, d) } : null };
      }
      return out;
    },
    prompt: (q) => {
      const s = store.get(), t = s.tasks.find((x) => x.id === q.get('task')) || refuse('That task does not exist.');
      if (q.get('kind') === 'review') {
        if (!memberOf(t.reviewer) || !lastResult(t)) refuse('There is no result to review, or no reviewer yet.');
        const r = lastResult(t);
        return { prompt: reviewPrompt(s, t, { manual: true, patch: (r.runId && runner.files(r.runId).patch) || '' }) };
      }
      if (!memberOf(t.assignee)) refuse('Assign the task to someone first.');
      return { prompt: workPrompt(s, t, { manual: true }) };
    },
    run: (q) => { if (!store.get().tasks.some((t) => t.runs.some((r) => r.id === q.get('id')))) refuse('That run does not exist.'); return runner.files(q.get('id')); },
    export: () => store.get(),
    snapshot: async () => sync.snapshot(store.get(), new Date(), describe(await look(), store.get().projects, { only: true })), // exactly what the phone page would get
  };
  const POST = {
    action: (b) => {
      if (!/^(task|meeting|project)\./.test(String(b.type))) refuse('Unknown action.');
      const { checkedPath, ...a } = b;
      if (a.type === 'project.add') a.checkedPath = checkPath(a.path);
      const rec = store.act(a);
      return { id: rec ? rec.id : null };
    },
    // Changes nothing: it is a POST because the extra instructions can be too long for an address.
    preflight: async (b) => { const { before, cmd, repo, ...rest } = await runner.preflight({ taskId: b.taskId, kind: b.kind, mode: b.mode, extra: b.extra }); return rest; },
    dispatch: async (b) => ({ id: await runner.start({ taskId: b.taskId, kind: b.kind, mode: b.mode, extra: b.extra, confirm: b.confirm, approved: b.approved }) }),
    sync: (b) => {
      const s = sync.status({ dir: store.dir, ...syncFiles });
      if (b.on === true && !(s.available && s.connected)) refuse('Connect this PC first: tray menu, Phone page.');
      if (b.on === true && b.confirm !== true) refuse('Sending needs your confirmation.');
      sync.setSync(b.on === true, store.dir);
      return {};
    },
    stop: (b) => { runner.stop(b.id); return {}; },
    restore: (b) => {
      if (runner.busy()) refuse('An AI is working right now. Restore when it has finished.');
      if (b.confirm !== true) refuse('Restoring needs your confirmation.');
      store.restore(b.backup);
      return {};
    },
  };

  async function handle(req, res, url) {
    const send = (code, type, body) => {
      res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': CSP });
      res.end(body);
    };
    const answer = (code, body) => send(code, 'application/json', JSON.stringify(body));
    const name = url.pathname.replace(/^\/office\/?/, '');
    if (req.method === 'GET' && !name) {
      if (url.pathname !== '/office/') { res.writeHead(302, { Location: '/office/' }); return res.end(); }
      return send(200, 'text/html', fs.readFileSync(path.join(PAGE, 'index.html'), 'utf8').replace('__KEY__', key));
    }
    if (req.method === 'GET' && Object.hasOwn(FILES, name)) return send(200, FILES[name], fs.readFileSync(path.join(PAGE, name)));
    if (!name.startsWith('api/')) return send(404, 'text/plain', 'Not found');
    const origin = req.headers.origin;
    if (!goodKey(req.headers['x-office-key']) || (origin && origin !== `http://${req.headers.host}`)) return answer(403, { error: 'This page is from before ZincUsage restarted. Reload it.', reload: true });
    const table = { GET, POST }[req.method] || {}, call = name.slice(4);
    if (!Object.hasOwn(table, call)) return answer(404, { error: 'Not found' });
    try {
      if (req.method === 'GET') return answer(200, await GET[call](url.searchParams));
      if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return answer(415, { error: 'JSON only' });
      const body = await readBody(req, call === 'restore' ? RESTORE_MAX : BODY_MAX);
      if (!body || typeof body !== 'object' || Array.isArray(body)) refuse('That is not valid JSON.');
      return answer(200, await POST[call](body));
    } catch (e) {
      if (e instanceof Refused) return answer(409, { error: e.message });
      console.error(e);
      return answer(500, { error: `Something went wrong: ${e.message}` });
    }
  }
  return { handle, busy: runner.busy, close: runner.close, store, runner };
}

module.exports = { createOffice };

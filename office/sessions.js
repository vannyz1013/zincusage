// Which Claude Code, Codex and agy (Gemini) sessions are open on this PC, apart from the office's own runs.
// It only looks: no hook is installed, no setting changed, nothing written, and nothing is kept between looks but
// file positions. What is read:
//   Claude Code  ~/.claude/sessions/<pid>.json: the status the program itself writes. Its transcript only for its time.
//   Codex        ~/.codex/thread-writer-locks: which threads are open. In their log, the kind of each event.
//   agy          the kind and state of each step in its log. It doesn't say which folder it works in.
// From a log line only the start is looked at, where the kind is; what was said is never parsed, kept or passed on.
// States: active (in the middle of a turn), waiting (for you), idle (open, turn over), unknown (can't tell, and why).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const HEAD = 400; // characters of a line that are looked at
const TAIL = 256 * 1024;
const TAIL_MAX = 4 * 1024 * 1024;
const QUIET_MS = 3 * 60000; // no news this long in the middle of a turn: a long step, or a question on the screen
const PROCESS_AGE_MS = 30000; // listing the programs is the only slow part (about 0.1 s), so not at every look
const LOOK_AGE_MS = 2500;
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const list = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
// On Windows a locked file can be opened but not read. This takes no lock itself.
const locked = (f) => { let fd; try { fd = fs.openSync(f, 'r'); fs.readSync(fd, Buffer.alloc(1), 0, 1, 0); return false; } catch (e) { return ['EBUSY', 'EACCES', 'EPERM'].includes(e.code); } finally { if (fd !== undefined) fs.closeSync(fd); } };
const inside = (dir, f) => { const r = path.relative(dir, f); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const run = (cmd, args) => new Promise((done) => execFile(cmd, args, { windowsHide: true, timeout: 8000, maxBuffer: 4e6 }, (e, out) => done(e ? null : out)));

// Running programs by name: Map(pid -> 'claude'). Never their command lines, which can hold a prompt.
async function processes() {
  const out = process.platform === 'win32' ? await run('tasklist', ['/fo', 'csv', '/nh']) : await run('ps', ['-axo', 'pid=,comm=']);
  if (out === null) return null;
  const found = new Map();
  for (const line of out.split('\n')) {
    const m = process.platform === 'win32' ? /^"([^"]+)","(\d+)"/.exec(line) : /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    const [name, pid] = process.platform === 'win32' ? [m[1], m[2]] : [path.basename(m[2]), m[1]];
    found.set(Number(pid), name.toLowerCase().replace(/\.exe$/, ''));
  }
  return found;
}
// When the running agy programs were started (ms). Asked only when there is a new one.
async function startTimes(name) {
  if (process.platform !== 'win32') return new Map();
  const out = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Get-Process ${name} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.StartTime.ToFileTimeUtc())" }`]);
  return new Map((out || '').split('\n').map((l) => l.trim().split(' ')).filter((x) => x.length === 2).map(([pid, t]) => [Number(pid), fileTime(t)]));
}
const isRunning = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }; // signal 0 only asks
const fileTime = (t) => Number(BigInt(t) / 10000n) - 11644473600000; // Windows' clock (100 ns since 1601) to ms

// Follows a log by its line starts. see(line) gets the first HEAD characters, and `has` to look for one fixed mark.
function follower(see, enough) {
  const files = new Map(); // file -> { at, state }
  const lines = (text, state) => { for (const l of text.split('\n')) if (l) see(l.slice(0, HEAD), state, (mark) => l.includes(mark)); };
  const part = (fd, from, to) => { const b = Buffer.alloc(to - from); return b.toString('latin1', 0, fs.readSync(fd, b, 0, b.length, from)); };
  return (file) => {
    let fd; try { fd = fs.openSync(file, 'r'); } catch { files.delete(file); return null; }
    try {
      const size = fs.fstatSync(fd).size; let f = files.get(file);
      if (!f || size < f.at || size - f.at > TAIL_MAX) {
        f = { at: size, state: {} };
        for (let n = TAIL; ; n *= 4) { // the end first, and further back only until the state is clear
          const from = Math.max(0, size - Math.min(n, TAIL_MAX)), text = part(fd, from, size), end = text.lastIndexOf('\n') + 1;
          f = { at: from + end, state: {} }; lines(from ? text.slice(text.indexOf('\n') + 1, end) : text.slice(0, end), f.state);
          if (enough(f.state) || from === 0 || n >= TAIL_MAX) break;
        }
        files.set(file, f); if (files.size > 200) files.delete(files.keys().next().value);
      } else if (size > f.at) {
        const text = part(fd, f.at, size), end = text.lastIndexOf('\n') + 1; lines(text.slice(0, end), f.state); f.at += end; // a half-written last line waits
      }
      return f.state;
    } catch { return null; } finally { fs.closeSync(fd); }
  };
}

// home: another home folder, for the tests. ownDir: the office's records; runs in there are its own.
// ownRun() -> { by, startedAt } of the run it is watching now, or null.
function createSessions({ home = os.homedir(), ownDir = null, ownRun = () => null, processes: getProcesses = processes, startTimes: getStarts = startTimes, held = locked, running: isUp = isRunning, now = () => Date.now() } = {}) {
  const claudeDir = path.join(home, '.claude'), codexDir = process.env.CODEX_HOME && home === os.homedir() ? process.env.CODEX_HOME : path.join(home, '.codex'), agyDir = path.join(home, '.gemini', 'antigravity-cli', 'brain');
  const mine = (cwd) => Boolean(ownDir && cwd && inside(ownDir, cwd));
  const session = (agent, state, cwd, last, why = null) => ({ agent, state, cwd: cwd || null, last: last ? Math.min(last, now()) : null, why });
  let procs = { at: 0, map: null }, starts = new Map(), look = { at: 0, promise: null };

  function claude(alive) {
    const out = [];
    for (const f of list(path.join(claudeDir, 'sessions'))) {
      if (!/^\d+\.json$/.test(f)) continue;
      const s = readJson(path.join(claudeDir, 'sessions', f)); if (!s || !Number.isInteger(s.pid) || mine(s.cwd)) continue;
      if (!['claude', 'node', 'bun'].includes(alive.get(s.pid))) continue; // closed, or its number went to another program
      const log = typeof s.cwd === 'string' && /^[\w-]+$/.test(s.sessionId || '') ? mtime(path.join(claudeDir, 'projects', s.cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${s.sessionId}.jsonl`)) : 0;
      const last = Math.max(Number(s.updatedAt) || 0, Number(s.statusUpdatedAt) || 0, log);
      const state = { busy: 'active', shell: 'active', waiting: 'waiting', idle: 'idle' }[s.status];
      out.push(session('claude', state || 'unknown', s.cwd, last, state ? null : 'This version of Claude Code does not say what it is doing.'));
    }
    return out;
  }

  const codexLog = follower((head, st, has) => {
    const kind = /"type":"(event_msg|response_item)","payload":\{"type":"([a-z_]+)"/.exec(head); if (!kind) return;
    if (kind[2] === 'task_started') { st.turn = true; st.ask = null; } else if (kind[2] === 'task_complete' || kind[2] === 'turn_aborted') { st.turn = false; st.ask = null; }
    else if (/_approval_request$|^request_user_input$|^elicitation_request$/.test(kind[2])) st.ask = 'open';
    else if (kind[2] === 'function_call') st.ask = has('"name":"request_user_input"') ? 'open' : null;
    else if (kind[1] === 'response_item') st.ask = null; // it went on
  }, (st) => st.turn !== undefined);
  const threads = new Map(); // thread id -> { file, cwd, child }
  function codexThread(id) {
    if (threads.has(id)) return threads.get(id);
    const at = parseInt(id.replace(/-/g, '').slice(0, 12), 16); // the id starts with the time it was made
    for (const d of [0, -1, 1]) { // the folder is named by local date
      const t = new Date(at + d * 864e5), dir = path.join(codexDir, 'sessions', String(t.getFullYear()), String(t.getMonth() + 1).padStart(2, '0'), String(t.getDate()).padStart(2, '0'));
      const f = list(dir).find((x) => x.endsWith(`${id}.jsonl`)); if (!f) continue;
      let head = ''; try { const fd = fs.openSync(path.join(dir, f), 'r'), b = Buffer.alloc(4096); head = b.toString('utf8', 0, fs.readSync(fd, b, 0, b.length, 0)); fs.closeSync(fd); } catch {}
      let cwd = null; try { cwd = JSON.parse((/"cwd":("(?:[^"\\]|\\.)*")/.exec(head) || [])[1]); } catch {}
      const thread = { file: path.join(dir, f), cwd, child: /"source":\{"sub_?agent/i.test(head) }; threads.set(id, thread); if (threads.size > 200) threads.delete(threads.keys().next().value); return thread;
    }
    return null;
  }
  function codex(alive) {
    const out = [], locks = path.join(codexDir, 'thread-writer-locks'), running = [...alive.values()].includes('codex');
    for (const f of list(locks)) {
      if (!(process.platform === 'win32' ? held(path.join(locks, f)) : running)) continue; // left behind by a closed window
      const id = (/^([0-9a-f-]{36})\.lock$/.exec(f) || [])[1], t = id && codexThread(id); if (!t) { if (id) out.push(session('codex', 'unknown', null, mtime(path.join(locks, f)), 'Just opened, or its log was not found.')); continue; }
      if (t.child || mine(t.cwd)) continue;
      const st = codexLog(t.file), last = mtime(t.file), quiet = now() - last > QUIET_MS;
      if (!st || st.turn === undefined) out.push(session('codex', 'unknown', t.cwd, last, 'Its log does not say.'));
      else if (!st.turn) out.push(session('codex', 'idle', t.cwd, last));
      else if (st.ask) out.push(session('codex', 'waiting', t.cwd, last));
      else out.push(quiet ? session('codex', 'unknown', t.cwd, last, 'Quiet in the middle of a turn: a long step, or a question on its screen.') : session('codex', 'active', t.cwd, last));
    }
    return out;
  }

  const agyLog = follower((head, st, has) => {
    const m = /"type":"([A-Z_]+)","status":"([A-Z_]+)"(?:,"created_at":"([^"]+)")?/.exec(head) || /"type":"([A-Z_]+)","status":"([A-Z_]+)"/.exec(head); if (!m || m[1] === 'SYSTEM_MESSAGE') return;
    st.turn = !(m[1] === 'PLANNER_RESPONSE' && m[2] === 'DONE' && !has('"tool_calls":[')) && m[2] !== 'CANCELED';
  }, (st) => st.turn !== undefined);
  async function agy(alive) {
    const pids = [...alive].filter(([, n]) => n === 'agy').map(([p]) => p); if (!pids.length) { starts = new Map(); return []; }
    if (pids.some((p) => !starts.has(p))) { const t = await getStarts('agy'); starts = new Map(pids.map((p) => [p, t.get(p) || now()])); }
    const since = Math.min(...pids.map((p) => starts.get(p))), own = ownRun(), out = [];
    for (const id of list(agyDir)) {
      const file = path.join(agyDir, id, '.system_generated', 'logs', 'transcript.jsonl'), last = mtime(file); if (last < since) continue;
      let born = last; try { born = fs.statSync(path.join(agyDir, id)).birthtimeMs; } catch {}
      if (own && own.by === 'gemini' && born >= own.startedAt - 2000) continue; // the office's own run
      const st = agyLog(file);
      if (!st || st.turn === undefined) out.push(session('gemini', 'unknown', null, last, 'Its log does not say.'));
      else if (!st.turn) out.push(session('gemini', 'idle', null, last));
      else out.push(now() - last > QUIET_MS ? session('gemini', 'unknown', null, last, 'Quiet in the middle of a turn: a long step, or a question on its screen.') : session('gemini', 'active', null, last));
    }
    if (!out.length && !(own && own.by === 'gemini')) out.push(session('gemini', 'unknown', null, null, 'It is running, but nothing was asked yet or it doesn\'t say.'));
    return out;
  }

  async function lookNow() {
    // Listed again early when something new has turned up; what was closed is noticed at every look.
    const news = () => list(path.join(claudeDir, 'sessions')).some((f) => /^\d+\.json$/.test(f) && !procs.map.has(parseInt(f, 10)) && isUp(parseInt(f, 10))) || (mtime(agyDir) > procs.at && ![...procs.map.values()].includes('agy'));
    if (!procs.map || now() - procs.at > PROCESS_AGE_MS || news()) procs = { at: now(), map: await getProcesses() };
    if (procs.map) procs.map = new Map([...procs.map].filter(([pid, name]) => !['claude', 'agy'].includes(name) || isUp(pid)));
    if (!procs.map) return { at: now(), ok: false, sessions: [] };
    return { at: now(), ok: true, sessions: [...claude(procs.map), ...codex(procs.map), ...await agy(procs.map)].sort((a, b) => (b.last || 0) - (a.last || 0)) };
  }
  // Several askers share one look.
  return () => { if (!look.promise || now() - look.at > LOOK_AGE_MS) look = { at: now(), promise: lookNow().catch(() => ({ at: now(), ok: false, sessions: [] })) }; return look.promise; };
}

// What may be shown: a project's name instead of its folder. `only`: for the phone page, where a folder that is not
// one of the office's projects stays unnamed.
function describe(found, projects, { home = os.homedir(), only = false } = {}) {
  const named = (cwd) => {
    if (!cwd) return null;
    const p = projects.filter((x) => x.path && inside(x.path, cwd)).sort((a, b) => b.path.length - a.path.length)[0]; if (p) return p.name;
    return only ? 'Another folder' : path.relative(home, cwd) === '' ? 'Home folder' : path.basename(cwd) || 'A drive';
  };
  return { at: new Date(found.at).toISOString(), ok: found.ok, list: found.sessions.slice(0, 40).map((s) => ({ agent: s.agent, state: s.state, project: named(s.cwd), last: s.last ? new Date(s.last).toISOString() : null, ...(only ? {} : { why: s.why }) })) };
}

module.exports = { createSessions, describe };

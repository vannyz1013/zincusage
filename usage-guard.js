// Usage guard for Claude Code, Codex CLI and Antigravity CLI (agy / Gemini): once that product's plan is
// nearly used up, stop the agent and make it write a summary instead.
//
//   node usage-guard.js                 hook for Claude Code  (~/.claude/settings.json)
//   node usage-guard.js --agent codex   hook for Codex CLI     (~/.codex/hooks.json, same JSON contract)
//   node usage-guard.js --agent gemini  hook for agy           (~/.gemini/config/hooks.json, agy's own contract)
//
// PreToolUse: at >= LIMITS % of a window, every tool call is denied except writing the summary into
// ~/.claude/usage-stops/, and the deny reason tells the agent to write it, show it and end the turn.
// Prompt hook (UserPromptSubmit / agy PreInvocation): tells the agent up front; a prompt containing "继续用"
// lifts the block for that conversation only, for at most OVERRIDE_S, and never past a reset.
//
// Usage numbers are the widget's own (lib/), never fetched here except agy's (`agy usage --json`, at most
// every 15 s, cached in ~/.claude/usage-gemini.json): a hook runs on every tool call.
// CLI:  node usage-guard.js [--agent X] status | off | on
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { readClaudeUsage } = require('./lib/claude');
const { readCodexUsage } = require('./lib/codex');
const { liveClaudeUsage, liveCodexUsage } = require('./lib/live');
const { makeWindow, laterWindow, windowSeconds } = require('./lib/window');
const { newest } = require('./lib/usage');

const LIMITS = { fiveHour: 90, weekly: 95 }; // weekly also holds longer windows, such as Codex's 30-day one
const HOME = os.homedir();
const CLAUDE_DIR = path.join(HOME, '.claude');
const STOP_DIR = path.join(CLAUDE_DIR, 'usage-stops');
const OVERRIDE_FILE = path.join(CLAUDE_DIR, 'usage-guard-override.json'); // { claude: { until, sessions: { id: until } }, ... }
const GEMINI_CACHE = path.join(CLAUDE_DIR, 'usage-gemini.json');
const GEMINI_MAX_AGE_S = 15; // agy call takes ~3 s; unknown server rate limit, so not every 10 s poll
const OVERRIDE_WORD = '继续用';
const OVERRIDE_S = 5 * 3600;
const AGENTS = ['claude', 'codex', 'gemini'];
const NAMES = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini (agy)' };
const AGY = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages',
  'Google.AntigravityCLI_Microsoft.Winget.Source_8wekyb3d8bbwe', 'agy.exe');

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const now = () => Date.now() / 1000;

// agy prints remaining_fraction per bucket; turned into the same { pct, resetsAt } windows as the others.
function geminiFromAgy(fetch) {
  const c = readJson(GEMINI_CACHE);
  if (c && (!fetch || now() - c.at < GEMINI_MAX_AGE_S)) return c.windows;
  if (!fetch) return null;
  try {
    const out = JSON.parse(execFileSync(AGY, ['usage', '--json'], { timeout: 15000, windowsHide: true, encoding: 'utf8' }));
    const windows = {};
    for (const g of out.command.data.groups || []) {
      for (const b of g.buckets || []) {
        const key = b.window === 'weekly' ? 'weekly' : 'fiveHour';
        const w = makeWindow(100 * (1 - b.remaining_fraction), b.reset_time ? Date.parse(b.reset_time) / 1000 : null);
        windows[key] = laterWindow(windows[key], w);
      }
    }
    fs.writeFileSync(GEMINI_CACHE, JSON.stringify({ at: now(), windows }));
    return windows;
  } catch { return c ? c.windows : null; }
}

// { fiveHour, weekly } for one product. fetchGemini: allowed to run `agy usage` when the cache is old.
// fetch: allowed to refresh when the cache is old (agy at most every 15 s; Codex's API at most every 60 s via
// lib/live.js's own throttle, so the Codex guard still sees new numbers when the widget isn't running).
// Claude's always comes from the status-line cache, which Claude Code refreshes itself.
async function usageOf(agent, fetch = true) {
  if (agent === 'gemini') return geminiFromAgy(fetch) || {};
  const [live, local] = agent === 'codex'
    ? [await liveCodexUsage(!fetch).catch(() => null), readCodexUsage()]
    : [await liveClaudeUsage(true).catch(() => null), readClaudeUsage()];
  const { fiveHour = null, weekly = null } = newest(live, local) || {};
  return { fiveHour, weekly };
}

// By real length: a 7-day window can sit in the fiveHour place (lib/window.js placeWindows).
const limitOf = (slot, w) => (w && windowSeconds(slot, w) <= 6 * 3600 ? LIMITS.fiveHour : LIMITS.weekly);

// The window that trips the guard (highest % of those at or over their limit), or null.
function tripped(u) {
  const wins = [['5-hour', u.fiveHour, limitOf('fiveHour', u.fiveHour)], ['weekly', u.weekly, limitOf('weekly', u.weekly)]].filter(([, w, limit]) => w && w.pct >= limit)
    .map(([n, w, limit]) => [w.span ? `${w.span}` : n, { ...w, limit }]);
  if (!wins.length) return null;
  wins.sort((a, b) => b[1].pct - a[1].pct);
  return { name: wins[0][0], ...wins[0][1] };
}

// Two kinds: `until` is the CLI's `off` (every conversation, until the window resets); `sessions` holds the
// conversations where the user typed OVERRIDE_WORD. Without a session (widget, CLI) any live one counts.
function overrideUntil(agent, session) {
  const o = (readJson(OVERRIDE_FILE) || {})[agent] || {};
  const sessions = o.sessions || {};
  const latest = Math.max(o.until || 0, ...(session ? [sessions[session] || 0] : Object.values(sessions)));
  return latest > now() ? latest : null;
}
function overridden(agent, win, session) {
  const o = (readJson(OVERRIDE_FILE) || {})[agent] || {};
  if (o.until > now() && (!win.resetsAt || o.until >= win.resetsAt - 600)) return true;
  const sessions = o.sessions || {};
  return (session ? [sessions[session]] : Object.values(sessions)).some((t) => t > now());
}
function setOverride(agent, until) {
  const all = readJson(OVERRIDE_FILE) || {};
  if (until) all[agent] = { until }; else delete all[agent];
  fs.writeFileSync(OVERRIDE_FILE, JSON.stringify(all));
}
function allowSession(agent, session, win) {
  const all = readJson(OVERRIDE_FILE) || {};
  const o = all[agent] || {};
  const live = Object.fromEntries(Object.entries(o.sessions || {}).filter(([, t]) => t > now()));
  live[session] = Math.min(now() + OVERRIDE_S, win.resetsAt || Infinity);
  all[agent] = { ...o, sessions: live };
  fs.writeFileSync(OVERRIDE_FILE, JSON.stringify(all));
}
// Back under the limit (a reset, maybe an early one): what the user allowed is over.
function endSessions(agent, u) {
  if (!u.fiveHour && !u.weekly) return; // no reading, so no news
  const all = readJson(OVERRIDE_FILE) || {};
  if (!all[agent] || !all[agent].sessions) return;
  delete all[agent].sessions;
  if (!all[agent].until) delete all[agent];
  fs.writeFileSync(OVERRIDE_FILE, JSON.stringify(all));
}

const clock = (t) => (t ? new Date(t * 1000).toLocaleString() : '?');

function summaryPath(agent, cwd) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
  const proj = path.basename(cwd || 'session').replace(/[^\w.-]+/g, '_') || 'session';
  return path.join(STOP_DIR, `${stamp}_${agent}_${proj}.md`).replace(/\\/g, '/');
}

function instruction(agent, win, cwd) {
  return [
    `USAGE GUARD: ${NAMES[agent]} ${win.name} usage is at ${win.pct}% (limit ${win.limit}%, resets ${clock(win.resetsAt)}).`,
    `Stop the task now. Do not start anything new. Do exactly this:`,
    `1. Write a summary file at ${summaryPath(agent, cwd)} (only that folder is allowed; use your file-writing tool):`,
    `   what the task was, what is DONE (files changed, with paths), what is NOT done, the exact next steps,`,
    `   and anything half-finished or unverified that the next session must check first.`,
    `2. Show the same summary to the user in the reply (in Chinese with English terms), name the file,`,
    `   and say that typing "${OVERRIDE_WORD}" lets work continue past the limit in this conversation. Then end the turn.`,
  ].join('\n');
}

const inStopDir = (p) => {
  if (typeof p !== 'string' || !p) return false;
  const rel = path.relative(STOP_DIR, path.resolve(p));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
};

// The summary write itself must get through. Claude: only Write/Edit into STOP_DIR. Codex and agy name
// their tools and arguments differently (apply_patch carries the path inside the patch text), so for them
// any tool whose arguments point into STOP_DIR passes.
function isSummaryWrite(agent, tool, input) {
  if (agent === 'claude') return ['Write', 'Edit'].includes(tool) && !!input && inStopDir(input.file_path);
  const s = JSON.stringify(input || {}).replace(/\\\\/g, '/').toLowerCase();
  return s.includes(STOP_DIR.replace(/\\/g, '/').toLowerCase());
}

// ---------- hooks ----------
async function hookClaudeLike(agent, ev) {
  const u = await usageOf(agent);
  const win = tripped(u);
  const session = ev.session_id || 'unknown';
  if (!win) endSessions(agent, u);
  if (ev.hook_event_name === 'UserPromptSubmit') {
    if (win && (ev.prompt || '').includes(OVERRIDE_WORD)) {
      allowSession(agent, session, win);
      console.log(`[usage guard] User chose to continue past ${win.limit}%: guard off in this conversation only, until ${clock(overrideUntil(agent, session))}.`);
    } else if (win && !overridden(agent, win, session)) console.log(instruction(agent, win, ev.cwd));
    return;
  }
  if (!win || overridden(agent, win, session) || isSummaryWrite(agent, ev.tool_name, ev.tool_input)) return;
  console.log(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: instruction(agent, win, ev.cwd) },
  }));
}

// agy: camelCase payloads, strict protojson output. PreInvocation fires before every model call; only the
// first of a turn (invocationNum 0) carries the user's prompt, so only then check for the override word.
async function hookGemini(ev) {
  const u = await usageOf('gemini');
  const win = tripped(u);
  const session = ev.conversationId || 'unknown';
  if (!win) endSessions('gemini', u);
  if (ev.hookEventName === 'PreInvocation') {
    if (!win || ev.invocationNum) { console.log('{}'); return; }
    if ((ev.lastUserInput || '').includes(OVERRIDE_WORD)) {
      allowSession('gemini', session, win);
      console.log('{}');
    } else if (!overridden('gemini', win, session)) {
      console.log(JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: instruction('gemini', win, ev.cwd) } }] }));
    } else console.log('{}');
    return;
  }
  const call = ev.toolCall || {};
  if (!win || overridden('gemini', win, session) || isSummaryWrite('gemini', call.name, call.args)) { console.log('{}'); return; }
  console.log(JSON.stringify({ decision: 'deny', reason: instruction('gemini', win, ev.cwd) }));
}

// ---------- widget / CLI ----------
function installed(agent) {
  const files = {
    claude: [path.join(CLAUDE_DIR, 'settings.json')],
    codex: [path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'hooks.json')],
    gemini: [path.join(HOME, '.gemini', 'config', 'hooks.json')],
  }[agent];
  return files.some((f) => { try { return /usage-guard\.js/.test(fs.readFileSync(f, 'utf8')); } catch { return false; } });
}

// state: 'off' (hook not installed) | 'ok' | 'blocking' | 'overridden'. usage: already-read windows, if any.
async function guardStatus(agent, usage) {
  const u = usage || await usageOf(agent, false);
  const win = tripped(u || {});
  let state = 'ok';
  if (!installed(agent)) state = 'off';
  else if (win) state = overridden(agent, win) ? 'overridden' : 'blocking';
  return { state, limit: win ? win.limit : null, limits: LIMITS, window: win ? win.name : null, pct: win ? win.pct : null, overrideUntil: overrideUntil(agent) };
}

async function allGuardStatus(usage = {}) {
  const out = {};
  for (const a of AGENTS) out[a] = await guardStatus(a, a === 'gemini' ? null : usage[a]);
  return out;
}

async function cli(agent, cmd) {
  const list = agent ? [agent] : AGENTS;
  for (const a of list) {
    const u = await usageOf(a);
    const win = tripped(u);
    if (cmd === 'off') { setOverride(a, (win || u.fiveHour || u.weekly || {}).resetsAt || now() + 5 * 3600); console.log(`${NAMES[a]}: guard off until ${clock(overrideUntil(a))}`); continue; }
    if (cmd === 'on') { setOverride(a, null); console.log(`${NAMES[a]}: guard on`); continue; }
    const s = await guardStatus(a, u);
    const f = (w) => (w ? `${w.pct}% (resets ${clock(w.resetsAt)})` : '-');
    console.log(`${NAMES[a].padEnd(13)} ${(u.fiveHour && u.fiveHour.span) || '5h'} ${f(u.fiveHour)}  ${(u.weekly && u.weekly.span) || '7d'} ${f(u.weekly)}  -> ${s.state}${s.state === 'blocking' ? ` (${s.window})` : ''}`);
  }
  console.log(`limits: 5h ${LIMITS.fiveHour}%, weekly ${LIMITS.weekly}%`);
}

// Gemini's windows for the widget, in the shape lib/usage.js gives Claude and Codex; null if agy never answered.
// cachedOnly: never run agy (the status line runs too often), just reuse the last answer.
function geminiUsage(cachedOnly = false) {
  const windows = geminiFromAgy(!cachedOnly);
  if (!windows) return null;
  const c = readJson(GEMINI_CACHE) || {};
  return { fiveHour: windows.fiveHour || null, weekly: windows.weekly || null, asOf: c.at || null, plan: null };
}

module.exports = { guardStatus, allGuardStatus, geminiUsage };

if (require.main === module) {
  fs.mkdirSync(STOP_DIR, { recursive: true });
  const args = process.argv.slice(2);
  const ai = args.indexOf('--agent');
  const agent = ai >= 0 ? args.splice(ai, 2)[1] : null;
  const cmd = args[0];
  const run = async () => {
    if (cmd) return cli(agent, cmd);
    let ev = {};
    try { ev = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {}
    if (agent === 'gemini') return hookGemini(ev);
    return hookClaudeLike(agent || 'claude', ev);
  };
  // A broken guard must never block work (agy wants valid JSON even then).
  run().catch(() => { if (agent === 'gemini' && !cmd) console.log('{}'); });
}

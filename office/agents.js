// The command-line tools behind Claude, Codex and Gemini: where they are, how they are started, how their output is read.
// Each uses the sign-in it already has. No API key is ever passed on (see ENV), so a run can only use the plan
// you already pay for. None is started with a "skip permissions" option.
//
//   mode 'read'  look and answer            mode 'edit'  also change files, in a throwaway copy (runner.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

// Only what the tools need to find Windows, themselves and their own sign-in. Everything else stays out,
// above all *_API_KEY variables: with one set, a tool may bill that key instead of using the plan.
const ENV = ['PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'USERPROFILE', 'USERNAME', 'USERDOMAIN', 'HOMEDRIVE', 'HOMEPATH', 'HOME',
  'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'COMMONPROGRAMFILES', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'LANG', 'CODEX_HOME'];
const cleanEnv = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([k]) => ENV.includes(k.toUpperCase())));

const onPath = (file) => (process.env.PATH || process.env.Path || '').split(path.delimiter).filter((d) => path.isAbsolute(d)).map((d) => path.join(d, file)).find((f) => fs.existsSync(f)) || null;
// Codex on Windows has two sandboxes. "elevated" is the stronger one but has to be set up once, so it is used only
// where config.toml already says so.
function codexSandbox() {
  try { return /^\[windows\][^[]*?^sandbox\s*=\s*"elevated"/ms.test(fs.readFileSync(path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml'), 'utf8')) ? 'elevated' : 'unelevated'; } catch { return 'unelevated'; }
}
const json = (line) => { try { return JSON.parse(line); } catch { return null; } };
const short = (p) => (typeof p === 'string' ? p.replace(/\\/g, '/').split('/').slice(-2).join('/') : '');
const ask = (cmd, args) => new Promise((done) => {
  const child = execFile(cmd, args, { env: cleanEnv(), timeout: 15000, windowsHide: true }, (error, stdout, stderr) => done({ error, out: `${stdout || ''}${stderr || ''}` }));
  if (child.stdin) child.stdin.on('error', () => {}).end(); // nothing to type; don't let it wait
});

// read(line, seen) fills in: seen.text (the final answer), seen.tokens, seen.error, and returns a progress line or null.
const AGENTS = {
  claude: {
    label: 'Claude Code', modes: ['read', 'edit'],
    limits: { read: 'Can read the copy of the project. No shell, no web, no connectors.', edit: 'Can also create and edit files in that copy. No shell, no web, no connectors.' },
    find: () => { const f = [onPath('claude.exe'), path.join(os.homedir(), '.local', 'bin', 'claude.exe')].find((x) => x && fs.existsSync(x)); return f ? [f] : null; },
    // --restricted: no command tools, file tools confined to the folder, no settings files that could loosen this.
    args: (mode) => ['-p', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config', '--no-session-persistence', '--effort', 'medium',
      '--permission-mode', mode === 'edit' ? 'acceptEdits' : 'default', '--tools', mode === 'edit' ? 'Read,Grep,Glob,Edit,Write' : 'Read,Grep,Glob'],
    signedIn: async (cmd) => { const a = json((await ask(cmd[0], ['auth', 'status'])).out); return a ? a.loggedIn === true && a.authMethod === 'claude.ai' : null; },
    read: (line, seen) => {
      const e = json(line);
      if (!e) return null;
      if (e.type === 'result' || typeof e.total_cost_usd === 'number') {
        if (typeof e.result === 'string') seen.text = e.result;
        if (e.is_error) seen.error = String(e.result || e.subtype || 'Claude Code reported an error').slice(0, 500);
        const u = e.usage;
        if (u) seen.tokens = { in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), out: u.output_tokens || 0 };
        return null;
      }
      const parts = e.type === 'assistant' && e.message && Array.isArray(e.message.content) ? e.message.content : [];
      const said = parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n').trim();
      if (said) seen.text = said;
      const tool = parts.find((p) => p.type === 'tool_use');
      return tool ? `${tool.name} ${short((tool.input || {}).file_path || (tool.input || {}).path) || (tool.input || {}).pattern || ''}`.trim() : said ? said.slice(0, 160) : null;
    },
  },
  codex: {
    label: 'Codex CLI', modes: ['read', 'edit'],
    limits: { read: 'Can read files and run commands that change nothing (Codex\'s read-only sandbox). No web search.', edit: 'Can change files in that copy and run commands there, inside Codex\'s own sandbox. No web search.' },
    // codex.cmd would need a shell, so its script is started with this Node directly.
    find: () => { const f = [process.env.APPDATA && path.join(process.env.APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js')].find((x) => x && fs.existsSync(x)); return f ? [process.execPath, f] : null; },
    // --ignore-user-config: no plugins, connectors or looser sandbox from config.toml; the sign-in still counts.
    args: (mode, dir) => ['exec', '--json', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '--color', 'never', '--web-search', 'disabled', '--effort', 'medium',
      // Without this, Codex on Windows has no sandbox to run in and refuses even to read a file.
      ...(process.platform === 'win32' ? ['-c', `windows.sandbox="${codexSandbox()}"`] : []),
      '--sandbox', mode === 'edit' ? 'workspace-write' : 'read-only', '-C', dir, '-'],
    signedIn: async (cmd) => { const { out } = await ask(cmd[0], [cmd[1], 'login', 'status']); return /using ChatGPT/i.test(out) ? true : /not logged in|API key/i.test(out) ? false : null; },
    read: (line, seen) => {
      const e = json(line), i = (e && e.item) || {};
      if (!e) return null;
      if (e.type === 'turn.completed' && e.usage) seen.tokens = { in: e.usage.input_tokens || 0, out: e.usage.output_tokens || 0 };
      if (e.type === 'turn.failed' || e.type === 'error') seen.error = String((e.error && e.error.message) || e.message || 'Codex reported an error').slice(0, 500);
      if (e.type === 'turn.completed') seen.error = null; // an earlier hiccup it got over
      if (e.type === 'item.completed' && i.type === 'agent_message') { seen.text = i.text; return String(i.text).slice(0, 160); }
      if (e.type === 'item.started' && i.type === 'command_execution') return `Command ${String(i.command).slice(0, 140)}`;
      if (e.type === 'item.completed' && i.type === 'file_change') return `Changed ${(i.changes || []).map((c) => short(c.path)).join(', ')}`;
      return null;
    },
  },
  gemini: {
    label: 'Antigravity CLI (agy)', modes: ['read'],
    limits: { read: 'Plan mode in agy\'s sandbox: can read the copy and research. Commands and file changes are refused.' },
    find: () => { const f = [onPath('agy.exe'), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages', 'Google.AntigravityCLI_Microsoft.Winget.Source_8wekyb3d8bbwe', 'agy.exe')].find((x) => x && fs.existsSync(x)); return f ? [f] : null; },
    // agy takes its prompt as an argument, and Windows allows about 32 000 characters in a command line.
    // agy ends the whole run, with no answer, when the model tries something that is refused. So say it first.
    note: 'Only read files (list, view and search them) and answer in text. Never run a command, open a browser or write a file: that is refused here and ends the run without an answer.',
    promptArg: true, promptMax: 24000,
    args: (mode, dir, prompt) => ['--mode', 'plan', '--sandbox', '--output-format', 'stream-json', '--print', prompt],
    signedIn: async () => null, // agy has no way to ask without using it; a fresh usage reading answers it instead
    read: (line, seen) => {
      const e = json(line);
      if (!e) return null;
      if (e.event === 'result' && e.result) {
        seen.text = String(e.result.response || '').trim();
        if (e.result.status !== 'SUCCESS') seen.error = `agy ended with ${e.result.status}`;
        if (e.result.usage) seen.tokens = { in: e.result.usage.input_tokens || 0, out: e.result.usage.output_tokens || 0 };
      }
      const s = e.step_update;
      return s && s.step_type === 'tool' && s.state === 'ACTIVE' ? `${s.tool_name} ${short(Object.values((s.tool_info || {}).parameters || {}).find((v) => typeof v === 'string'))}`.trim() : null;
    },
  },
};

module.exports = { AGENTS, cleanEnv, ask };

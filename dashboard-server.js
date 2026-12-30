// The ZincUsage dashboard: serves dashboard.html on 127.0.0.1 only and opens it as an app window in Chrome.
// Started from the tray icon. If it is already running, just opens another window. Stops 5 minutes after the
// page was last open. Read-only: GET requests, no settings, and the usage APIs keep lib/live.js's own limits.
// The one exception is Zinc Office under /office, which has its own checks and its own data folder (office/api.js).
//   node dashboard-server.js [--no-open] [--office]     --office opens the office instead of the dashboard
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { collect } = require('./usage-json');
const { readHistory } = require('./lib/history');
const { createOffice } = require('./office/api');

const PORT = 5199;
const URL_ = `http://127.0.0.1:${PORT}/`;
const HOSTS = [`127.0.0.1:${PORT}`, `localhost:${PORT}`]; // anything else is another site pointing its name here
const STOPS = path.join(os.homedir(), '.claude', 'usage-stops');
const IDLE_MS = 5 * 60000;
const CHECK_MS = 30000;
const REUSE_MS = 5000;

function openPage() {
  if (process.argv.includes('--no-open')) return;
  const chrome = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .map((d) => path.join(d || '', 'Google', 'Chrome', 'Application', 'chrome.exe')).find((f) => fs.existsSync(f));
  const page = process.argv.includes('--office') ? `${URL_}office/` : URL_;
  const [cmd, args] = chrome ? [chrome, [`--app=${page}`, '--window-size=1080,900']] : ['explorer.exe', [page]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
}

let last = { at: 0, promise: null };
function usage() {
  if (!last.promise || Date.now() - last.at > REUSE_MS) last = { at: Date.now(), promise: collect() };
  return last.promise;
}

const stopNames = () => { try { return fs.readdirSync(STOPS).filter((f) => f.endsWith('.md')).sort().reverse(); } catch { return []; } };

const API = {
  '/api/ping': () => 'zincusage',
  '/api/usage': usage,
  '/api/history': () => readHistory(Date.now() / 1000 - 7 * 86400),
  '/api/stops': stopNames,
  // Only a name from the list, so no path can be asked for.
  '/api/stop': (q) => (stopNames().includes(q.get('name')) ? fs.readFileSync(path.join(STOPS, q.get('name')), 'utf8') : undefined),
};

let seen = Date.now();
let office = null; // made once this server has the port, so a second start can't touch a run that is going
const server = http.createServer(async (req, res) => {
  const send = (code, type, body) => {
    res.writeHead(code, {
      'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'",
    });
    res.end(body);
  };
  if (!HOSTS.includes(req.headers.host)) return send(403, 'text/plain', 'Forbidden');
  const url = new URL(req.url, URL_);
  if (/^\/office(\/|$)/.test(url.pathname)) {
    seen = Date.now();
    // If the office can't open its records, only the office says so; the usage dashboard goes on.
    try { office ||= createOffice({ usage }); return await office.handle(req, res, url); } catch (e) { return send(500, 'text/plain', `Zinc Office could not open: ${e.message}`); }
  }
  if (req.method !== 'GET') return send(403, 'text/plain', 'Forbidden');
  seen = Date.now();
  try {
    if (url.pathname === '/') return send(200, 'text/html', fs.readFileSync(path.join(__dirname, 'dashboard.html')));
    if (url.pathname === '/icon.svg') return send(200, 'image/svg+xml', fs.readFileSync(path.join(__dirname, 'brand-assets', 'zincusage-icon.svg')));
    const body = Object.hasOwn(API, url.pathname) ? await API[url.pathname](url.searchParams) : undefined;
    if (body === undefined) return send(404, 'text/plain', 'Not found');
    return send(200, 'application/json', JSON.stringify(body));
  } catch (e) {
    last.promise = null;
    return send(500, 'text/plain', String(e.message));
  }
});

server.on('error', async (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  const answer = await fetch(`${URL_}api/ping`).then((r) => r.json()).catch(() => null);
  if (answer === 'zincusage') openPage();
  else { console.error(`Port ${PORT} is used by another program.`); process.exitCode = 1; }
});
server.listen(PORT, '127.0.0.1', () => {
  openPage();
  let tick = Date.now();
  setInterval(() => {
    const now = Date.now();
    if (now - tick > CHECK_MS * 3) seen = now; // the PC slept: give the page time to come back
    tick = now;
    if (now - seen > IDLE_MS && !(office && office.busy())) process.exit(0);
  }, CHECK_MS);
});
process.on('exit', () => { if (office) office.close(); }); // never leave an AI working unseen

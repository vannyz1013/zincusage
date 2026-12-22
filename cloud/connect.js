// Connects this PC to the phone page: makes its key once, then opens the page with the key's hash.
// The key itself never leaves this PC except to send numbers. `node cloud/connect.js new` replaces the key.
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { FILE, CONFIG } = require('./push');

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const config = readJson(CONFIG);
if (!config || !config.page) { console.error('cloud/config.json is missing.'); process.exit(1); }
let state = readJson(FILE);
if (!state || !state.key || process.argv.includes('new')) state = { key: crypto.randomBytes(32).toString('hex') };
fs.writeFileSync(FILE, JSON.stringify({ ...state, openedAt: Date.now(), lastTry: 0 }), { mode: 0o600 });
const hash = crypto.createHash('sha256').update(state.key).digest('hex');
const url = `${config.page}#connect=${hash}`;
if (process.argv.includes('--print')) console.log(url);
else {
  // Chrome when it is there (explorer.exe can drop an address that has a # part), otherwise the default browser.
  const chrome = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .map((d) => require('path').join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')).find(fs.existsSync);
  spawn(chrome || 'rundll32.exe', chrome ? [url] : ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref();
}

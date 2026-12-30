// Builds the phone page from dashboard.html + cloud/page.js into cloud/dist/index.html (one file, no libraries).
// With "office": true in the config, Zinc Office goes beside it in office/ (read-only: cloud/office-source.js).
//   node cloud/build.js [config.json] [output folder]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const at = (...p) => path.join(__dirname, ...p);
const config = JSON.parse(fs.readFileSync(process.argv[2] || at('config.json'), 'utf8'));
// Only the public key may go in a public page.
const role = (() => { try { return JSON.parse(Buffer.from(config.anonKey.split('.')[1], 'base64url')).role; } catch { return null; } })();
if (config.anonKey.startsWith('sb_secret_') || (role && role !== 'anon')) throw new Error('cloud/config.json holds a SECRET key. Use the publishable key.');

function once(s, a, b) { if (s.split(a).length !== 2) throw new Error(`Expected exactly one: ${a.slice(0, 50)}`); return s.replace(a, () => b); }
let html = fs.readFileSync(at('..', 'dashboard.html'), 'utf8').replace(/\r\n/g, '\n');
html = once(html, '</header>\n', `</header>
  <form class="card gate" id="gate" hidden>
    <label>Email<input id="email" type="email" autocomplete="username" required></label>
    <label>Password<input id="password" type="password" autocomplete="current-password" required></label>
    <button id="go" class="main">Sign in</button><p id="wrong" class="bad" role="alert"></p>
  </form>
  <section class="card gate" id="link" hidden><p>Only continue if you just chose "Phone page" on your own PC.</p>
    <button id="yes" class="main">Connect</button><button id="no" class="all" type="button">Not now</button><p id="linkWrong" class="bad" role="alert"></p></section>
  <div id="live" hidden>
`);
html = once(html, '</main>', '  </div>\n  <button id="out" class="all" type="button" hidden>Sign out</button>\n</main>');
html = once(html, '</style>', `#live { display:grid; gap:20px; }
.gate { display:grid; gap:16px; max-width:420px; width:100%; margin:0 auto; } .gate label { display:grid; gap:4px; font-weight:600; }
input { font:inherit; font-size:16px; color:var(--ink); background:var(--bg); border:1px solid var(--label); border-radius:10px; padding:10px 12px; width:100%; } input:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.main { font:inherit; font-weight:600; color:#fff; background:#5b38c4; border:0; border-radius:10px; padding:12px; cursor:pointer; } .main:disabled { opacity:.6; }
.bad { color:var(--rose); font-weight:600; } .bad:empty { display:none; } #out { justify-self:center; }
</style>`);
const parts = html.split(/<script>|<\/script>/);
if (parts.length !== 3) throw new Error('Expected one script in dashboard.html');
const text = (...p) => fs.readFileSync(at(...p), 'utf8').replace(/\r\n/g, '\n');
const session = once(text('session.js'), "'__CONFIG__'", JSON.stringify({ url: config.url, anonKey: config.anonKey }));
const scripts = [session, text('page.js'), parts[1]];
const hashes = scripts.map((s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`).join(' ');
const csp = `default-src 'none'; script-src ${hashes}; style-src 'unsafe-inline'; img-src 'self'; manifest-src 'self'; connect-src ${new URL(config.url).origin}; form-action 'none'; base-uri 'none'`;
html = parts[0] + scripts.map((s) => `<script>${s}</script>`).join('\n') + parts[2];
if (config.office === true) html = once(html, '<a id="office" href="/office/" hidden>', '<a id="office" href="office/">');
html = once(html, '<title>', `<meta http-equiv="Content-Security-Policy" content="${csp}">\n<meta name="robots" content="noindex">\n<meta name="referrer" content="no-referrer">\n<meta name="theme-color" content="#2e1f58">\n<link rel="apple-touch-icon" href="apple-touch-icon.png">\n<link rel="manifest" href="manifest.webmanifest">\n<meta name="apple-mobile-web-app-title" content="ZincUsage">\n<title>`);
const out = process.argv[3] || at('dist');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
fs.copyFileSync(at('..', 'brand-assets', 'zincusage-icon.svg'), path.join(out, 'icon.svg'));
for (const f of ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png']) fs.copyFileSync(at('icons', f), path.join(out, f));
const png = (n) => ({ src: `icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any maskable' });
fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify({ name: 'ZincUsage', short_name: 'ZincUsage', start_url: './', scope: './',
  display: 'standalone', background_color: '#f6f5fa', theme_color: '#2e1f58', icons: [png(192), png(512)] }));
fs.rmSync(path.join(out, 'office'), { recursive: true, force: true });
if (config.office === true) buildOffice();
console.log(`${path.join(out, 'index.html')} ${(html.length / 1024).toFixed(0)} KB`);

function buildOffice() {
  const { MEMBERS, MASCOTS } = require('../office/members');
  const files = { 'session.js': session, 'source.js': once(text('office-source.js'), "'__MEMBERS__'", JSON.stringify({ members: MEMBERS, mascots: MASCOTS })),
    'office.css': `${text('..', 'office', 'page', 'office.css')}${text('office-web.css')}` };
  for (const f of ['app.js', 'dom.js', 'scene.js', 'people.js', 'vendor/three.js']) files[f] = text('..', 'office', 'page', ...f.split('/'));
  // Browsers keep files for 10 minutes. The version in every address keeps a new page from meeting old scripts.
  const version = crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 10);
  for (const f of ['app.js', 'scene.js', 'people.js']) files[f] = files[f].replace(/((?:from |import\()')(\.\/[\w/]+\.js)'/g, `$1$2?v=${version}'`);
  const base = config.page.replace(/\/?$/, '/'), here = `${base}office/`;
  // Only this folder's own scripts, and only this Supabase project. No address on the PC.
  const policy = `default-src 'none'; script-src ${here}; style-src ${here} 'unsafe-inline'; img-src ${base} data:; manifest-src ${base}; connect-src ${new URL(config.url).origin}; form-action 'none'; base-uri 'none'`;
  let page = text('..', 'office', 'page', 'index.html');
  page = once(page, '<meta name="office-key" content="__KEY__">', `<meta http-equiv="Content-Security-Policy" content="${policy}">\n<meta name="robots" content="noindex">\n<meta name="referrer" content="no-referrer">\n<meta name="theme-color" content="#2e1f58">\n<meta name="apple-mobile-web-app-title" content="ZincUsage">\n<link rel="apple-touch-icon" href="../apple-touch-icon.png">\n<link rel="manifest" href="../manifest.webmanifest">`);
  page = page.replaceAll('"/icon.svg"', '"../icon.svg"');
  page = once(page, 'href="office.css"', `href="office.css?v=${version}"`);
  page = once(page, '<script type="module" src="app.js"></script>', `<script src="session.js?v=${version}" defer></script>\n<script type="module" src="app.js?v=${version}"></script>`);
  page = once(page, '<a class="quiet" href="/">Usage</a>', '<a class="quiet" href="../">Usage</a><button id="out" class="quiet" type="button" hidden>Sign out</button>');
  page = once(page, '<main>', `<form class="card gate" id="gate" hidden>
  <p>Sign in with the same email and password as ZincLog.</p>
  <label>Email<input id="email" type="email" autocomplete="username" required></label>
  <label>Password<input id="password" type="password" autocomplete="current-password" required></label>
  <button id="go" class="main">Sign in</button><p id="wrong" class="wrong" role="alert"></p>
</form>
<main>`);
  for (const [f, body] of Object.entries({ ...files, 'index.html': page })) { fs.mkdirSync(path.dirname(path.join(out, 'office', f)), { recursive: true }); fs.writeFileSync(path.join(out, 'office', f), body); }
}

// Builds the phone page from dashboard.html + cloud/page.js into cloud/dist/index.html (one file, no libraries).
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
const scripts = [once(fs.readFileSync(at('page.js'), 'utf8').replace(/\r\n/g, '\n'), "'__CONFIG__'", JSON.stringify({ url: config.url, anonKey: config.anonKey })), parts[1]];
const hashes = scripts.map((s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`).join(' ');
const csp = `default-src 'none'; script-src ${hashes}; style-src 'unsafe-inline'; img-src 'self'; manifest-src 'self'; connect-src ${new URL(config.url).origin}; form-action 'none'; base-uri 'none'`;
html = parts[0] + scripts.map((s) => `<script>${s}</script>`).join('\n') + parts[2];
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
console.log(`${path.join(out, 'index.html')} ${(html.length / 1024).toFixed(0)} KB`);

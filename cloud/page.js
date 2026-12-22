// The phone page's own part: sign in with the ZincLog account, then feed dashboard.html from Supabase.
// cloud/build.js puts this in front of the dashboard's script. CONFIG is filled in there.
(() => {
  const CONFIG = '__CONFIG__';
  const STORE = 'zincusage-session';
  const byId = (id) => document.getElementById(id);
  const saved = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } };
  const pending = (/^#connect=([0-9a-f]{64})$/.exec(location.hash) || [])[1] || null;
  if (location.hash) history.replaceState(null, '', location.pathname);
  class SignedOut extends Error {}

  async function api(path, body, token) {
    const res = await fetch(CONFIG.url + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { apikey: CONFIG.anonKey, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw Object.assign(new Error((data && (data.msg || data.message || data.error_description)) || `HTTP ${res.status}`), { status: res.status });
    return data;
  }
  function keep(s) {
    localStorage.setItem(STORE, JSON.stringify({ access: s.access_token, refresh: s.refresh_token, until: Date.now() + (s.expires_in - 60) * 1000 }));
    return s.access_token;
  }
  let renewing = null;
  async function token() {
    const s = saved();
    if (!s) throw new SignedOut();
    if (s.until > Date.now()) return s.access;
    renewing ||= api('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh }).then(keep)
      .catch((e) => { if (e.status >= 400 && e.status < 500 && e.status !== 429) { localStorage.removeItem(STORE); throw new SignedOut(); } throw e; })
      .finally(() => { renewing = null; });
    return renewing;
  }

  const ago = (s) => (s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`);
  function show(what, title, more) {
    for (const id of ['gate', 'link']) byId(id).hidden = id !== what;
    byId('live').hidden = what !== 'live';
    byId('out').hidden = what === 'gate';
    if (title) { byId('say').textContent = title; byId('more').textContent = more; byId('status').textContent = ''; }
  }

  let timer = null;
  let connecting = pending;
  window.zincSource = {
    wait: true,
    failed: (e) => { if (!(e instanceof SignedOut)) return false; start(); return true; },
    async load() {
      const rows = await api('/rest/v1/zincusage_state?select=payload,updated_at', undefined, await token());
      const row = rows[0];
      if (!row || !row.payload) {
        const e = new SignedOut(); // handled by start(): nothing to draw yet
        e.empty = true; empty = true; throw e;
      }
      empty = false;
      const p = row.payload;
      const age = (Date.now() - Date.parse(row.updated_at)) / 1000;
      show('live');
      return { usage: { ...p.usage, month: p.month, geminiPlan: p.geminiPlan, spotify: p.spotify }, rows: p.rows, stops: null,
        note: age > 900 ? `Your PC is offline. Last numbers: ${ago(age)}` : `From your PC, ${ago(age)}` };
    },
  };
  let empty = false;

  function start() {
    clearInterval(timer);
    if (!saved()) return show('gate', 'Sign in to see your usage.', 'Use the same email and password as ZincLog.');
    if (connecting) return show('link', 'Connect this PC?', 'It will send its usage numbers to your account every 5 minutes.');
    if (empty) { empty = false; show('none', 'No numbers yet.', 'On your PC, right-click the ZincUsage tray icon and choose "Phone page". New numbers can take 5 minutes.'); }
    else refresh();
    // The PC sends every 5 minutes; asking only while the page is on screen keeps the free plan's traffic tiny.
    timer = setInterval(() => { if (!document.hidden) refresh(); }, 300000);
  }

  addEventListener('DOMContentLoaded', () => {
    byId('gate').onsubmit = async (e) => {
      e.preventDefault();
      const go = byId('go'); go.disabled = true; byId('wrong').textContent = '';
      try {
        keep(await api('/auth/v1/token?grant_type=password', { email: byId('email').value.trim(), password: byId('password').value }));
        byId('password').value = '';
        start();
      } catch (err) {
        byId('wrong').textContent = err.status === 400 ? 'Wrong email or password.' : err.status === 429 ? 'Too many tries. Wait a minute.' : `Could not sign in: ${err.message}`;
      } finally { go.disabled = false; }
    };
    byId('yes').onclick = async () => {
      byId('linkWrong').textContent = '';
      try { await api('/rest/v1/rpc/zincusage_connect', { p_key_hash: connecting }, await token()); connecting = null; empty = true; start(); }
      catch (err) { if (err instanceof SignedOut) start(); else byId('linkWrong').textContent = `Could not connect: ${err.message}`; }
    };
    byId('no').onclick = () => { connecting = null; start(); };
    byId('out').onclick = async () => {
      const s = saved(); localStorage.removeItem(STORE);
      if (s) api('/auth/v1/logout?scope=local', {}, s.access).catch(() => {});
      byId('live').querySelectorAll('#cards,#chart,#plans,#tabs,#ranges').forEach((n) => n.replaceChildren()); // leave nothing behind
      start();
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !byId('live').hidden) refresh(); });
    start();
  });
})();

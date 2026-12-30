// Sign-in for the phone pages (usage and office): one ZincLog account session, shared because both are on one site.
// cloud/build.js fills in CONFIG.
window.zincSession = (() => {
  const CONFIG = {"url":"https://whaifxqzmagbavnnrnga.supabase.co","anonKey":"sb_publishable_cXErFJS14JKEE48o0vfp8g_gx9xTY54"};
  const STORE = 'zincusage-session';
  const saved = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } };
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
  // A refresh token works once, so two open pages must not both use it: one at a time, and look again first.
  const alone = (fn) => (navigator.locks ? navigator.locks.request(STORE, fn) : fn());
  let renewing = null;
  async function token() {
    const s = saved();
    if (!s) throw new SignedOut();
    if (s.until > Date.now()) return s.access;
    renewing ||= alone(async () => {
      const now = saved();
      if (!now) throw new SignedOut();
      if (now.until > Date.now()) return now.access;
      return api('/auth/v1/token?grant_type=refresh_token', { refresh_token: now.refresh }).then(keep)
        .catch((e) => { if (e.status >= 400 && e.status < 500 && e.status !== 429) { localStorage.removeItem(STORE); throw new SignedOut(); } throw e; });
    }).finally(() => { renewing = null; });
    return renewing;
  }
  // Wires the sign-in form that both pages have.
  function form(done) {
    const byId = (id) => document.getElementById(id);
    byId('gate').onsubmit = async (e) => {
      e.preventDefault();
      const go = byId('go'); go.disabled = true; byId('wrong').textContent = '';
      try {
        keep(await api('/auth/v1/token?grant_type=password', { email: byId('email').value.trim(), password: byId('password').value }));
        byId('password').value = '';
        done();
      } catch (err) {
        byId('wrong').textContent = err.status === 400 ? 'Wrong email or password.' : err.status === 429 ? 'Too many tries. Wait a minute.' : `Could not sign in: ${err.message}`;
      } finally { go.disabled = false; }
    };
  }
  function signOut() {
    const s = saved(); localStorage.removeItem(STORE);
    return s ? api('/auth/v1/logout?scope=local', {}, s.access).catch(() => {}) : Promise.resolve();
  }
  return { STORE, SignedOut, api, saved, token, form, signOut };
})();

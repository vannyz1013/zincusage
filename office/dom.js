// Small helpers. Everything from a file, an AI or a form goes in as text, never as HTML.
export const $ = (id) => document.getElementById(id);
export function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (typeof props === 'string') e.className = props;
  else for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list' && !k.startsWith('aria')) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false));
  return e;
}
export const button = (text, onclick, cls = 'plain', more = {}) => el('button', { type: 'button', class: cls, onclick, ...more }, text);
export const pill = (text, kind = '') => el('span', `pill ${kind}`, text);

const p2 = (n) => String(n).padStart(2, '0');
export const today = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const day = (iso) => new Date(`${iso}T00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export function when(iso) {
  const d = new Date(iso), time = d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
}
export function span(ms) {
  const m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m} min`;
}
export const ago = (ms) => (ms < 90000 ? 'just now' : `${span(ms)} ago`);
export async function copy(text, b) {
  const old = b.textContent;
  try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Could not copy'; }
  setTimeout(() => { b.textContent = old; }, 1600);
}

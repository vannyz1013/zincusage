// Where the office gets its data on this PC: the server that served this page (office/api.js).
// On the phone page, cloud/office-source.js takes this file's place.
export const web = false;
export const lost = 'Not connected. This is the last known state; nothing can be changed until ZincUsage is open again.';
export const signedOut = () => false;
export const sync = () => null;
export const start = (go) => go();
const KEY = document.querySelector('meta[name=office-key]')?.getAttribute('content');
export async function request(path, body) {
  let res;
  try { res = await fetch(`api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'X-Office-Key': KEY, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }); } catch { throw new Error('ZincUsage is not running, so nothing was saved. Open it again from the tray icon.'); }
  return { status: res.status, data: await res.json().catch(() => ({ error: `The answer could not be read (${res.status}).` })) };
}

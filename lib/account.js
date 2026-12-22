// When the signed-in account last changed, per product (unix seconds; 0 = never seen to change).
// Any usage number read before that belongs to the other account and must be thrown away.
const fs = require('fs');
const path = require('path');
const os = require('os');

const HOME = os.homedir();
const STATE = path.join(HOME, '.claude', 'usage-accounts.json'); // { [product]: { id, since } }
const LOGIN = {
  claude: {
    file: path.join(HOME, '.claude.json'),
    id: (j) => j.oauthAccount && [j.oauthAccount.accountUuid, j.oauthAccount.organizationUuid].join('/'),
  },
  codex: {
    file: path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'auth.json'),
    id: (j) => j.tokens && j.tokens.account_id,
  },
};

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function accountSince(name) {
  const known = (readJson(STATE) || {})[name];
  const { file, id: idOf } = LOGIN[name];
  const id = idOf(readJson(file) || {});
  // Signed out, or the file is being written right now: not a switch.
  if (!id || (known && known.id === id)) return known ? known.since : 0;
  // The login file was written at or after the switch, so its mtime is a safe "since".
  const since = known ? fs.statSync(file).mtimeMs / 1000 : 0;
  try { fs.writeFileSync(STATE, JSON.stringify({ ...readJson(STATE), [name]: { id, since } })); } catch {}
  return since;
}

module.exports = { accountSince };

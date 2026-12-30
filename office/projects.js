// The projects tasks belong to. A run may only happen in one of these folders, and only if it is a Git repository.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { refuse, newId } = require('./rules');

const isRepo = (p) => { try { return fs.existsSync(path.join(p, '.git')); } catch { return false; } };

// First start: this repository, and the Zinc apps beside it (ZincLog, not ZincLog-branding or a backup copy).
function findProjects(home = path.join(__dirname, '..')) {
  const root = path.dirname(home);
  let names = [];
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && /^Zinc[A-Za-z]+$/.test(d.name)).map((d) => d.name); } catch {}
  return [{ id: newId('p'), name: 'ZincUsage', path: path.resolve(home) },
    ...names.filter((n) => n !== 'ZincUsage').map((n) => ({ id: newId('p'), name: n, path: path.join(root, n) })),
    { id: newId('p'), name: 'University', path: null }, { id: newId('p'), name: 'Personal', path: null }];
}

// A folder Luo typed: must be a real repository of his own, not a drive, the whole home folder or a system folder.
function checkPath(input) {
  if (!input) return null;
  if (typeof input !== 'string' || !path.isAbsolute(input) || /^\\\\/.test(input)) refuse('Give the full path of a folder on this PC.');
  let real;
  try { real = fs.realpathSync.native(input); } catch { refuse('That folder does not exist.'); }
  const rel = path.relative(fs.realpathSync.native(os.homedir()), real);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || /^(\.|AppData)/i.test(rel)) refuse('The folder has to be one of your own, inside your user folder.');
  if (!isRepo(real)) refuse('That folder is not a Git repository. Leave the path empty for a project without runs.');
  return real;
}

module.exports = { findProjects, checkPath, isRepo };

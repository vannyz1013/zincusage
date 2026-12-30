// Zinc Office's records: one JSON file in its own folder, apart from ZincUsage's (~/.claude) and every other app's.
//   %LOCALAPPDATA%\ZincOffice\office.json      the records        (ZINC_OFFICE_DIR moves the folder, for tests)
//   %LOCALAPPDATA%\ZincOffice\backups\         one copy a day (14 kept), and one before every restore
//   %LOCALAPPDATA%\ZincOffice\runs\            what each real run printed
// Every change is written to a new file and swapped in, so a crash leaves the old or the new one, never half.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { act, checkState, emptyState } = require('./rules');

const defaultDir = () => process.env.ZINC_OFFICE_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'ZincOffice');
const KEEP_DAILY = 14;
const KEEP_OTHER = 20;

function openStore({ dir = defaultDir(), seed = () => [] } = {}) {
  const FILE = path.join(dir, 'office.json');
  const BACKUPS = path.join(dir, 'backups');
  const RUNS = path.join(dir, 'runs');
  for (const d of [dir, BACKUPS, RUNS]) fs.mkdirSync(d, { recursive: true });

  const read = (f) => checkState(JSON.parse(fs.readFileSync(f, 'utf8')));
  const backups = () => fs.readdirSync(BACKUPS).filter((f) => f.endsWith('.json')).sort((a, b) => fs.statSync(path.join(BACKUPS, b)).mtimeMs - fs.statSync(path.join(BACKUPS, a)).mtimeMs);
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
  let recovered = null;

  function write(state) {
    const tmp = `${FILE}.${process.pid}.tmp`;
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeSync(fd, JSON.stringify(state)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    // A virus scanner or backup program can hold the old file for a moment.
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, FILE); return; } catch (e) {
        if (i >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40 * (i + 1));
      }
    }
  }
  function load() {
    if (!fs.existsSync(FILE)) { const s = { ...emptyState(), projects: seed() }; write(s); return s; }
    try { return read(FILE); } catch (e) {
      // Damaged: keep it for a look, and go on from the newest copy that still reads.
      const kept = path.join(dir, `office.damaged-${stamp()}.json`);
      fs.copyFileSync(FILE, kept);
      for (const b of backups()) {
        try { const s = read(path.join(BACKUPS, b)); recovered = { from: b, kept, why: e.message }; write(s); return s; } catch {}
      }
      throw new Error(`Zinc Office's records are damaged and no backup could be read. The file is kept at ${kept}. (${e.message})`, { cause: e });
    }
  }
  function daily() {
    const f = path.join(BACKUPS, `daily-${new Date().toISOString().slice(0, 10)}.json`);
    if (fs.existsSync(f) || !fs.existsSync(FILE)) return;
    fs.copyFileSync(FILE, f);
    const prune = (list, keep) => list.slice(keep).forEach((b) => fs.unlinkSync(path.join(BACKUPS, b)));
    prune(backups().filter((b) => b.startsWith('daily-')), KEEP_DAILY);
    prune(backups().filter((b) => b.startsWith('before-restore-')), KEEP_OTHER);
  }

  let state = load();
  function commit(next) { daily(); next.rev = state.rev + 1; write(next); state = next; }

  return {
    dir, RUNS,
    get: () => state,
    recovered: () => recovered,
    backups: () => backups().map((f) => ({ name: f, at: fs.statSync(path.join(BACKUPS, f)).mtime.toISOString() })),
    // The change is made on a copy, so a refused or unwritable one leaves nothing half done.
    act(action, at) {
      const next = structuredClone(state);
      const rec = act(next, action, at);
      if (rec) commit(next);
      return rec;
    },
    restore(input) {
      const next = structuredClone(checkState(input));
      // A run in a backup isn't running here, whatever the file says.
      for (const t of next.tasks) for (const r of t.runs) if (r.status === 'running') { r.status = 'interrupted'; r.endedAt = null; r.error = 'Was running when the backup was made'; if (r.kind === 'work') t.status = 'todo'; }
      fs.copyFileSync(FILE, path.join(BACKUPS, `before-restore-${stamp()}.json`));
      next.activity.push({ id: `a_restore${Date.now()}`, at: new Date().toISOString(), type: 'office.restore', ref: null, title: 'Zinc Office', by: 'luo', how: 'office', text: `Restored a backup with ${next.tasks.length} tasks` });
      commit(next);
    },
  };
}

module.exports = { openStore, defaultDir };

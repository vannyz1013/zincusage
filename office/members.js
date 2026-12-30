// Who is in the office. `agent` is the usage provider (usage-json.js) and the command-line tool behind a member;
// null means there is none, so work goes through a prompt you copy by hand.
const MEMBERS = [
  { id: 'luo', name: 'Luo', role: 'CEO / Founder', kind: 'human', agent: null, does: 'Final decisions and acceptance.' },
  { id: 'nova', name: 'Nova', role: 'COO / Chief of Staff', kind: 'manual', agent: null, does: 'Coordination, planning, university and personal tasks.' },
  { id: 'claude', name: 'Claude', role: 'CTO', kind: 'cli', agent: 'claude', does: 'Architecture and development.' },
  { id: 'codex', name: 'Codex', role: 'Chief Engineer', kind: 'cli', agent: 'codex', does: 'Implementation, testing, review and debugging.' },
  { id: 'gemini', name: 'Gemini', role: 'Head of Research', kind: 'cli', agent: 'gemini', does: 'Research, alternatives and analysis.' },
];
const MASCOTS = [
  { id: 'yu', name: '鱼小安', kind: 'mascot', does: 'Office mascot. Keeps the plants company; takes no tasks.' },
  { id: 'mantou', name: '大馒头', kind: 'mascot', does: 'Office mascot. Naps near the kitchen; takes no tasks.' },
];
const memberOf = (id) => MEMBERS.find((m) => m.id === id);

module.exports = { MEMBERS, MASCOTS, memberOf };

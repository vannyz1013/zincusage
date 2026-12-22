// Both plan usages, merged the same way for the widget and the status line.
const { readClaudeUsage } = require('./claude');
const { readCodexUsage } = require('./codex');
const { liveClaudeUsage, liveCodexUsage } = require('./live');

// Live API answers are throttled, so a local snapshot (Claude Code saves one every turn) can be ahead.
// The later reading wins, even when it is lower: plans do get reset early, keeping the same reset time.
// readAt is when a local reading first appeared, so an idle session repeating old numbers can't look new.
// The local snapshot has no plan name, so keep the live one's.
function newest(live, local) {
  if (!live || !local) return live || local;
  if (local.readAt <= live.asOf) return live;
  return {
    fiveHour: local.fiveHour || live.fiveHour,
    weekly: local.weekly || live.weekly,
    asOf: Math.max(live.asOf, local.asOf || 0),
    plan: live.plan || local.plan || null,
  };
}

// cachedOnly: reuse the widget's last live answers instead of calling the APIs.
async function readUsage(cachedOnly = false) {
  const [claude, codex] = await Promise.all([liveClaudeUsage(cachedOnly), liveCodexUsage(cachedOnly)]);
  return { claude: newest(claude, readClaudeUsage()), codex: newest(codex, readCodexUsage()) };
}

module.exports = { readUsage, newest };

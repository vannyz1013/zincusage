// node --test test/guard-continue.test.js   Runs the real hook in a throwaway home folder.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-test-'));
const DIR = path.join(HOME, '.claude');
fs.mkdirSync(DIR);
const env = { ...process.env, HOME, USERPROFILE: HOME, CODEX_HOME: path.join(HOME, '.codex'), LOCALAPPDATA: HOME };
const now = Date.now() / 1000;
const usage = (agent, pct) => {
  if (agent === 'gemini') fs.writeFileSync(path.join(DIR, 'usage-gemini.json'), JSON.stringify({ at: now + 60, windows: { weekly: { pct, resetsAt: now + 3e5 } } }));
  else fs.writeFileSync(path.join(DIR, 'usage-cache.json'), JSON.stringify({ rate_limits: { seven_day: { used_percentage: pct, resets_at: now + 3e5 } }, read_at: now, saved_at: now, seen: {} }));
};
const hook = (agent, ev) => execFileSync('node', [path.join(__dirname, '..', 'usage-guard.js'), '--agent', agent], { env, input: JSON.stringify(ev), encoding: 'utf8' });
const API = {
  claude: {
    prompt: (id, text) => hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: id, prompt: text }),
    blocked: (id) => hook('claude', { hook_event_name: 'PreToolUse', session_id: id, tool_name: 'Bash', tool_input: {} }).includes('"deny"'),
  },
  gemini: {
    prompt: (id, text) => hook('gemini', { hookEventName: 'PreInvocation', invocationNum: 0, conversationId: id, lastUserInput: text }),
    blocked: (id) => hook('gemini', { hookEventName: 'PreToolUse', conversationId: id, toolCall: { name: 'run', args: {} } }).includes('"deny"'),
  },
};

test('weekly stops at 95, not 94; 5h stops at 90, not 89', () => {
  const at = (five, week) => {
    fs.writeFileSync(path.join(DIR, 'usage-cache.json'), JSON.stringify({ rate_limits: {
      five_hour: { used_percentage: five, resets_at: now + 9e3 }, seven_day: { used_percentage: week, resets_at: now + 3e5 } }, read_at: now, saved_at: now, seen: {} }));
    return API.claude.blocked('limits');
  };
  assert.deepEqual([at(1, 94), at(1, 95), at(89, 1), at(90, 1)], [false, true, false, true]);
});

for (const [agent, { prompt, blocked }] of Object.entries(API)) {
  test(`${agent}: 继续用 covers one conversation, at most 5 h, and ends at a reset`, () => {
    usage(agent, 95);
    assert.equal(blocked('one'), true);
    prompt('one', '继续用');
    assert.equal(blocked('one'), false);
    assert.equal(blocked('two'), true);
    const file = path.join(DIR, 'usage-guard-override.json');
    const o = JSON.parse(fs.readFileSync(file));
    assert.ok(o[agent].sessions.one <= Date.now() / 1000 + 5 * 3600);
    usage(agent, 1); // reset
    assert.equal(blocked('one'), false);
    usage(agent, 95);
    assert.equal(blocked('one'), true);
    prompt('one', '继续用');
    o[agent].sessions.one = now - 1; // 5 h later
    fs.writeFileSync(file, JSON.stringify(o));
    assert.equal(blocked('one'), true);
  });
}

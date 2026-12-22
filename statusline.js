#!/usr/bin/env node
// Claude Code statusLine command: reads the session JSON on stdin, prints one line.
const { saveClaudeLimits } = require('./lib/claude');
const { readUsage } = require('./lib/usage');
const { formatUsage } = require('./lib/format');
const { geminiUsage } = require('./usage-guard');

let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', async () => {
  let data = {};
  try { data = JSON.parse(input.replace(/^\uFEFF/, '')); } catch {}

  saveClaudeLimits(data.rate_limits);
  const { claude, codex } = await readUsage(true);
  const model = data.model && data.model.display_name ? `[${data.model.display_name}] ` : '';
  // Gemini (agy) from the cache the widget and the usage guard keep fresh. It has only a weekly window.
  const gemini = geminiUsage(true);
  const gem = gemini ? `  |  ${formatUsage('Gemini', gemini, undefined, gemini.fiveHour ? undefined : ['weekly'])}` : '';
  process.stdout.write(`${model}${formatUsage('Claude', claude)}  |  ${formatUsage('Codex', codex)}${gem}`);
});

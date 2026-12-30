// A stand-in for an AI's command-line tool, so tests are quick, free and the same every time. Speaks Claude Code's
// output format. What it does is chosen by a word in the prompt.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { AGENTS } = require('../office/agents');

if (require.main === module && process.argv.includes('--version')) console.log('9.9.9 (stand-in)');
else if (require.main === module) {
  let prompt = '';
  process.stdin.setEncoding('utf8').on('data', (d) => { prompt += d; }).on('end', () => {
    const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
    const end = (text, more = {}) => say({ type: 'result', result: text, usage: { input_tokens: 10, output_tokens: 5 }, ...more });
    const env = Object.keys(process.env).filter((k) => /key|token|secret/i.test(k));
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'a/b/hello.txt' } }] } });
    if (/FAKE-HANG/.test(prompt)) { const kid = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' }); say({ type: 'assistant', message: { content: [{ type: 'text', text: `child ${kid.pid}` }] } }); return setInterval(() => {}, 1000); }
    if (/FAKE-EMPTY/.test(prompt)) return end('');
    if (/FAKE-CRASH/.test(prompt)) { process.stderr.write('it broke\n'); process.exitCode = 3; return; }
    if (/You are \w+, [^.]*\. Review /.test(prompt)) return end(`Looked at it. Files: ${fs.readdirSync('.').filter((f) => f !== '.git').join(',')}\n\nVERDICT: ${/FAKE-BAD/.test(prompt) ? 'CHANGES' : 'PASS'}`);
    if (/throwaway copy of the project/.test(prompt)) { fs.appendFileSync('hello.txt', 'line from the AI\n'); fs.writeFileSync('new.txt', 'new\n'); }
    return end(`Done. env=[${env}] files=[${fs.readdirSync('.').filter((f) => f !== '.git').join(',')}] cwd=${path.basename(path.dirname(process.cwd()))}`);
  });
} else {
  const fake = (id) => ({ ...AGENTS[id], find: () => [process.execPath, __filename], args: () => [], promptArg: false, promptMax: undefined, signedIn: async () => true, read: AGENTS.claude.read, limits: { read: 'Fake.', edit: 'Fake.' } });
  module.exports = { fakes: { claude: fake('claude'), codex: fake('codex'), gemini: fake('gemini') } };
}

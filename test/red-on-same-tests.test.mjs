// A red only counts when it ran on the same tests as the green. An agent in
// keep recorded its red by breaking an expected value in a finished test and
// putting it back: that red said nothing about the tests that landed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GMOD = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'gmod.mjs');
const ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
const sh = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, env: ENV, encoding: 'utf8' }).trim();
function gmod(cwd, ...args) {
  const r = spawnSync('node', [GMOD, ...args], { cwd, env: ENV, encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}
function write(dir, files) {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
}

const PLAN = {
  main: 'main',
  checks: { sum: 'node test/sum.test.mjs', ok: 'test -f src/sum.mjs' },
  jobs: [
    { id: 'add-sum', goal: 'Add two numbers', files: ['src/**'], tests: ['test/**'], done_when: [{ text: 'sum adds', check: 'sum' }] },
    { id: 'no-tests', goal: 'A job without test files', files: ['src/**', 'flag.txt'], done_when: [{ text: 'there is a sum', check: 'ok' }] },
  ],
};
const TEST = want => `import { sum } from '../src/sum.mjs';\nif (sum(2, 3) !== ${want}) process.exit(1);\n`;
const CODE = 'export const sum = (a, b) => a + b;\n';

function world(t) {
  const top = mkdtempSync(join(tmpdir(), 'gmod-red-same-'));
  t.after(() => rmSync(top, { recursive: true, force: true }));
  const origin = join(top, 'origin.git');
  sh(top, 'git', ['init', '-q', '--bare', '-b', 'main', origin]);
  const dir = join(top, 'work');
  sh(top, 'git', ['clone', '-q', origin, dir]);
  sh(dir, 'git', ['config', 'user.email', 'a@x.io']);
  sh(dir, 'git', ['config', 'user.name', 'a']);
  write(dir, { '.gmod/plan.json': JSON.stringify(PLAN, null, 2), README: 'x\n' });
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'seed the plan']);
  sh(dir, 'git', ['push', '-q', 'origin', 'HEAD:main']);
  return dir;
}

test('a red run on edited tests followed by a green on restored tests doesn\'t count: check says so and commit is refused', t => {
  const dir = world(t);
  assert.equal(gmod(dir, 'claim', 'add-sum').code, 0);
  // code and tests written together: they pass at once
  write(dir, { 'src/sum.mjs': CODE, 'test/sum.test.mjs': TEST(5) });
  // break an expected value to record a red, then put it back
  write(dir, { 'test/sum.test.mjs': TEST(6) });
  assert.equal(gmod(dir, 'check').code, 1, 'red on the edited test');
  write(dir, { 'test/sum.test.mjs': TEST(5) });
  const green = gmod(dir, 'check');
  assert.equal(green.code, 0, green.err);
  assert.match(green.out, /no red was seen first/);

  const c = gmod(dir, 'commit', '-m', 'sum adds', '--no-push');
  assert.notEqual(c.code, 0, 'the commit is refused');
  assert.match(`${c.out}\n${c.err}`, /other tests/);
  assert.equal(sh(dir, 'git', ['log', '-1', '--format=%s']), 'seed the plan', 'nothing was committed');
});

test('a red and a green on the same tests, with only the code changed between them, still lets the job commit', t => {
  const dir = world(t);
  assert.equal(gmod(dir, 'claim', 'add-sum').code, 0);
  write(dir, { 'src/sum.mjs': 'export const sum = () => 0;\n', 'test/sum.test.mjs': TEST(5) });
  assert.equal(gmod(dir, 'check').code, 1, 'red');
  write(dir, { 'src/sum.mjs': CODE });
  const green = gmod(dir, 'check');
  assert.equal(green.code, 0, green.err);
  assert.match(green.out, /recorded green after red/);
  const c = gmod(dir, 'commit', '-m', 'sum adds', '--no-push');
  assert.equal(c.code, 0, `${c.out}\n${c.err}`);
  assert.match(sh(dir, 'git', ['log', '-1', '--format=%s']), /^add-sum: sum adds/);

  // a job with no test files keeps today's rule: any red under its checks counts
  const other = world(t);
  assert.equal(gmod(other, 'claim', 'no-tests').code, 0);
  assert.equal(gmod(other, 'check').code, 1, 'red: no sum yet');
  write(other, { 'src/sum.mjs': CODE });
  assert.equal(gmod(other, 'check').code, 0);
  const c2 = gmod(other, 'commit', '-m', 'a sum', '--no-push');
  assert.equal(c2.code, 0, `${c2.out}\n${c2.err}`);
});

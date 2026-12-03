// A push origin refuses (no write access, a protected ref, a hook) is not a
// race: gmod says origin refused it, with git's own reason, and leaves
// everything as it was before the attempt. Only when origin's ref really
// moved since it was read does it say the proposal changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GMOD = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'gmod.mjs');
// A person's terminal, standing in for one in a throwaway repository: none of
// an agent's markers, whatever runs these tests.
const AGENT_VARS = /^(CLAUDECODE|CLAUDE_CODE_.*|CODEX_.*|PI_AGENT|GMOD_AGENT|CI|GITHUB_ACTIONS|GITLAB_CI|GITEA_ACTIONS)$/;
const PERSON = Object.fromEntries(Object.entries(process.env).filter(([k]) => !AGENT_VARS.test(k)));
const ENV = { ...PERSON, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_GLOBAL: '/dev/null' };
const sh = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, env: ENV, encoding: 'utf8' }).trim();
function gmod(cwd, ...args) {
  const r = spawnSync('node', [GMOD, ...args], { cwd, env: ENV, encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}
const ok = (cwd, ...args) => {
  const r = gmod(cwd, ...args);
  assert.equal(r.code, 0, `gmod ${args.join(' ')}: ${r.err}`);
  return r.out;
};
function gmodAsync(cwd, ...args) {
  return new Promise(done => {
    const p = spawn('node', [GMOD, ...args], { cwd, env: ENV });
    let err = '';
    p.stderr.on('data', d => { err += d; });
    p.on('close', code => done({ code, err }));
  });
}

const job = id => ({ id, goal: `Do ${id}`, files: [`src/${id}.mjs`], tests: [`test/${id}.test.mjs`], done_when: [{ text: `${id} works`, check: 'ok' }] });
const PLAN = { main: 'main', checks: { ok: 'true' }, jobs: [job('add-sum')] };

function clone(top, origin, name) {
  const dir = join(top, name);
  sh(top, 'git', ['clone', '-q', origin, dir]);
  sh(dir, 'git', ['config', 'user.email', `${name}@x.io`]);
  sh(dir, 'git', ['config', 'user.name', name]);
  return dir;
}

function world() {
  const top = mkdtempSync(join(tmpdir(), 'gmod-refused-push-'));
  const origin = join(top, 'origin.git');
  sh(top, 'git', ['init', '-q', '--bare', '-b', 'main', origin]);
  const alice = clone(top, origin, 'alice');
  mkdirSync(join(alice, '.gmod'));
  writeFileSync(join(alice, '.gmod', 'plan.json'), JSON.stringify(PLAN, null, 2) + '\n');
  sh(alice, 'git', ['add', '-A']);
  sh(alice, 'git', ['commit', '-q', '-m', 'seed the plan']);
  sh(alice, 'git', ['push', '-q', 'origin', 'HEAD:main']);
  const bob = clone(top, origin, 'bob');
  const hook = body => {
    const f = join(origin, 'hooks', 'pre-receive');
    writeFileSync(f, `#!/bin/sh\n${body}\n`);
    chmodSync(f, 0o755);
  };
  return { top, origin, alice, bob, hook, done: () => rmSync(top, { recursive: true, force: true }) };
}

// Origin refuses every update of refs/gmod/*, saying why, as a protected ref
// or a missing write permission would.
const REFUSE = `while read old new ref; do
  case "$ref" in refs/gmod/*) echo "pushes to $ref are not allowed here" >&2; exit 1;; esac
done
exit 0`;

const originTip = w => spawnSync('git', ['--git-dir', w.origin, 'rev-parse', '-q', '--verify', 'refs/gmod/proposal'], { env: ENV, encoding: 'utf8' }).stdout.trim() || null;
const localTip = dir => spawnSync('git', ['rev-parse', '-q', '--verify', 'refs/gmod/proposal'], { cwd: dir, env: ENV, encoding: 'utf8' }).stdout.trim() || null;
const signal = dir => JSON.parse(ok(dir, 'signals', '--json')).signals.find(s => 'proposal' in s.cause);

test('approving or rejecting when origin refuses the push says origin refused it, with its reason, and leaves the proposal in place', () => {
  const w = world();
  try {
    ok(w.alice, 'propose-job', JSON.stringify(job('add-neg')));
    const before = originTip(w);
    assert.ok(before, 'the proposal is on origin');
    w.hook(REFUSE);
    const head = sh(w.alice, 'git', ['rev-parse', 'HEAD']);

    for (const action of ['approve', 'reject']) {
      const p = signal(w.alice);
      assert.ok(p, `the proposal still waits before ${action}`);
      const r = gmod(w.alice, 'decide', p.id, action, '--rev', p.rev, '--via', 'test', '--no-pr');
      assert.notEqual(r.code, 0, `${action} must fail`);
      assert.match(r.err, /origin refused the push of refs\/gmod\/proposal: .*pushes to refs\/gmod\/proposal are not allowed here/, `${action}: ${r.err}`);
      assert.doesNotMatch(r.err, /changed a moment ago/);
      assert.equal(localTip(w.alice), before, `${action}: the proposal is still here`);
      assert.equal(originTip(w), before, `${action}: the proposal is still on origin`);
      assert.equal(sh(w.alice, 'git', ['rev-parse', 'HEAD']), head, `${action}: nothing committed`);
      assert.equal(sh(w.alice, 'git', ['status', '--porcelain']), '', `${action}: plan.json not written`);
      assert.equal(sh(w.alice, 'git', ['branch', '--list', 'gmod/plan-*']), '', `${action}: no plan branch`);
    }

    // An edit origin refuses says so too, and keeps nothing unpushed here.
    const r = gmod(w.alice, 'propose-job', JSON.stringify(job('add-mul')));
    assert.notEqual(r.code, 0);
    assert.match(r.err, /origin refused the push of refs\/gmod\/proposal: .*not allowed here/);
    assert.equal(localTip(w.alice), before, 'the refused edit is not kept to push later');
  } finally { w.done(); }
});

test('when origin\'s proposal really moved since it was read, it is still reported as changed', async () => {
  const w = world();
  try {
    ok(w.alice, 'propose-job', JSON.stringify(job('add-neg')));
    const p = signal(w.alice);
    // Origin holds alice's push until bob has changed the proposal, so origin
    // moves between alice's read and her push.
    const entered = join(w.top, 'entered');
    const go = join(w.top, 'go');
    w.hook(`if [ ! -e "${entered}" ]; then
  touch "${entered}"
  i=0; while [ ! -e "${go}" ] && [ $i -lt 300 ]; do sleep 0.1; i=$((i+1)); done
fi
cat >/dev/null
exit 0`);
    const rejecting = gmodAsync(w.alice, 'decide', p.id, 'reject', '--rev', p.rev, '--via', 'test');
    for (let i = 0; i < 300 && !existsSync(entered); i++) await new Promise(r => setTimeout(r, 100));
    assert.ok(existsSync(entered), 'alice\'s push reached origin');
    ok(w.bob, 'propose-job', JSON.stringify(job('add-mul')));
    const moved = originTip(w);
    writeFileSync(go, '');
    const r = await rejecting;
    assert.notEqual(r.code, 0);
    assert.match(r.err, /changed a moment ago/, r.err);
    assert.doesNotMatch(r.err, /refused/);
    assert.equal(originTip(w), moved, 'bob\'s proposal stays on origin');
    assert.ok(localTip(w.alice), 'alice keeps the proposal here');
  } finally { w.done(); }
});

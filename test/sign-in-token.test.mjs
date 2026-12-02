// Agents in CI on a Claude sign-in token: refused unless the repository opted in
// through its committed CI configuration (ADR 0004).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as agents from '../lib/agent.mjs';
import { setSecret } from '../lib/ci.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OAT = 'sk-ant-oat01-abc';
const API = 'sk-ant-api03-abc';
const quiet = () => {};

test('without the opt-in a sign-in token is refused everywhere it was before', async () => {
  // running an agent
  const r = agents.runAgent({ root: '/nonexistent', home: '/nonexistent', key: OAT });
  assert.equal(r.ok, false);
  assert.match(r.said, /sign-in token/);
  assert.deepEqual(agents.agentEnv(OAT, {}).refused, agents.SIGN_IN_TOKEN);
  // the GitHub action and the GitLab job both take their key through agentKeyFrom
  const said = [];
  assert.equal(agents.agentKeyFrom(OAT, false, s => said.push(s)), '');
  assert.match(said[0], /sign-in token.*no agents run/);
  for (const file of ['ci/action.mjs', 'ci/gitlab.mjs']) {
    assert.match(readFileSync(join(ROOT, file), 'utf8'), /agents\.agentKeyFrom\(/, `${file} takes its key through agentKeyFrom`);
  }
  // gmod ci secret
  await assert.rejects(
    setSecret('/nonexistent', { name: 'GMOD_AGENT_KEY', value: OAT, forge: { kind: 'github', owner: 'o', repo: 'r' } }),
    /sign-in token/,
  );
  // an opt-in spelled any other way isn't one
  for (const v of [undefined, '', 'false', '0', 'no', 'maybe']) assert.equal(agents.optedIn(v), false, String(v));
  for (const v of ['true', 'TRUE', '1', 'yes', ' true ']) assert.equal(agents.optedIn(v), true, v);
});

test('with the opt-in the token goes to Claude Code as CLAUDE_CODE_OAUTH_TOKEN, and the run says so', () => {
  assert.equal(agents.agentKeyFrom(` ${OAT}\n`, true, quiet), OAT);
  const a = agents.agentEnv(OAT, { ANTHROPIC_API_KEY: 'the-reviewers-key', PATH: '/bin' }, { allowSignIn: true });
  assert.equal(a.refused, undefined);
  assert.equal(a.env.CLAUDE_CODE_OAUTH_TOKEN, OAT);
  assert.equal('ANTHROPIC_API_KEY' in a.env, false, 'no API key beside the sign-in token');
  assert.equal(a.env.PATH, '/bin');
  assert.match(a.note, /sign-in token/);
});

test('an opted-in agent run starts Claude Code on the sign-in token and logs that it does', t => {
  const dir = mkdtempSync(join(tmpdir(), 'gmod-oat-run-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', dir]);
  const calls = [];
  const spawn = (cmd, args, opts) => (calls.push({ cmd, env: opts.env }), { status: 0, stdout: 'done' });
  const logged = [];
  const log = console.log;
  console.log = s => logged.push(String(s));
  const prior = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'the-reviewers-key';
  try {
    const r = agents.runAgent({ root: dir, home: dir, key: OAT, allowSignIn: true, spawn });
    assert.equal(r.ok, true);
  } finally {
    console.log = log;
    if (prior === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prior;
  }
  const claude = calls.find(c => c.cmd === 'claude');
  assert.ok(claude, 'Claude Code was started');
  assert.equal(claude.env.CLAUDE_CODE_OAUTH_TOKEN, OAT);
  assert.equal('ANTHROPIC_API_KEY' in claude.env, false);
  assert.ok(logged.includes(agents.SIGN_IN_RUN), 'the run says it ran on a sign-in token');
});

test('every agent run in the action and the GitLab job forwards the opt-in', () => {
  for (const file of ['ci/action.mjs', 'ci/gitlab.mjs']) {
    const runs = readFileSync(join(ROOT, file), 'utf8').split('agents.runAgent(').slice(1);
    assert.ok(runs.length >= 2, `${file} runs agents`);
    for (const call of runs) assert.match(call.slice(0, call.indexOf('});')), /\ballowSignIn\b/, `${file}: a runAgent call without allowSignIn`);
  }
});

test('the action passes the opt-in only from its own input', () => {
  const yml = readFileSync(join(ROOT, 'action.yml'), 'utf8');
  assert.match(yml, /^ {2}allow-sign-in-token:\n {4}description: .+\n {4}default: 'false'/m);
  assert.match(yml, /GMOD_ALLOW_SIGN_IN_TOKEN: \$\{\{ inputs\.allow-sign-in-token \}\}/);
  assert.match(readFileSync(join(ROOT, 'ci/action.mjs'), 'utf8'), /agents\.optedIn\(process\.env\.GMOD_ALLOW_SIGN_IN_TOKEN\)/);
});

test('on GitLab the opt-in counts only when the committed .gitlab-ci.yml sets it', t => {
  const dir = mkdtempSync(join(tmpdir(), 'gmod-oat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const on = { GMOD_ALLOW_SIGN_IN_TOKEN: 'true' };
  assert.equal(agents.gitlabOptedIn(dir, on), false, 'no .gitlab-ci.yml: a project variable alone is not an opt-in');
  writeFileSync(join(dir, '.gitlab-ci.yml'), 'variables:\n  GMOD_AGENTS: "1"\n');
  assert.equal(agents.gitlabOptedIn(dir, on), false, 'committed file without it');
  writeFileSync(join(dir, '.gitlab-ci.yml'), 'variables:\n  GMOD_ALLOW_SIGN_IN_TOKEN: "true"\n');
  assert.equal(agents.gitlabOptedIn(dir, on), true);
  assert.equal(agents.gitlabOptedIn(dir, {}), false, 'committed but not in the environment');
  assert.match(readFileSync(join(ROOT, 'ci/gitlab.mjs'), 'utf8'), /agents\.gitlabOptedIn\(/);
});

test('gmod ci secret stores a sign-in token with --allow-sign-in-token; an API key is unchanged either way', async () => {
  // The forge call is what fails here (no such repository); getting that far means the token was accepted.
  await assert.rejects(
    setSecret('/nonexistent', { name: 'GMOD_AGENT_KEY', value: OAT, allowSignIn: true, forge: { kind: 'none' } }),
    e => !/sign-in token/.test(e.message),
  );
  assert.match(readFileSync(join(ROOT, 'bin/gmod.mjs'), 'utf8'), /allowSignIn: !!flags\['allow-sign-in-token'\]/);
  for (const allowSignIn of [false, true]) {
    const a = agents.agentEnv(API, { CLAUDE_CODE_OAUTH_TOKEN: 'stale' }, { allowSignIn });
    assert.equal(a.env.ANTHROPIC_API_KEY, API);
    assert.equal('CLAUDE_CODE_OAUTH_TOKEN' in a.env, false);
    assert.equal(a.note, undefined);
    assert.equal(agents.agentKeyFrom(API, allowSignIn, quiet), API);
  }
  assert.deepEqual(agents.agentAuth(API), { ANTHROPIC_API_KEY: API });
});

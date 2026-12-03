// gmod cards: the cards a surface draws (ADR 0005), from a real repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const GMOD = join(HERE, '..', 'bin', 'gmod.mjs');
const ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
const sh = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, env: ENV, encoding: 'utf8' }).trim();
function gmod(cwd, ...args) {
  const r = spawnSync('node', [GMOD, ...args], { cwd, env: ENV, encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}

const PLAN = {
  main: 'main',
  checks: { done: 'test -f done.txt', ok: 'true' },
  phases: [{ id: 'p1', title: 'Phase one', outcome: 'One is true.', after: [] }],
  jobs: [
    { id: 'one', phase: 'p1', goal: 'The first part', files: ['src/one.mjs', 'done.txt'], done_when: [{ text: 'one works', check: 'done' }] },
    { id: 'two', phase: 'p1', goal: 'The second part', files: ['src/two.mjs'], done_when: [{ text: 'two works', check: 'ok' }] },
  ],
};

function world(t) {
  const top = mkdtempSync(join(tmpdir(), 'gmod-cards-'));
  t.after(() => rmSync(top, { recursive: true, force: true }));
  const origin = join(top, 'origin.git');
  sh(top, 'git', ['init', '-q', '--bare', '-b', 'main', origin]);
  const dir = join(top, 'work');
  sh(top, 'git', ['clone', '-q', origin, dir]);
  sh(dir, 'git', ['config', 'user.email', 'owner@x.io']);
  sh(dir, 'git', ['config', 'user.name', 'owner']);
  mkdirSync(join(dir, '.gmod'));
  writeFileSync(join(dir, '.gmod/plan.json'), JSON.stringify(PLAN, null, 2));
  writeFileSync(join(dir, 'README'), 'x\n');
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'seed the plan']);
  sh(dir, 'git', ['push', '-q', 'origin', 'HEAD:main']);
  // a proposal, and a job whose criteria fail
  const r = gmod(dir, 'propose-job', JSON.stringify({ id: 'three', phase: 'p1', goal: 'The third part', files: ['src/three.mjs'], done_when: [{ text: 'three works', check: 'ok' }] }));
  assert.equal(r.code, 0, r.err);
  assert.equal(gmod(dir, 'describe-proposal', '--summary', 'Add the third part').code, 0);
  assert.equal(gmod(dir, 'claim', 'one').code, 0);
  gmod(dir, 'check');
  return { dir, origin };
}

const cardsOf = (dir, ...args) => {
  const r = gmod(dir, 'cards', '--json', '--no-sync', ...args);
  assert.equal(r.code, 0, r.err || r.out);
  return JSON.parse(r.out);
};

test('gmod cards --json prints the stamp, the proposal card with approve\'s decide arguments, the stuck card and the phase cards', t => {
  const { dir } = world(t);
  const out = cardsOf(dir);
  assert.equal(out.v, 1);
  assert.equal(out.stamp, gmod(dir, 'stamp').out);
  assert.equal(typeof out.project, 'string');
  assert.deepEqual(out.cards.map(c => c.kind), ['proposal', 'stuck', 'phase']);

  const signals = JSON.parse(gmod(dir, 'signals', '--json', '--no-sync').out).signals;
  const [proposal, stuck, phase] = out.cards;
  const ps = signals.find(s => 'proposal' in s.cause);
  assert.equal(proposal.id, ps.id);
  assert.equal(proposal.summary, 'Add the third part');
  assert.deepEqual(proposal.actions.find(a => a.id === 'approve').decide, { signal: ps.id, action: 'approve', rev: ps.rev });
  assert.ok(proposal.sections.flatMap(s => s.lines).some(l => l.text === 'three: The third part' && l.mark === 'add'));
  assert.deepEqual(stuck.actions.map(a => a.id), ['open', 'rebrief', 'resolve']);
  assert.match(stuck.title, /^one is red/);
  assert.equal(phase.id, 'phase:p1');
  const lines = phase.sections.flatMap(s => s.lines);
  assert.deepEqual(lines.map(l => [l.job, l.mark, l.stage]), [['one', 'red', 'red'], ['two', 'ready', 'ready']]);

  // the same cards in words
  const text = gmod(dir, 'cards', '--no-sync');
  assert.equal(text.code, 0, text.err);
  assert.match(text.out, /Plan change waiting for you/);
  assert.match(text.out, /\[Approve\] \[Ask for changes…\] \[Reject\]/);
  assert.match(text.out, /Phase one · 0 of 2/);
  assert.match(text.out, /red +one: The first part/);
});

test('with a GitHub origin the job lines link to github.com, and with a local origin there are no links', t => {
  const { dir } = world(t);
  const local = cardsOf(dir).cards.find(c => c.kind === 'phase').sections.flatMap(s => s.lines);
  assert.ok(local.every(l => l.links.length === 0), 'a local origin: no links');

  sh(dir, 'git', ['remote', 'set-url', 'origin', 'https://github.com/acme/widgets.git']);
  const gh = cardsOf(dir).cards.find(c => c.kind === 'phase').sections.flatMap(s => s.lines);
  assert.deepEqual(gh.find(l => l.job === 'one').links, [
    { label: 'branch', url: 'https://github.com/acme/widgets/tree/gmod/one' },
    { label: 'pull requests', url: 'https://github.com/acme/widgets/pulls?q=is%3Apr+head%3Agmod%2Fone' },
  ]);
  assert.deepEqual(gh.find(l => l.job === 'two').links, []);
});

test('docs/surfaces.md documents gmod cards, its card and action shapes, and that surfaces send actions to gmod decide', () => {
  const doc = readFileSync(join(HERE, '..', 'docs', 'surfaces.md'), 'utf8');
  const sec = doc.slice(doc.indexOf('`gmod cards`'));
  assert.match(doc, /^## \d+\. `gmod cards`/m);
  for (const word of ['needs-you', 'sections', 'actions', 'confirm', 'input', 'decide', 'run', 'links', 'progress']) assert.match(sec, new RegExp(`\\b${word}\\b`), word);
  assert.match(sec, /gmod decide <signal> <action> --rev <rev>/);
  assert.match(sec, /never invent/);
  assert.match(sec, /ADR 0005/);
  assert.match(readFileSync(join(HERE, '..', 'docs', 'commands.md'), 'utf8'), /`gmod cards`/);
});

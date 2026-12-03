// A maintainer's gmod-override takes effect when it is added: the workflow
// triggers on labeled, and a head whose review failed is checked again rather
// than skipped as already checked, with the labels read from the pull request
// as it is now (the event's copy may predate the label).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { actionWorkflow } from '../lib/setup.mjs';

const ACTION = join(dirname(fileURLToPath(import.meta.url)), '..', 'ci', 'action.mjs');
const RUN = 'https://github.com/acme/app/actions/runs/100';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'gmod-override-'));
  const work = join(dir, 'work');
  const origin = join(dir, 'origin.git');
  const g = (...a) => execFileSync('git', ['-C', work, ...a], { encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '--bare', origin]);
  execFileSync('git', ['init', '-q', '-b', 'main', work]);
  g('config', 'user.email', 'a@x.io'); g('config', 'user.name', 'a');
  writeFileSync(join(work, 'a.txt'), 'a\n');
  g('add', '-A'); g('commit', '-q', '-m', 'a');
  g('remote', 'add', 'origin', origin);
  g('push', '-q', 'origin', 'HEAD:refs/pull/8/head');
  const sha = g('rev-parse', 'HEAD');
  const home = join(dir, 'home');
  mkdirSync(join(home, 'bin'), { recursive: true });
  mkdirSync(join(home, 'ci'), { recursive: true });
  const ran = join(dir, 'ran');
  // A fake gmod and reviewer: each records how it was run (and the override it was given).
  writeFileSync(join(home, 'bin', 'gmod.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(ran)}, process.argv.slice(2).join(' ') + '\\n'); process.exit(1);`);
  writeFileSync(join(home, 'ci', 'review.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(ran)}, 'review override=' + process.env.GMOD_REVIEW_OVERRIDE + '\\n');`);
  writeFileSync(join(home, 'ci', 'comment.mjs'), '');
  return { dir, work, home, ran, sha };
}

// One pull_request run of the action. `labels` is what the API says now;
// `eventLabels` what the event carried; `statuses` the head's commit statuses.
async function action({ labels = [], eventLabels = [], statuses = [], eventAction = 'labeled' } = {}) {
  const { dir, work, home, ran, sha } = setup();
  const seen = [];
  const pr = l => ({ number: 8, state: 'open', title: 't', draft: false, labels: l.map(name => ({ name })), head: { ref: 'feature', sha, repo: { full_name: 'acme/app' } }, base: { ref: 'main', sha } });
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url });
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const base = '/repos/acme/app';
      if (req.url === `${base}/commits/${sha}/status`) return send(200, { state: 'failure', statuses: statuses.map(s => ({ target_url: RUN, ...s })) });
      if (req.url === `${base}/pulls/8` && req.method === 'GET') return send(200, pr(labels));
      if (req.url === `${base}/compare/main...${sha}`) return send(200, { behind_by: 0 });
      if (req.url.startsWith(`${base}/statuses/`)) return send(201, {});
      if (req.url.startsWith(`${base}/issues/`)) return send(200, []);
      send(404, {});
    });
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}`;
  const eventPath = join(dir, 'event.json');
  writeFileSync(eventPath, JSON.stringify({ action: eventAction, pull_request: pr(eventLabels) }));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(GMOD_|GITHUB_|ANTHROPIC_)/.test(k)) delete env[k];
  try {
    const r = await new Promise(ok => {
      const p = spawn('node', [ACTION], {
        cwd: work,
        env: {
          ...env, GMOD_HOME: home, GMOD_GITHUB_TOKEN: 't', GMOD_FORGE: 'github', GITHUB_API_URL: url, GITHUB_SERVER_URL: 'https://github.com',
          GITHUB_REPOSITORY: 'acme/app', GITHUB_RUN_ID: '200', GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: eventPath,
          GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
        },
      });
      let out = '';
      p.stdout.on('data', d => (out += d));
      p.stderr.on('data', d => (out += d));
      p.on('close', code => ok({ code, out }));
    });
    return { ...r, seen, gated: existsSync(ran) && readFileSync(ran, 'utf8').includes('verify') };
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const FAILED_REVIEW = [{ context: 'gmod / gate', state: 'success' }, { context: 'gmod / review', state: 'failure' }];

test('a workflow written by gmod setup for GitHub triggers on labeled pull requests', () => {
  const wf = actionWorkflow({ forge: 'github' });
  const line = wf.split('\n').find(l => /^\s*pull_request:/.test(l));
  assert.match(line, /\blabeled\b/, line);
  assert.match(line, /\bunlabeled\b/, line);
  // gmod's own workflow does too
  const own = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows', 'gmod.yml'), 'utf8');
  assert.match(own.split('\n').find(l => /^\s*pull_request:/.test(l)), /[[ ,]labeled\b/);
});

test('with gmod-override on a pull request whose head already failed review, the action checks that head again, reading the labels from the pull request itself', async () => {
  const r = await action({ labels: ['gmod-override'], eventLabels: ['gmod-override'], statuses: FAILED_REVIEW });
  assert.equal(r.gated, true, `checked again: ${r.out}`);
  assert.doesNotMatch(r.out, /already checked/);
  // the event predates the label: the pull request as the API has it now counts
  const late = await action({ labels: ['gmod-override'], eventLabels: [], statuses: FAILED_REVIEW });
  assert.equal(late.gated, true, `labels read from the API: ${late.out}`);
  assert.ok(late.seen.some(x => x.method === 'GET' && x.url === '/repos/acme/app/pulls/8'), 'the pull request was read');
});

test('without the label, or when the head\'s review didn\'t fail, an already-checked head is still skipped as today', async () => {
  const none = await action({ labels: [], statuses: FAILED_REVIEW });
  assert.equal(none.gated, false, none.out);
  assert.match(none.out, /already checked/);
  const passed = await action({ labels: ['gmod-override'], statuses: [{ context: 'gmod / gate', state: 'success' }, { context: 'gmod / review', state: 'success' }] });
  assert.equal(passed.gated, false, passed.out);
  const gateFailed = await action({ labels: ['gmod-override'], statuses: [{ context: 'gmod / gate', state: 'failure' }] });
  assert.equal(gateFailed.gated, false, 'an override never stands in for the gate');
});

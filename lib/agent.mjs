// An agent in CI: Claude Code, headless, with gmod loaded, doing one job the
// way an agent at a keyboard does. The forge-specific parts (starting a run,
// finding the pull request it opened) stay with each forge's CI script.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as core from './core.mjs';

export const AGENT = { name: 'gmod agent', email: 'gmod-agent@users.noreply.github.com' };

export const PROMPT = [
  'You are an agent in CI, with no person watching. Do exactly one gmod job, start to finish, following /gmod:work "One job":',
  'mcp__gmod__next, mcp__gmod__claim it, read it with mcp__gmod__status, write its tests and mcp__gmod__check (red),',
  "make them pass and mcp__gmod__check (green), then mcp__gmod__commit. Stay inside the job's files.",
  'If a claim is taken, take the next ready job. If anything is refused or you cannot finish, say exactly why in one line and stop.',
].join(' ');

// Fixing an agent's own pull request whose checks failed, or doing what a
// maintainer asked for on it (@gmod): the reports, or the request, are the
// brief. The job is picked up where its branch left it.
export const FIX_TRIES = Number(process.env.GMOD_FIX_TRIES || 2);
export const FIX_MARKER = '<!-- gmod-fix -->';
export function fixPrompt({ job, number, reports = [], request }) {
  return [
    `You are an agent in CI, with no person watching. Job ${job} has a pull request, #${number}, that ${request ? 'a maintainer asked you to change' : "didn't pass its checks"}.`,
    `mcp__gmod__claim ${job}: it picks the job up on its branch, with red already recorded from the proof. Read the job with mcp__gmod__status.`,
    request ? `What the maintainer asked:\n\n${request}\n` : `What the checks said:\n\n${reports.join('\n\n---\n\n')}\n`,
    "Change only the job's files to address it, mcp__gmod__check until it passes, then mcp__gmod__commit: the pull request takes the new commit.",
    'If what is asked needs files outside the job, or anything is refused, say exactly why in one line and stop.',
  ].join('\n\n');
}

// Agents in CI run on an Anthropic API key, billed to its Console account.
// A Claude Code sign-in token (sk-ant-oat…, from claude setup-token) is a
// person's subscription: refused unless the repository opted in through its
// committed CI configuration (ADR 0004). Then it goes to Claude Code as
// CLAUDE_CODE_OAUTH_TOKEN, and the run says so.
export const SIGN_IN_TOKEN = 'GMOD_AGENT_KEY is a Claude sign-in token (sk-ant-oat…); agents in CI need an Anthropic API key (sk-ant-api…) from console.anthropic.com, or the repository\'s opt-in (allow-sign-in-token)';
export const SIGN_IN_RUN = 'gmod: this agent runs on a Claude sign-in token (the repository opted in): it shares that person\'s usage limits, and its cost is not counted';
export const isSignInToken = key => /^sk-ant-oat/.test(String(key ?? '').trim());
export const agentAuth = key => ({ ANTHROPIC_API_KEY: key });
export const optedIn = v => /^(true|1|yes)$/i.test(String(v ?? '').trim());

// On GitLab a project variable can set anything in the environment, so the
// opt-in counts only when the committed .gitlab-ci.yml sets it too.
export function gitlabOptedIn(root, env) {
  if (!optedIn(env.GMOD_ALLOW_SIGN_IN_TOKEN)) return false;
  try {
    return /^\s*GMOD_ALLOW_SIGN_IN_TOKEN:\s*["']?(true|1|yes)["']?\s*$/im.test(readFileSync(join(root, '.gitlab-ci.yml'), 'utf8'));
  } catch { return false; }
}

// The key agents run on: '' (no agents) for a sign-in token without the opt-in.
export function agentKeyFrom(key, allowSignIn, log = console.log) {
  if (!isSignInToken(key)) return key || '';
  if (allowSignIn) return String(key).trim();
  log(`gmod: ${SIGN_IN_TOKEN}; no agents run`);
  return '';
}

// The agent's environment: an API key as ANTHROPIC_API_KEY, a sign-in token as
// CLAUDE_CODE_OAUTH_TOKEN with no API key beside it (Claude Code would prefer
// the API key, and CI may carry the reviewer's). { env, note } or { refused }.
export function agentEnv(key, base, { allowSignIn = false } = {}) {
  const env = { ...base };
  if (isSignInToken(key)) {
    if (!allowSignIn) return { refused: SIGN_IN_TOKEN };
    delete env.ANTHROPIC_API_KEY;
    return { env: { ...env, CLAUDE_CODE_OAUTH_TOKEN: String(key).trim() }, note: SIGN_IN_RUN };
  }
  delete env.CLAUDE_CODE_OAUTH_TOKEN;
  return { env: { ...env, ...agentAuth(key) } };
}

// Ready jobs no agent should skip: not stuck (an open "gmod stuck" issue
// keeps agents off a job until a person closes it).
export function readyJobs(root, plan, stuck = new Set()) {
  return core.states(root, plan, { sync: true }).filter(j => j.state === 'ready' && !stuck.has(j.id));
}
// An agent's claims with no pull request open after GMOD_AGENT_STALE_MINUTES
// (60): its pull request was closed, or its run died. Long enough that a
// running agent, which opens its pull request only at the end, isn't one.
export function staleAgentClaims(root, openBranches, minutes = Number(process.env.GMOD_AGENT_STALE_MINUTES || 60)) {
  return Object.entries(core.claims(root))
    .filter(([id, c]) => c.by === AGENT.email && !openBranches.has(`gmod/${id}`) && Date.now() - Date.parse(c.at) > minutes * 60_000)
    .map(([id]) => id);
}

export const agentClaims = root => Object.entries(core.claims(root)).filter(([, c]) => c.by === AGENT.email).map(([id]) => id);

// Install Claude Code and run one agent in root. { ok, said, claimed: [jobs it took] }.
export function runAgent({ root, home, key, version = 'latest', turns = '60', env = {}, prompt = PROMPT, allowSignIn = false, spawn = spawnSync }) {
  // A CI container runs as root: say it's a throwaway sandbox.
  const auth = agentEnv(key, { ...process.env, ...env, IS_SANDBOX: '1' }, { allowSignIn });
  if (auth.refused) return { ok: false, said: auth.refused, claimed: [] };
  if (auth.note) console.log(auth.note);
  core.git(['config', 'user.name', AGENT.name], { cwd: root });
  core.git(['config', 'user.email', AGENT.email], { cwd: root });
  const before = new Set(agentClaims(root));
  const install = spawn('npm', ['install', '-g', '--no-audit', '--no-fund', `@anthropic-ai/claude-code@${version}`], { stdio: 'inherit' });
  if (install.status !== 0) return { ok: false, said: "Claude Code wouldn't install", claimed: [] };
  const r = spawn('claude', ['-p', prompt, '--plugin-dir', home, '--permission-mode', 'bypassPermissions', '--max-turns', String(turns)], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8',
    env: auth.env,
  });
  const said = (r.stdout || '').trim();
  console.log(said);
  core.syncClaims(root);
  return { ok: r.status === 0, said, claimed: agentClaims(root).filter(id => !before.has(id)), head: core.git(['rev-parse', 'HEAD'], { cwd: root, allow: true }).out };
}

export function stuckBody(job, said, runUrl) {
  return `An agent in CI took ${job} and couldn't finish it.\n\nWhat it said:\n\n> ${said.split('\n').slice(-6).join('\n> ') || '(nothing)'}\n\nRun: ${runUrl}\n\nNo agent takes ${job} again while this issue is open. Close it to let one try again.`;
}

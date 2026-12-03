// gmod cards: what each signal and each phase shows a surface (Slack, Skiff,
// Linear), and exactly the actions a person may take on it, per ADR 0005.
// Computed from the status record on every read, never stored. Pure, and
// importing only signals, so the mod's hook can draw from it too.
//
//   { v, cards: [card] }
//   card   { v, id, kind: proposal|adr|request|stuck|moved|phase, rev, tone: needs-you|working|done|waiting,
//            title, summary, sections: [{ title?, lines: [line] }], links: [{ label, url }], actions: [action],
//            progress? }                                   (progress on phase cards)
//   line   { text, mark: done|working|red|waiting|ready|add|change|drop|criterion|null, job?, stage?, links? }
//   action { id, label, style: primary|danger|null, confirm?: { title, text },
//            input?: { kind: note|option, label, required, options? },
//            decide?: { signal, action, rev } | run?: '<command>' }
//
// Text is plain words: no Markdown, no Slack, no terminal escapes. A surface
// translates cards to its own widgets and sends every decide action to
// gmod decide <signal> <action> --rev <rev> [--note <input>].
import { signalsFrom } from './signals.mjs';

export const CARDS_VERSION = 1;

const STAGE = { 1: 'claimed', 2: 'red', 3: 'green', 4: 'committed', 5: 'pull request open' };
const PHASE_TONE = { done: 'done', active: 'working', ready: 'waiting', waiting: 'waiting' };

// A signal's action as a surface offers it: the pane's words.
function action(s, id, kindOf) {
  const decide = { signal: s.id, action: id, rev: s.rev ?? null };
  const what = { proposal: 'this plan change', adr: 'this decision' }[kindOf] ?? 'this';
  switch (id) {
    case 'approve':
      return { id, label: 'Approve', style: 'primary', confirm: { title: 'Approve this plan change?', text: 'The plan is committed as you decided it, and lands once its checks pass.' }, decide };
    case 'accept':
      return { id, label: 'Accept', style: 'primary', confirm: { title: 'Accept this decision?', text: 'It binds every job whose files it covers from now on.' }, decide };
    case 'reject':
      return { id, label: 'Reject', style: 'danger', confirm: { title: `Reject ${what}?`, text: 'It is dropped; nothing in the plan changes.' }, decide };
    case 'ask-changes':
      return { id, label: 'Ask for changes…', style: null, input: { kind: 'note', label: 'What should change?', required: true }, decide };
    case 'answer': {
      const r = s.request;
      const input = r?.options?.length
        ? { kind: 'option', label: r.question, required: true, options: r.options }
        : { kind: 'note', label: r?.question ?? 'Your answer', required: true };
      return { id, label: 'Answer…', style: null, input, decide };
    }
    case 'rebrief':
      return { id, label: 'New brief…', style: null, input: { kind: 'note', label: 'The job\'s new brief', required: true }, decide };
    case 'resolve':
      return { id, label: 'Set aside', style: null, decide };
    case 'open':
      return { id, label: 'Open', style: null, run: `cd into ${s.cause.stuck}'s worktree, then gmod check` };
    case 'rebase':
      return { id, label: 'Rebase', style: null, run: `git rebase origin/main on gmod/${s.cause.moved}, then gmod check` };
    default:
      return { id, label: id, style: null, decide };
  }
}

const line = (text, mark = null, more = {}) => ({ text, mark, ...more });

function proposalSections(p) {
  const d = p.diff ?? {};
  const added = d.added ?? [], changed = d.changed ?? [], dropped = d.dropped ?? [];
  const ph = d.phases ?? { added: [], changed: [], dropped: [] };
  const jobLines = j => [line(`${j.id}: ${j.goal}`, 'add', { job: j.id }), ...(j.criteria ?? []).map(c => line(c, 'criterion'))];
  const changedLine = j => line(`${j.id}: ${j.goal}`, 'change', { job: j.id, fields: j.fields ?? [] });
  const placed = new Set();
  const under = id => {
    const out = [];
    for (const j of added.filter(x => x.phase === id)) { placed.add(j.id); out.push(...jobLines(j)); }
    for (const j of changed.filter(x => x.phase === id)) { placed.add(j.id); out.push(changedLine(j)); }
    return out;
  };
  const sections = [];
  for (const x of ph.added ?? []) sections.push({ title: `+ phase ${x.title ?? x.id}`, lines: [line(x.outcome ?? ''), ...under(x.id)] });
  for (const x of ph.changed ?? []) sections.push({ title: `~ phase ${x.title ?? x.id}`, lines: [line(x.outcome ?? ''), ...under(x.id)] });
  for (const x of ph.dropped ?? []) sections.push({ title: `− phase ${x.title ?? x.id}`, lines: [line(x.reason || x.outcome || '', 'drop')] });
  const rest = [...added.filter(j => !placed.has(j.id)).flatMap(jobLines), ...changed.filter(j => !placed.has(j.id)).map(changedLine)];
  if (rest.length) sections.push({ title: 'Jobs', lines: rest });
  if (dropped.length) sections.push({ title: 'Dropped', lines: dropped.map(j => line(`${j.id}: ${j.goal}`, 'drop', { job: j.id, ...(j.reason ? { reason: j.reason } : {}) })) });
  if (p.assumptions?.length) sections.push({ title: 'Assumptions', lines: p.assumptions.map(a => line(a)) });
  if (p.asks?.length) sections.push({ title: 'Asked to change', lines: p.asks.map(a => line(`${a.note} (${a.by})`)) });
  if (p.warnings?.length) sections.push({ title: 'Warnings', lines: p.warnings.map(w => line(w, 'red')) });
  return sections;
}

function signalCard(s, status) {
  const c = s.cause;
  const kind = 'proposal' in c ? 'proposal' : 'adr' in c ? 'adr' : 'request' in c ? 'request' : 'stuck' in c ? 'stuck' : 'moved';
  if (kind === 'request') s = { ...s, request: (status.requests ?? []).find(r => r.id === c.request) };
  let title = s.question, summary = s.detail ?? null, sections = [];
  if (kind === 'proposal') {
    const p = status.proposal;
    title = 'Plan change waiting for you';
    summary = p.headline || p.summary || null;
    sections = proposalSections(p);
    if (p.headline && p.summary) sections.unshift({ lines: [line(p.summary)] });
  } else if (kind === 'adr') {
    const d = (status.adrDrafts ?? []).find(x => x.draft === c.adr) ?? {};
    summary = d.decision ?? summary;
    if (d.context) sections.push({ title: 'Context', lines: [line(d.context)] });
    if (d.rules?.length) sections.push({ title: 'Rules', lines: d.rules.map(r => line(`${r.level}: ${r.text}`)) });
    sections.push({ title: 'Scope', lines: [line(d.scope?.length ? d.scope.join(', ') : 'the whole repository')] });
  } else if (kind === 'request') {
    summary = null;
    if (s.request?.options?.length) sections.push({ title: 'Options', lines: s.request.options.map(o => line(o)) });
  } else {
    const failing = (s.detail ?? '').split('\n').filter(Boolean).map(t => line(t.replace(/^✗ /, ''), 'red'));
    summary = null;
    if (failing.length) sections.push({ title: 'Failing', lines: failing });
  }
  const out = { v: CARDS_VERSION, id: s.id, kind, rev: s.rev ?? null, tone: 'needs-you', title, summary, sections, links: [], actions: s.actions.map(a => action(s, a, kind)) };
  if (s.at) out.at = s.at;
  return out;
}

// Where a forge shows a job's branch, its pull requests, and a commit.
function forgeLinks(forge) {
  if (!forge?.web || !forge.owner || !forge.repo) return null;
  const base = `${forge.web.replace(/\/$/, '')}/${forge.owner}/${forge.repo}`;
  switch (forge.kind) {
    case 'github': return {
      branch: j => ({ label: 'branch', url: `${base}/tree/gmod/${j}` }),
      prs: j => ({ label: 'pull requests', url: `${base}/pulls?q=is%3Apr+head%3Agmod%2F${j}` }),
      commit: sha => ({ label: 'commit', url: `${base}/commit/${sha}` }),
    };
    case 'gitlab': return {
      branch: j => ({ label: 'branch', url: `${base}/-/tree/gmod/${j}` }),
      prs: j => ({ label: 'merge requests', url: `${base}/-/merge_requests?source_branch=gmod%2F${j}&state=all` }),
      commit: sha => ({ label: 'commit', url: `${base}/-/commit/${sha}` }),
    };
    case 'gitea': return {
      branch: j => ({ label: 'branch', url: `${base}/src/branch/gmod/${j}` }),
      prs: j => ({ label: 'pull requests', url: `${base}/pulls?state=all&q=${j}` }),
      commit: sha => ({ label: 'commit', url: `${base}/commit/${sha}` }),
    };
    default: return null;
  }
}

function jobLine(j, links, landedAt) {
  let mark, stage;
  if (j.state === 'done') { mark = 'done'; stage = 'landed'; }
  else if (j.state === 'claimed') { mark = j.stalled ? 'red' : 'working'; stage = STAGE[j.stage] ?? 'claimed'; }
  else if (j.state === 'waiting') { mark = 'waiting'; stage = j.waiting?.length ? `after ${j.waiting.join(', ')}` : 'waiting'; }
  else { mark = 'ready'; stage = 'ready'; }
  const out = [];
  if (links) {
    if (j.state === 'done') { const sha = landedAt.get(j.id); if (sha) out.push(links.commit(sha)); }
    else if (j.state === 'claimed') out.push(links.branch(j.id), links.prs(j.id));
  }
  const l = line(`${j.id}: ${j.goal}`, mark, { job: j.id, stage, links: out });
  if (j.where && j.where !== 'here') l.where = j.where;
  return l;
}

function phaseCard({ id, title, summary, tone, jobs }, links, landedAt) {
  return {
    v: CARDS_VERSION, id, kind: 'phase', rev: null, tone, title, summary,
    progress: { done: jobs.filter(j => j.state === 'done').length, total: jobs.length },
    sections: [{ lines: jobs.map(j => jobLine(j, links, landedAt)) }],
    links: [], actions: [],
  };
}

/** The cards for a status record: what needs a person, in signals order, then each phase. */
export function cardsFrom(status, { project, forge = null, activity = [] } = {}) {
  if (!status) return { v: CARDS_VERSION, cards: [] };
  const cards = signalsFrom(status, { project }).map(s => signalCard(s, status));
  const links = forgeLinks(forge);
  const landedAt = new Map();
  for (const a of activity ?? []) {
    const job = a.kind === 'landed' ? /^(\S+) landed$/.exec(a.title ?? '')?.[1] : null;
    const sha = (a.evidence ?? []).find(e => e.startsWith('commit/'))?.slice(7);
    if (job && sha && !landedAt.has(job)) landedAt.set(job, sha);
  }
  const jobs = status.jobs ?? [];
  const phases = status.phases ?? [];
  for (const ph of phases) {
    cards.push(phaseCard({ id: `phase:${ph.id}`, title: ph.title ?? ph.id, summary: ph.outcome ?? null, tone: PHASE_TONE[ph.state] ?? 'waiting', jobs: jobs.filter(j => j.phase === ph.id) }, links, landedAt));
  }
  const loose = jobs.filter(j => !j.phase || !phases.some(p => p.id === j.phase));
  if (loose.length) {
    const done = loose.every(j => j.state === 'done');
    cards.push(phaseCard({ id: 'jobs', title: 'Jobs', summary: null, tone: done ? 'done' : loose.some(j => j.state === 'claimed') ? 'working' : 'waiting', jobs: loose }, links, landedAt));
  }
  return { v: CARDS_VERSION, cards };
}

// lib/cards.mjs: what each signal and phase shows a surface, and exactly the actions a person may
// take on it (ADR 0005). Pure: a status record in, cards out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardsFrom, CARDS_VERSION } from '../lib/cards.mjs';
import { signalsFrom } from '../lib/signals.mjs';

const job = (id, over = {}) => ({
  id, goal: `Goal of ${id}`, state: 'ready', stage: 0, stalled: false, ran: null, tests: 'none', where: null,
  waiting: [], after: [], phase: 'p1', moved: null, criteria: [{ text: `${id} works`, pass: null }], files: [`src/${id}.mjs`], adrs: [], journal: [],
  ...over,
});

const PROPOSAL = {
  by: 'owner@x.io', at: '2026-12-02T10:00:00.000Z', rev: 'rev111111111', asks: [{ by: 'owner@x.io', via: 'cli', at: 't', note: 'smaller jobs' }],
  summary: 'add phase p9; add new-job; change old-job; drop gone-job', headline: 'Make it better', assumptions: ['TOTP only', 'No HOTP'],
  diff: {
    added: [{ id: 'new-job', goal: 'Do the new thing', phase: 'p9', after: [], criteria: ['the new thing happens', 'and nothing else'], files: 1, tests: 1, paths: ['src/new.mjs'] },
      { id: 'loose-job', goal: 'Loose one', phase: 'p1', after: ['new-job'], criteria: ['loose works'], files: 1, tests: 0, paths: ['src/l.mjs'] }],
    changed: [{ id: 'old-job', goal: 'Old thing', phase: 'p1', after: [], criteria: ['old works'], files: 1, tests: 0, paths: [], fields: ['goal', 'files'], changes: [] }],
    dropped: [{ id: 'gone-job', goal: 'Gone', reason: 'not needed' }],
    checks: ['new'],
    phases: { added: [{ id: 'p9', title: 'Phase nine', outcome: 'Nine is true.', after: ['p1'] }], changed: [{ id: 'p1', title: 'Phase one', outcome: 'One is truer.', after: [], fields: ['outcome'], changes: [] }], dropped: [] },
  },
  order: [], warnings: [], ready: true, stale: false,
};

function status(over = {}) {
  return {
    governed: true,
    phases: [
      { id: 'p1', title: 'Phase one', outcome: 'One is true.', after: [], waiting: [], state: 'active', jobs: ['shipped', 'busy', 'stuck', 'moved', 'later', 'free'], done: 1, total: 6, moving: 3, stalled: true },
      { id: 'p2', title: 'Phase two', outcome: 'Two is true.', after: ['p1'], waiting: ['p1'], state: 'waiting', jobs: ['next'], done: 0, total: 1, moving: 0, stalled: false },
    ],
    requests: [{ id: 'req1', job: 'busy', question: 'Which crate?', options: ['keep-crypto', 'keep-vault'], at: 't1' }],
    resolved: {},
    adrDrafts: [{ draft: 'use-sqlite', title: 'Use SQLite', context: 'Files got slow.', decision: 'Store items in SQLite.', scope: ['src/db/**'], rules: [{ level: 'must', text: 'never edit a landed migration' }], by: 'owner@x.io' }],
    proposal: PROPOSAL,
    jobs: [
      job('shipped', { state: 'done', stage: 6, tests: 'green' }),
      job('busy', { state: 'claimed', stage: 5, where: 'elsewhere', by: 'agent@x' }),
      job('stuck', { state: 'claimed', stage: 2, stalled: true, where: 'agent 1', criteria: [{ text: 'stuck works', pass: false }], journal: [{ by: 'check', at: 't2', text: 'red' }] }),
      job('moved', { state: 'claimed', stage: 3, moved: { level: 'conflicts', behind: 2, landed: ['shipped'], changed: [], touched: [], conflicts: ['src/a.mjs'], failing: [] } }),
      job('later', { state: 'waiting', waiting: ['busy', 'stuck'] }),
      job('free'),
      job('next', { state: 'waiting', phase: 'p2', waiting: ['free'] }),
    ],
    ...over,
  };
}

const ACTIVITY = [{ id: 'landed-abc', kind: 'landed', title: 'shipped landed', detail: 'shipped: it ships', at: 't', evidence: ['commit/abc1234'] }];
const GITHUB = { kind: 'github', web: 'https://github.com', owner: 'o', repo: 'r' };

test('each signal kind becomes one card whose actions are exactly the signal\'s, with label, style, confirm or input, and decide arguments', () => {
  const st = status();
  const signals = signalsFrom(st, { project: 'r' });
  const out = cardsFrom(st, { project: 'r' });
  assert.equal(out.v, CARDS_VERSION);
  const needs = out.cards.filter(c => c.kind !== 'phase');
  assert.deepEqual(needs.map(c => c.kind), ['proposal', 'adr', 'request', 'stuck', 'moved']);
  needs.forEach((c, i) => {
    const s = signals[i];
    assert.equal(c.id, s.id);
    assert.equal(c.rev ?? null, s.rev ?? null);
    assert.equal(c.tone, 'needs-you');
    assert.deepEqual(c.actions.map(a => a.id), s.actions, `${c.kind} offers exactly its signal's actions`);
    for (const a of c.actions) {
      assert.equal(typeof a.label, 'string');
      assert.ok(a.label.length > 0);
      assert.ok([null, 'primary', 'danger'].includes(a.style ?? null));
      if (['open', 'rebase'].includes(a.id)) {
        assert.equal(a.decide, undefined, `${a.id} is advice, not a decision`);
        assert.match(a.run, /\S/);
      } else {
        assert.deepEqual(a.decide, { signal: s.id, action: a.id, rev: s.rev ?? null });
      }
    }
  });
  const act = (kind, id) => needs.find(c => c.kind === kind).actions.find(a => a.id === id);
  assert.deepEqual([act('proposal', 'approve').label, act('proposal', 'approve').style], ['Approve', 'primary']);
  assert.ok(act('proposal', 'approve').confirm.title && act('proposal', 'approve').confirm.text);
  assert.deepEqual([act('proposal', 'reject').label, act('proposal', 'reject').style], ['Reject', 'danger']);
  assert.ok(act('proposal', 'reject').confirm);
  assert.deepEqual(act('proposal', 'ask-changes').input, { kind: 'note', label: 'What should change?', required: true });
  assert.equal(act('proposal', 'ask-changes').label, 'Ask for changes…');
  assert.ok(act('adr', 'accept').confirm);
  assert.equal(act('adr', 'accept').style, 'primary');
  assert.deepEqual(act('request', 'answer').input, { kind: 'option', label: 'Which crate?', required: true, options: ['keep-crypto', 'keep-vault'] });
  assert.equal(act('request', 'answer').label, 'Answer…');
  assert.equal(act('request', 'resolve').label, 'Set aside');
  assert.equal(act('stuck', 'rebrief').input.kind, 'note');
  assert.equal(act('stuck', 'rebrief').label, 'New brief…');
  assert.match(act('stuck', 'open').run, /gmod check/);
  assert.match(act('moved', 'rebase').run, /rebase/);

  // a request without options asks for words
  const plain = cardsFrom(status({ requests: [{ id: 'req2', job: 'busy', question: 'Why?', at: 't' }] })).cards.find(c => c.kind === 'request');
  assert.deepEqual(plain.actions.find(a => a.id === 'answer').input, { kind: 'note', label: 'Why?', required: true });
});

test('a proposal card shows its new and changed phases, jobs, criteria and assumptions, and no approve while not ready', () => {
  const card = cardsFrom(status()).cards[0];
  assert.equal(card.kind, 'proposal');
  assert.equal(card.title, 'Plan change waiting for you');
  assert.equal(card.summary, 'Make it better');
  const titles = card.sections.map(s => s.title);
  assert.ok(titles.includes('+ phase Phase nine'));
  assert.ok(titles.includes('~ phase Phase one'));
  assert.ok(titles.includes('Assumptions'));
  const lines = card.sections.flatMap(s => s.lines);
  const line = text => lines.find(l => l.text === text);
  assert.equal(line('new-job: Do the new thing').mark, 'add');
  assert.equal(line('the new thing happens').mark, 'criterion');
  assert.equal(line('and nothing else').mark, 'criterion');
  assert.equal(line('loose-job: Loose one').mark, 'add');
  assert.equal(line('old-job: Old thing').mark, 'change');
  assert.equal(line('gone-job: Gone').mark, 'drop');
  assert.ok(line('Nine is true.'));
  assert.ok(line('One is truer.'));
  assert.ok(line('TOTP only') && line('No HOTP'));
  assert.ok(lines.some(l => l.text.includes('smaller jobs')), 'what a person asked shows');
  // the new job sits under its new phase
  const nine = card.sections.find(s => s.title === '+ phase Phase nine');
  assert.ok(nine.lines.some(l => l.text === 'new-job: Do the new thing'));

  const notReady = cardsFrom(status({ proposal: { ...PROPOSAL, ready: false, warnings: ['not ready to approve: phase p9 has no jobs'] } })).cards[0];
  assert.deepEqual(notReady.actions.map(a => a.id), ['ask-changes', 'reject']);
  assert.ok(notReady.sections.flatMap(s => s.lines).some(l => /not ready to approve/.test(l.text) && l.mark === 'red'));
});

test('a phase card lists its jobs with their stage in words, and a forge links branches, pull requests and landed commits', () => {
  const phases = cardsFrom(status(), { forge: GITHUB, activity: ACTIVITY }).cards.filter(c => c.kind === 'phase');
  assert.deepEqual(phases.map(c => [c.id, c.title, c.tone]), [['phase:p1', 'Phase one', 'working'], ['phase:p2', 'Phase two', 'waiting']]);
  assert.deepEqual(phases[0].progress, { done: 1, total: 6 });
  assert.equal(phases[0].summary, 'One is true.');
  assert.deepEqual(phases[0].actions, []);
  const lines = phases[0].sections.flatMap(s => s.lines);
  const of = id => lines.find(l => l.job === id);
  assert.deepEqual([of('shipped').mark, of('shipped').stage], ['done', 'landed']);
  assert.deepEqual([of('busy').mark, of('busy').stage], ['working', 'pull request open']);
  assert.deepEqual([of('stuck').mark, of('stuck').stage], ['red', 'red']);
  assert.deepEqual([of('moved').mark, of('moved').stage], ['working', 'green']);
  assert.deepEqual([of('later').mark, of('later').stage], ['waiting', 'after busy, stuck']);
  assert.deepEqual([of('free').mark, of('free').stage], ['ready', 'ready']);
  assert.equal(of('busy').text, 'busy: Goal of busy');

  assert.deepEqual(of('busy').links, [
    { label: 'branch', url: 'https://github.com/o/r/tree/gmod/busy' },
    { label: 'pull requests', url: 'https://github.com/o/r/pulls?q=is%3Apr+head%3Agmod%2Fbusy' },
  ]);
  assert.deepEqual(of('shipped').links, [{ label: 'commit', url: 'https://github.com/o/r/commit/abc1234' }]);
  assert.deepEqual(of('free').links, [], 'nothing pushed yet: nothing to link');
  assert.equal(lines.find(l => l.job === 'stuck').links[0].url, 'https://github.com/o/r/tree/gmod/stuck');

  const gitlab = cardsFrom(status(), { forge: { kind: 'gitlab', web: 'https://gitlab.com', owner: 'g', repo: 'r' }, activity: ACTIVITY }).cards.find(c => c.id === 'phase:p1');
  const gl = id => gitlab.sections.flatMap(s => s.lines).find(l => l.job === id).links;
  assert.deepEqual(gl('busy'), [
    { label: 'branch', url: 'https://gitlab.com/g/r/-/tree/gmod/busy' },
    { label: 'merge requests', url: 'https://gitlab.com/g/r/-/merge_requests?source_branch=gmod%2Fbusy&state=all' },
  ]);
  assert.deepEqual(gl('shipped'), [{ label: 'commit', url: 'https://gitlab.com/g/r/-/commit/abc1234' }]);

  const gitea = cardsFrom(status(), { forge: { kind: 'gitea', web: 'https://git.x.io', owner: 'o', repo: 'r' }, activity: ACTIVITY }).cards.find(c => c.id === 'phase:p1');
  const gt = id => gitea.sections.flatMap(s => s.lines).find(l => l.job === id).links;
  assert.deepEqual(gt('busy'), [
    { label: 'branch', url: 'https://git.x.io/o/r/src/branch/gmod/busy' },
    { label: 'pull requests', url: 'https://git.x.io/o/r/pulls?state=all&q=busy' },
  ]);
  assert.deepEqual(gt('shipped'), [{ label: 'commit', url: 'https://git.x.io/o/r/commit/abc1234' }]);

  const bare = cardsFrom(status(), { activity: ACTIVITY }).cards.filter(c => c.kind === 'phase');
  assert.ok(bare.every(c => c.sections.flatMap(s => s.lines).every(l => l.links.length === 0) && c.links.length === 0), 'no forge, no links');
});

test('jobs outside any phase get one card, and an empty plan has no phase cards', () => {
  const loose = cardsFrom({ governed: true, phases: [], jobs: [job('a', { phase: null }), job('b', { phase: null, state: 'done', stage: 6 })], requests: [], adrDrafts: [], proposal: null, resolved: {} }).cards;
  assert.deepEqual(loose.map(c => [c.id, c.kind, c.title]), [['jobs', 'phase', 'Jobs']]);
  assert.deepEqual(loose[0].progress, { done: 1, total: 2 });
  assert.deepEqual(cardsFrom({ governed: true, phases: [], jobs: [], requests: [], adrDrafts: [], proposal: null, resolved: {} }).cards, []);
  assert.deepEqual(cardsFrom(null).cards, []);
});

test('cards stay surface-neutral: no Slack or Markdown markup in any text', () => {
  const all = JSON.stringify(cardsFrom(status(), { forge: GITHUB, activity: ACTIVITY }));
  assert.doesNotMatch(all, /\*\w|`|<http|\\u001b|:large_|mrkdwn/);
});

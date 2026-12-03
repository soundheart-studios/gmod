# Changelog

What each gmod release changes for you, with the details underneath.

## 1.11.1 — 2026-12-03

Fixes for rough edges found running a real plan end to end with agents in CI and decisions from Slack. Nothing changes in the protocol.

- **`gmod-override` takes effect when it is added.** Workflows written by `gmod setup` for GitHub trigger on `labeled`, the action reads a pull request's labels as GitHub has them now (not the event's copy), and a head whose gate passed and whose review failed is checked again when it carries the label, rather than skipped as already checked. An override never stands in for a failed gate. Existing repositories get the trigger with their next workflow update. (#132)
- **A refused push says it was refused.** When origin refuses a push of gmod's shared refs (no write access, a protected ref, a hook), approve, reject, ask-changes, drafts and ADR decisions say "origin refused the push of <ref>: <git's reason>" and leave everything as it was, instead of "the proposal changed a moment ago". A real race still reads as changed. (#133)
- **A red counts only on the same tests as the green.** Each check records a hash of the job's test files; a red that ran on other tests (say, a test edited to fail and then put back) no longer lets the job commit. Jobs without test files keep the old rule. The gate's own proof is unchanged. (#134)

## 1.11.0 — 2026-12-03

Surfaces can draw gmod without guessing: `gmod cards` hands every surface (Slack, Skiff, Linear) what needs a person and how each phase stands, as cards with exactly the actions a person may take, and the links to act on them. The rule that surfaces draw cards and act only through `gmod decide` is [ADR 0005](docs/adr/0005-surfaces-draw-gmod-s-cards-and-act-only-through-gmod-decide.md). The protocol is still v1: one command was added.

### Cards for surfaces

- **`gmod cards [--json]`** prints a card for each signal (a plan change, an ADR draft, an agent's request, a red job, a job main moved under), then one per phase. Each card has a title, its lines, a tone, and its actions: label, style, a confirm for approve, reject and accept, an input for answers and notes, and the `gmod decide` arguments (signal, action, rev) it takes. Advice such as open and rebase comes as the command to run. (#127, #128)
- **Links to the forge.** A claimed job links its branch and pull requests, a landed job its commit, on GitHub, GitLab and Gitea; a local origin gets none. (#127)
- **Plain words.** Card text has no Markdown, Slack markup or terminal escapes, so each surface styles it its own way. The shapes are in [docs/surfaces.md](docs/surfaces.md#9-gmod-cards). (#128)

## 1.10.0 — 2026-12-02

Agents in CI can run on a Claude sign-in token (`claude setup-token`) when a repository chooses to, in its committed CI configuration. Without that choice nothing changes: the token is refused as before. The decision and its rules are [ADR 0004](docs/adr/0004-agents-run-on-a-sign-in-token-only-by-a-repository-s-committ.md). The protocol is still v1: only an input and a flag were added.

### Agents on a subscription

- **`allow-sign-in-token: true` on the gmod action** (GitHub and Gitea) lets agents run on a sign-in token given as `agent-key`. On GitLab it's `GMOD_ALLOW_SIGN_IN_TOKEN: "true"` under `variables:` in the committed `.gitlab-ci.yml`; a project variable alone doesn't count. (#120)
- **The token reaches Claude Code as `CLAUDE_CODE_OAUTH_TOKEN`**, with no `ANTHROPIC_API_KEY` beside it, even when CI carries the reviewer's key. Every run on one says so in its log. (#120)
- **`gmod ci secret GMOD_AGENT_KEY --allow-sign-in-token`** stores a sign-in token; without the flag it's still refused. (#120)
- **Know the trade-off:** such agents share that person's usage limits and account, and what each run costs can't be counted. [docs/agents.md](docs/agents.md#on-a-claude-sign-in-token-instead) says how to turn it on. (#120)

## 1.9.0 — 2026-11-16

gmod works in OpenAI's Codex as well as in Claude Code: the agent claims a job, stays in its files, proves it red then green and commits, under the same rules and in the same words. Codex has no pane, so you see the plan as text with `gmod board` and decide in a terminal of your own with `gmod watch` or `gmod decide`. How to install it and trust the hooks is in [docs/codex.md](docs/codex.md). The protocol is still v1: only fields and commands were added.

### gmod in Codex

- **A Codex plugin in `codex/`,** with gmod's MCP tools, its hooks and four skills that name only the tools Codex has. Add the marketplace and the plugin with `codex plugin marketplace add soundheart-studios/gmod` and `codex plugin add gmod@gmod`, then trust the hooks in `/hooks`. It runs the `gmod` CLI from your `PATH`. (#105)
- **`gmod mcp` serves the agent's tools over MCP (stdio)** to any host, under the same names as the mod's: claim, check, commit, status, next, note, ask, the proposal tools and `adr_propose`. Each call runs the same `gmod` command, and a refusal comes back as an error with gmod's reason. A tool that drafts a plan change or a decision ends its result with the card, so the agent can show it to you. (#104)
- **`gmod hook codex` refuses in Codex what the mod refuses in Claude Code.** On `Bash` it applies the same shell rules and the commit gate; on `apply_patch` it refuses a patch that adds, changes, deletes or moves a file outside the claimed job, or touches the plan. If the hook itself fails, the tool call is blocked, not let through. (#106)
- **Codex agents are told the routine and the news.** At `SessionStart` the agent hears gmod's routine, the job it holds with its files, criteria and binding ADR rules (or the next ready one); a subagent hears how to work in its own worktree; and after a tool call it hears, once, that main moved or that you answered its request. Only in a governed repository. (#108)
- **Codex runs gmod's tools without asking each time:** `codex/mcp.json` approves the gmod server's tools by default, since they enforce their own rules and none decides anything for you. The Codex work skill stops a job on a refusal from gmod, its hooks or the sandbox. (#109)
- **[docs/codex.md](docs/codex.md)** covers installing, trusting the hooks, what the hooks do, what's the same as in Claude Code and what differs, and running Codex headless. `gmod capabilities` lists what the Codex hooks enforce and the `board` command. (#113)

### The plan as text, decisions in any terminal

- **`gmod board` prints the plan as plain text:** progress, what needs you with each signal's id, and every phase and job with a row of step marks, fitted to the terminal's width, then any waiting proposal or decision card with the exact `gmod decide` commands for it. (#103)
- **`gmod watch` is a live plan view in any terminal.** Move over phases, jobs and signals, open one, and approve, ask for changes or reject from there. It decides only through `gmod decide`, recorded as `Decided-Via: watch` with the revision you saw on screen, so a proposal that changed since is refused, and it refuses under an agent's environment. Without a terminal it prints the board once. (#114)

### Host-neutral core

- **The rules live in `lib/`, and hosts are adapters** ([ADR 0003](docs/adr/0003-hosts-are-adapters-the-rules-live-in-lib.md)). The shell rules moved to `lib/shell.mjs` and are tested under plain node in CI, the text rendering is `lib/render.mjs`, and the routine both hosts give their agents is `lib/routine.mjs`. Claude Code's mod behaves as before. (#101, #102, #103, #108)

### Fixes

- **`gmod commit` without a forge says the branch is ready.** When origin is a local path, not a forge gmod knows, it commits, pushes and exits 0 saying no pull request was opened, instead of failing after the push. (#110)
- **Files a shell command writes outside the job are noticed.** After a shell command changes or creates a file outside the claimed job's files, tests and journal, the agent is told which, and how to put it back, once per set, in Codex and Claude Code. (#111)
- **Starting a repository, and working in another one, is no longer blocked.** The commit gate allows the first commit of a repository with no commits yet, and still refuses an unclaimed commit after that. A shell write to a `.gmod/plan.json` is judged by the repository the path is in: refused where a plan is committed, allowed where there is none. (#112)

## 1.8.1 — 2026-11-09

An agent's status tool costs about a tenth of what it did.

- **`mcp__gmod__status` returns `gmod status --brief`:** the claimed job in full (its files, criteria, brief and ADRs), the open jobs and their stages, done jobs by id only, and each ADR they cite listed once by id and title. Before, every job carried the full text of every ADR covering it and its journal, so on a long plan the tool returned ~200 KB (~22k tokens); on gmod's own plan it's now ~7.5 KB. The pane, `gmod state` and apps like Skiff still read the full `gmod status`, which is unchanged. (#96)

## 1.8.0 — 2026-11-09

Agents can ask you a question and get your answer back, you can set a stuck job aside or give it a new brief in one step, and an app like Skiff can set a repository up and check it with one call each. Everything works from the pane and the CLI too, and the protocol is still v1: only fields and commands were added. What each surface can rely on is in [docs/surfaces.md](docs/surfaces.md).

### Agents ask, you answer

- **An agent asks you about its job with `mcp__gmod__ask`, or `gmod ask <question> [--options '<json list>']`.** The question shows under Needs you in the pane, in `gmod signals` and in Skiff, the same on every clone (it lives at `refs/gmod/requests/<id>`). (#86)
- **You answer with `/gmod answer <id> <answer>` in the pane, or `gmod decide <id> answer --note <text>`,** or close it without an answer with `resolve`. When the agent gave options, the answer is one of them. Only a person answers. (#86, #87)
- **The agent hears your answer on its next step,** once. The answer stays readable with `gmod requests --all` (who answered and when) until the job is done, so a fresh agent on the job can read it too. (#86, #87)

### Stuck jobs

- **Set a red job's alert aside with `resolve`:** you fixed it by hand, or you know. It stays hidden on every clone until the job is red again on a new run, or main moves under it again. (#88)
- **Give a stuck job a new brief with `gmod decide <id> rebrief --note <brief>`.** It's your decision, committed on its own like an approve, with no proposal, and the job's claim is let go so the next worker starts from the new brief. It's refused for a job already done, and while a pending proposal changes the same job; the refusal says which proposal. (#89)

### Set up and check, as JSON

- **`gmod setup --json` is one call from an app like Skiff.** It adds a starter plan when main has none, and prints each step (done, skipped or failed), its pull request, and what's left for you, such as a secret to add. `--managed` turns managed mode on too: in setup's own pull request on a new repository, as its own decision on a governed one. Like `gmod manage on`, only a person can: it's refused under an agent, and without a terminal it needs `--yes`. (#90)
- **`gmod doctor --json` says exactly what's set up:** the plan, managed mode, the workflow and its gmod pin, the runner, the reviewer, main's protection and the installed gmod, each ok, missing or differs, with a one-line fix. (#91)
- **Recorded outputs for apps** are in `test/fixtures/v1/`, and the tests fail when what gmod prints drifts from them. `gmod capabilities` lists `ask`, `requests`, `setup` and `doctor`. (#92)

## 1.7.2 — 2026-11-08

An approved plan change no longer comes back as a stale "no changes" card.

- **A proposal that has landed is gone everywhere.** Seen in Skiff after approving in the pane: the proposal came back, here and on origin, as the very draft just approved, and the pane showed "Plan change: no changes" with ".gmod/plan.json changed since this was drafted" until someone rejected it. A copy left behind was taken by the next sync for an edit made offline and pushed back. Now a proposal whose plan is already the plan (on disk, on main or on origin's main), drafted against an older one, has landed: sync deletes it here and on origin instead of pushing it, and the pane, `gmod proposal`, `gmod signals` and approve never show or act on it. A draft against the current plan is untouched. (#82)

## 1.7.1 — 2026-11-08

Fixes from using 1.7.0 for real: the hook stops refusing edits because of words in them, a Claude Code session that's behind says so, and a released job's branch no longer gets in the next claim's way.

- **The hook refuses commands, not text that mentions them.** An edit was refused when its new text mentioned gmod's shared refs next to a word like "push" or "tag", and a doc written through a quoted heredoc (`<<'EOF'`) was refused when it showed `gmod decide … approve` in backticks. Now only a real `git push`, `update-ref`, `tag`, `replace` or `branch -D` on those refs is refused, as are a real `gmod approve` or `decide`, also through `sh -c` or `eval`. An unquoted heredoc's `$(…)` and `sh <<EOF` still count, because they run. (#73)
- **Restart Claude Code after upgrading, and the pane now tells you to.** A session keeps the mod it started with, and that mod runs its own copy of gmod. After an upgrade the old pane said "there is no proposal to approve" while `gmod proposal` showed one. When the `gmod` on your PATH is newer than the mod, the pane shows `gmod X is installed: restart Claude Code to load it`, and any refusal from the mod adds the same line. The new [Upgrading](docs/setup.md#upgrading) steps end with the restart. (#77)
- **Releasing a job frees its branch.** `gmod release` on a clean worktree steps off `gmod/<job>`, and deletes the branch when it holds no commits beyond main, so the next claim, in any worktree, can switch to it. Committed or uncommitted work is left where it is. If the branch is still checked out in another worktree, `gmod claim` refuses, says which worktree, and how to free it, instead of carrying on from the wrong branch. (#76)
- **Decisions from the pane say so.** Approving or accepting in the pane, or with `/gmod approve` and `/gmod adr accept`, records `Decided-Via: pane` instead of `cli`. (#74)
- **For contributors: tests never sign commits.** `npm test` turns commit and tag signing off for the git it runs, so a global `commit.gpgsign` no longer makes random tests fail locally. (#75)

## 1.7.0 — 2026-11-08

Every app and tool that reads gmod (the pane, the CLI, CI, Skiff, Linear, other agents) now works from one contract: one stamp to watch, the same proposals, ADR drafts and red jobs on every clone, under the same ids, and one command to decide. It's all in [docs/surfaces.md](docs/surfaces.md), and the protocol is still v1: only fields and commands were added.

### One stamp to watch

- **`gmod stamp` prints one value that changes whenever anything gmod shows may have changed.** `state --json` and `signals --json` carry the same value as `stamp`. A counter in `.git/gmod/stamp` moves on every gmod write (proposals, ADR drafts, claims, check runs), so an app can watch that file; the value also covers `main` and `refs/gmod/*`, so a plain `git fetch` that brings a teammate's work moves it too. Reading never moves it. (#62)

### Shared with everyone, not just this clone (ADR 0002)

- **The plan proposal lives at `refs/gmod/proposal` and is pushed like claims.** Every clone sees the same draft. Two people editing at once both keep their edits: whoever loses the race reads again and applies theirs on top. Approving or rejecting takes it down everywhere, and refuses if it changed since you read it. Edits made offline are pushed on the next sync. (#63)
- **Each ADR draft lives at `refs/gmod/adr-drafts/<slug>`.** Drafts show on every clone, and accepting or rejecting one removes it everywhere. (#65)
- **A job's latest check result is published to `refs/gmod/runs/<job>`.** A job red on one machine is stuck, and gives its signal, everywhere; green there clears it. It's best effort (a check never fails because the push did) and only ever a signal: the CI gate proves every pull request again and never reads it. (#66)
- **Upgrading is automatic.** A 1.6 `proposal.json` or `adr-drafts.json` is moved into the refs the first time gmod reads it.

### The same signal, the same id, everywhere

- **A signal's id now holds on every clone and machine**, so a mute or a decision made in one place holds in all of them. Ids from 1.6 are unchanged. (#67)
- **The proposal's signal carries a `rev`:** a hash of what you see (the plan, its summary, its assumptions), new on every edit while the id stays. (#67)

### `gmod decide`: one way to decide, from any surface

- **`gmod decide <signal-id> <action>`** approves, asks for changes on or rejects a proposal, and accepts or rejects an ADR draft, by the signal's id. With `--rev` it refuses a proposal that changed since you saw it. Asking for changes leaves your note on the shared proposal for whoever drafts it. (#68)
- **Only a person decides.** `decide` refuses under gmod's agent identity or an agent's environment (Claude Code, Codex, pi, CI); in a terminal you type the signal's id back, and without one the app names itself with `--via`. Inside Claude Code the mod refuses it from an agent's shell, as it does `approve`. What it can't stop is in [the limits](docs/limits.md). (#68)
- **Every decision commit says who decided and how:** `Decided-By` and `Decided-Via` trailers on plan, ADR and managed-mode commits, including plain `gmod approve`. (#68)
- **`gmod proposal` brings the proposal up to date from origin first** (`--no-sync` to skip). (#68)

### Fixes

- **No empty plan proposals.** Describing one when none is pending is refused instead of leaving an empty draft behind, and approving one that changes nothing says "the proposal changes nothing: reject it" instead of failing with a raw git error. (#61)
- **A decision's pull request is titled by its own commit,** not by an earlier decision still waiting to land beneath it. (#60)

## 1.6.2 — 2026-11-08

`gmod manage on` and `gmod manage off` open their pull request again.

- **Switching managed mode lands by itself.** Before, `gmod manage on|off` committed and pushed the switch, then refused to open its pull request, asking for a job's commit that a switch never has. Now its pull request is titled by its commit (`managed: on`), like an approved plan, and the gate and review handle it as before. (#50)

## 1.6.1 — 2026-11-08

Reading gmod is much faster in a busy repository, and what it prints is unchanged.

- **`gmod state`, `signals` and `status` no longer slow down with leftover worktrees.** A worktree whose job has already landed on main isn't checked against main's history any more, and gmod asks git where its state lives once per read instead of once per worktree. On a repository with 22 leftover agent worktrees, `gmod state --json --no-sync` went from about 3.1s to 0.8s, and from 6.3s to 2.9s with the sync. Landed jobs still show where their worktree is. (#44)

## 1.6.0 — 2026-11-08

Apps like Skiff can now read gmod directly, and there's a managed mode they can use later, off unless a person turns it on.

### Other apps can read gmod

Three read-only commands print what gmod knows as JSON, in the v1 shape Skiff reads. Without `--json` they print the same in plain text; they bring claims and main up to date first, like `gmod status`, unless you pass `--no-sync`.

- **`gmod state --json` shows the plan and how far along it is:** phases, jobs and the state of each, and recent landings. A job that has landed on main shows as `proven`, with the date it landed; a claimed job shows as `working`, or `stuck` when it has stalled. (#29)
- **`gmod signals --json` lists what needs a person:** a plan proposal or ADR waiting for a decision, a stuck job, a job that clashes with main. Each item has a stable id that stays the same while the problem lasts, and the item disappears once it's resolved. Nothing is stored. (#30)
- **`gmod capabilities --json` says what this gmod can do:** its version, protocol `1.0`, and what enforces the rules (the mod, checks, the gate, the reviewer, the forge, the person), each pointing at the code that does it. It matches Skiff's v1 fixture and works outside a repository, like `gmod version`. (#31)
- **The pane's "Needs you" uses the same list.** It's now built from `lib/signals.mjs`, the code behind `gmod signals`, so the pane and the command always show the same items in the same words. (#30)

### Managed mode, off by default

Managed mode is for apps like Skiff that run gmod for you (ADR 0001). It's off by default, nothing works differently while it's off, and only a person can switch it.

- **`gmod manage [on|off|status]` switches it.** It writes `.gmod/managed.json` as a decision commit from the person, like approving a plan, and this also works from a job's branch. `gmod state --json` shows `managed: true|false`. (#32)
- **The gate lands a switch only on its own.** A pull request that changes `.gmod/managed.json` must change nothing else, and the file must be valid (`{ v: 1, managed: true|false }`). (#35)
- **An agent can't switch it.** The mod refuses `gmod manage on` and `gmod manage off` in an agent's shell, including through `node`, `npx`, `sh -c` or `eval`. `gmod manage` and `gmod manage status` still run. (#34)
- **The AI reviewer treats a switch as governance.** It checks whether the switch weakens gmod's guarantees instead of skipping it, and an agent that gets refused is told that switching managed mode is the person's decision. (#37)

## 1.5.0 — 2026-11-08

Fewer interruptions, the same guarantee: nothing untested lands on main.

### Auto mode stops tripping over gmod

gmod used to change commands and subagent instructions after auto mode had approved them, so auto mode gave "no verdict" and the call had to be sent again. gmod now never changes a tool call: it allows it or refuses it with the reason.

- **Bash commands run exactly as written.** The commit gate runs in the hook, for the folder each `git commit` commits in (after `cd`, or `git -C`), instead of a `git()` shell function put in front of the command. Commands that only mention "commit" (`grep commit`, `git log -S commit`) aren't touched at all. (#17)
- **Subagent prompts are never rewritten.** In a governed repository, a prompt without gmod's routine is refused, quoting the paragraph to add; with it, it runs as written. (#26)

### Safer commits

- **A commit runs on its own.** Beside `git commit`, a command may only `cd` and run git that changes no file (`add`, `status`, `diff`, `log`, `show`, `rev-parse`). An edit, `npm run …`, `git apply`, `eval`, `sh -c` or a shell function in the same command is refused, so what's committed is what the gate saw. Heredoc commit messages (`-m "$(cat <<'EOF' …)"`) and `2>&1` still work. (#25)
- **`gmod commit` commits only the job's files.** Untracked files outside the job, and nested git repositories (an agent's worktree, say), stay out; deletions and renames inside the job go in.

### Approve from wherever you are

- **Approving works on a job's branch.** `gmod approve` and `gmod adr accept` (and Approve in the pane) used to refuse with "you're on gmod/…, a job's branch". From a job's branch, the decision is now committed on main's tip in a throwaway checkout and goes up as its own `gmod/plan-…` / `gmod/adr-…` pull request; the job's checkout, index and branch are left exactly as they were. On main, nothing changes. (#27)

### GitHub needs less babysitting

- **Caught-up branches get checked by themselves.** After a landing, gmod brings other job branches up to date and starts their gate with a `repository_dispatch`, once per commit, instead of leaving a held run for a person to approve.
- **No double gate.** A pull request commit that another run already gated (or is gating) isn't gated again.
- **`gmod setup --runs-on <label>` works on GitHub**, and `gmod doctor` flags a self-hosted label that no runner carries.
- **`gmod doctor` says how caught-up branches get checked:** the GitHub App path, `repository_dispatch`, or neither (with `gmod setup` as the fix).
- **`gmod pr --status` works on GitHub**, through `gh`: the checks and the gate's and review's reports.
- **A CI change can be a planned job.** A job whose files are all CI files lands as a governance change, still reviewed; mixing workflow and code is still refused.

### The tests all run

- **`npm test` runs every `test/*.test.mjs`.** Several test files had never run in CI. The live reviewer test stays opt-in (`ANTHROPIC_API_KEY` and `GMOD_REVIEW_URL` are cleared), and failures are listed by name at the end (`--test-reporter=spec`).

### Decisions

- **ADR 0001: managed features are off by default.** Anything built for a managed face (like Skiff) does nothing unless `.gmod/managed.json` says `managed: true`, and only a person turns it on.

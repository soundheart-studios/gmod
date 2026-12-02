---
id: 0004
title: Agents run on a sign-in token only by a repository's committed choice
status: accepted
scope: lib/agent.mjs, lib/ci.mjs, ci/**, action.yml, templates/**
date: 2026-12-02
---

## Context

gmod refused Claude sign-in tokens (sk-ant-oat…, from claude setup-token) for agents in CI outright, on the view that agents there run unattended on a person's subscription. The person's view: agents in CI, and later the factory, are attended by the system that starts, caps and watches them, and a subscription is a legitimate way to pay for that work. Anthropic's own claude-code-action accepts these tokens. The real costs are different from an API key's: the agents share the person's usage limits, run under the person's account, and their spend can't be counted per run.

## Decision

Sign-in tokens stay refused by default. A repository may opt in to them for agents in CI through its committed CI configuration: the allow-sign-in-token input of the gmod action on GitHub and Gitea, or the GMOD_ALLOW_SIGN_IN_TOKEN variable in the committed .gitlab-ci.yml on GitLab. With the opt-in, the token is given to Claude Code as CLAUDE_CODE_OAUTH_TOKEN, and every run says it ran on one.

## Rules
- must: Without the opt-in, a sign-in token is refused everywhere it was refused before: running an agent, the action, the GitLab job, and gmod ci secret.
- must: The opt-in is read only from the repository's committed CI configuration (the workflow's action input or .gitlab-ci.yml), never from a forge-side secret or variable alone, so turning it on is a reviewed change on main.
- must: A sign-in token is passed to Claude Code as CLAUDE_CODE_OAUTH_TOKEN, never as ANTHROPIC_API_KEY.
- should: Every agent run on a sign-in token says so in its log, and anything that counts agent spend treats such runs as uncounted rather than free.

---
id: 0005
title: Surfaces draw gmod's cards and act only through gmod decide
status: accepted
scope: lib/cards.mjs, lib/signals.mjs, lib/decide.mjs, docs/surfaces.md
date: 2026-12-03
---

## Context

Slack, Skiff and Linear each drew gmod's state their own way and guessed which buttons a signal deserves. A surface that invents an action can offer what gmod would refuse, or skip a confirm the pane asks for, and every new kind of signal meant changing every surface.

## Decision

gmod computes cards (lib/cards.mjs, gmod cards --json): what each signal and phase shows and the exact actions a person may take, with labels, confirms, inputs and decide arguments. Surfaces only translate cards to their own widgets, and every action goes through gmod decide. Cards are computed from status, never stored.

## Rules
- must: A card's actions are exactly its signal's actions; cards never offer an action gmod decide would refuse
- must: Every action a card offers that changes anything is carried out by gmod decide with the card's decide arguments, including rev
- must: Cards are computed from status on each read and never written to disk or refs
- should: Card text stays surface-neutral: no Slack, Markdown dialect or terminal escapes in lib/cards.mjs
- should: Approve, reject and accept carry a confirm, and actions that take words carry an input

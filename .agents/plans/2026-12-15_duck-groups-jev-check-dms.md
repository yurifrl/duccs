---
title: Duck groups, the Jev check, DMs and online ducks
date: 2026-12-15
description: Who answers a message — a per-duck Jev check with a certainty slider, duck groups that route between their ducks, DMs, and ducks that come online on a message and go offline after a time to live. Not built yet; parallel ducks is built.
tags: [routing, jev, groups, dms, presence, openbot, ducks]
---

# Duck groups, the Jev check, DMs and online ducks

Status: **plan only.** Nothing here is built. What is built is parallel ducks (see "Where we are").

## What was asked

Yuri, 2026-12-15, in his words:

- "add a capability that a duck can have, to have jev to tell if duck should respond before actually
  reaching the duck ... based on the duck description and jev can return a percentage and we have a
  slider where we configure how much certainty we want"
- "create the concept of groups, duck groups, a group is a set of agents (ducks) the group has jev
  rules you can tweak and it routes between ducks it can use jev and llm to choose which ducks to
  react"
- "add the concept of dms and in dms we will show ducks that are online, ducks that are running, an
  offline duck shows in the interface"
- "ducks can have a time to live and ducks come online if you send a message in a channel they are"
- "the channel is the orchestrator, it has a description, we by default wake every duck on message,
  we need to make this simple ... find out how openbot does it"

## Where we are

- A message wakes every duck in the channel; each answers or stays silent (`router.ts`, `REPLY_RULES`).
- Ducks answer at the same time, two per channel at once, the rest wait their turn
  (`MAX_PARALLEL_TURNS_PER_ROOM`, `queue.ts`). Built 2026-12-15.
- One conversation per duck per channel, one turn at a time in it (`conversationFor`).
- A duck reaches another duck through the `ducks` capability (`ask_duck`) or the two listening
  settings (`wakesOnDucks`, `wakesDucks`).

## How OpenBot does it

Read from `openbot-hub/openbot`: `docs/architecture/channels-and-messaging.md`,
`docs/architecture/agents.md`, `docs/architecture/providers.md`, `src/backend/channel-service.ts`,
`src/backend/agent/drain-scheduler.ts`. Routing detail is already in `duck-inbox/OPENBOT.md` §5.

| Topic | OpenBot |
|---|---|
| Who answers | Never everyone. A message that opens with `@A @B` or `@everyone` goes to exactly those. Anything else goes to the channel's **lead**, which picks members in one model call with no tools, from the channel summary. No lead: the message is refused (`channelLeadRequired`). |
| The channel | A purpose, members, one lead. The lead is a member with a role, not a separate kind of agent. |
| Running | One host process. Each agent has a mailbox with lanes: its own chat, one per channel, one per side thread. A lane runs one turn at a time; lanes run beside each other. |
| Limits | 2 agents working per channel at once (`CHANNEL_PARALLEL_LIMIT`). One agent in at most 4 places at once (`agentTaskLimit`). 8 automatic assignments per request. |
| Peers | Members picked for one request do not see each other's answers to it. |
| Processes | Only the agent CLIs (Claude Code, Codex, ACP). Started when a turn needs one, closed when idle: Claude at once, Codex after 5 minutes, other CLIs after 10. A message to a stopped CLI is stored at once and starts it again. |
| DMs | The agent's own chat is its main lane, so it runs beside its channel work. |

Not found in what I read: an online/offline mark for agents in OpenBot's interface.

## Part 0 — The channel agent (Yuri, 2026-12-27)

Superseded the same day by `2026-12-27_channel-agent-mailbox-scheduler.md`, which joins it with
OpenBot's mailbox and scheduler and adds the channel settings page. Kept here as first written.

Asked: "can we make each channel have a agent? a agent that has description and capabilities of
every duck and decide which one will call? and it works in 3 phases: 1. try to route without ai,
will redirect `@` and threads 2. use jev to pick 3. jev can have a type of return that would direct
this channel agent to do a proper ai to respond. this agent has access to chat history and context
and agents descriptions tools and all".

Shape proposed, not decided:

- **What it is:** one duck per channel, always there as the Watcher is, with the channel's
  description as its instructions. It is OpenBot's lead, except the channel brings its own instead
  of naming a member.
- **Phase 1, no model:** a message that opens with `@duck` goes to those ducks; a reply in a thread
  goes to the ducks already in that thread. Lives in the core router, which stays code.
- **Phase 2, Jev:** one call, one yes/no per duck with the duck's `description` as criteria, plus one
  question "does this need a full answer from the channel itself". Ducks at or above the channel's
  certainty wake.
- **Phase 3, the model:** when Jev says so, or picks nobody, the channel agent runs a normal turn
  with the channel history, every duck's description and capabilities, and the `ducks` tools. It
  answers itself or calls ducks. It is the only duck that can call another, and a duck it calls
  cannot call anyone.
- **Where it lives:** phases 2 and 3 are a plugin. The core needs one new step it can extend: after
  the router names the candidates, a routing hook may narrow them. Today the router is one
  synchronous function with no such step, and a hook handler has 250 ms, which Jev may miss, so the
  step needs a deadline of its own.
- **A channel without it** keeps today's rule: every duck wakes.
- **Open:** whether this replaces Part 2's group rules or groups stay a separate thing; what happens
  when Jev fails (falls to phase 3, or wakes everyone); Jev's yes/no request shape, unchecked.

## Part 1 — The Jev check, a capability a duck can hold

A duck that holds the capability is asked about only when Jev says the message is for it.

- **Config (the slider):** certainty from 0 to 100. The duck wakes when Jev's probability is at or
  above it.
- **What Jev reads:** the duck's `description` as the criteria, and the message plus the last few
  messages of the channel as the state. A follow-up such as "and why?" has no signal alone.
- **Where it runs:** before the duck's turn starts, so no model call is spent on a duck that is not
  picked. The core already asks a `duck.wake` hook before each wake and a handler can drop the wake;
  the capability's plugin registers that handler.
- **Always wakes:** a message that names the duck (`@duck`) skips the check.
- **Reaction record:** shows the score and the threshold, for a wake and for a skip.
- **Jev access:** `typesafe/jev-1.13` through OpenRouter's decisions endpoint, key in the secret store.

To settle before building:

- `duck.wake` handlers have 250 ms (`HOOK_DEADLINE_MS`). Jev measured at a 0.35 s median outside its
  demo. The check needs either its own deadline or a step of its own in routing.
- What a duck does when Jev fails or times out: wake (nothing lost, costs a model call) or skip.
- Jev's yes/no question type is named in the write-ups but its request shape is not shown; only the
  single-choice shape is. Check against the live endpoint first.

## Part 2 — Duck groups

A group is a named set of ducks with a description and routing rules. A message to the group is
routed between its ducks.

- **Rules you can tweak:** how the group picks — every duck, Jev (one score per duck, a threshold
  for the group), a model (one call with no tools that returns duck ids, as OpenBot's lead does), or
  Jev first and the model only when Jev is unsure.
- **Order, copied from OpenBot:** a message that opens with `@duck` names goes to those ducks with no
  routing; otherwise the group's rules pick; a message that names a duck is never dropped.
- **Seen by the person:** when routing picks ducks, the channel shows who was picked, so it can be
  corrected.
- **Bounds:** routing runs once per message. A duck picked by routing cannot route or call another
  duck in that turn, so a chain is person → group → duck.

To settle before building:

- How a group relates to a channel: a channel holds ducks today. Either a channel's roster can hold
  groups, or a channel is itself the group ("the channel is the orchestrator, it has a description").
  OpenBot has only the second: a channel with a purpose and a lead.
- What happens to `wakesOnDucks` / `wakesDucks` and the `ducks` capability once groups route.
- Whether a channel with no rules keeps today's behaviour (every duck wakes) or refuses, as OpenBot
  does without a lead.

## Part 3 — DMs

A DM is you and one duck.

- The model already fits: a conversation is keyed by channel and duck, so a DM is a channel with one
  duck. It needs a kind, so the sidebar lists DMs apart from channels and a DM cannot gain members.
- A duck answers in its DM while it works in a channel: different conversations run beside each
  other already.
- The DM list shows every duck with its online or offline mark (Part 4).

## Part 4 — Online ducks and time to live

- **Online** means the duck has something live: an agent process (Claude Code, ACP) or its
  conversation held in the engine's memory.
- **Comes online:** when a message is posted in a channel it is in, or in its DM.
- **Goes offline:** after its time to live with no turn. A per-duck setting with an app default.
- **Offline ducks stay listed**, marked offline. A message to one is stored at once and brings it
  online; the channel shows it starting.
- **What exists:** the ACP driver keeps one process per agent until "Restart agents" and already
  reports whether it is live (`AgentPool.live`). The engine keeps an idle conversation's context for
  `contextRetentionMs`. Missing: an idle release in the ACP pool, one contract through which any
  driver reports live or not, and the event that carries it to the interface.

## Order of work, each with its check

| # | Step | Passes when |
|---|---|---|
| 1 | Online state: a driver contract for live/not, the wire event, the mark in the roster | A duck shows online during a turn and offline after its time to live, in a screenshot and a test |
| 2 | Idle release in the ACP pool and the Claude driver | A test shows the process gone after the time to live and started again by the next message |
| 3 | DMs: the channel kind, the sidebar list | A message in a DM gets an answer while the same duck runs a channel turn (test), and the list is on screen |
| 4 | Jev client, checked against the live endpoint | One recorded request and reply for a yes/no question |
| 5 | The Jev check capability and its slider | A test where a duck below the threshold makes no model call, and the reaction record shows the score |
| 6 | Groups and routing | Tests for each rule: opening mentions, Jev pick, model pick, nothing picked |

Steps 1 to 3 need no decision from Part 2. Steps 5 and 6 wait on the points listed under their parts.

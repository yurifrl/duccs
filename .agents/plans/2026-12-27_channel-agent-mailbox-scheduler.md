---
title: Channel agent on an OpenBot-style mailbox and scheduler
date: 2026-12-27
description: Every channel gets an agent that routes in three phases (code, Jev, model); delivery moves to a stored mailbox and a scheduler copied from OpenBot; a channel settings page configures it. Plan only.
tags: [routing, channel-agent, jev, mailbox, scheduler, openbot, channel-settings]
---

# Channel agent on an OpenBot-style mailbox and scheduler

Status: **plan only, nothing built.** Supersedes "Part 0" of
`2026-12-15_duck-groups-jev-check-dms.md`; DMs and online ducks stay in that file.

## What was asked

Yuri, 2026-12-27:

- "can we make each channel have a agent? a agent that has description and capabilities of every
  duck and decide which one will call? and it works in 3 phases: 1. try to route without ai, will
  redirect `@` and threads 2. use jev to pick 3. jev can have a type of return that would direct this
  channel agent to do a proper ai to respond. this agent has access to chat history and context and
  agents descriptions tools and all"
- "we need to make a channel config page where we can customize and add rules to this agent"
- "make a plan where we join this idea with the open bot implementation mainly the inbox and
  scheduler part"

## Where we are (read 2026-12-27)

| Piece | Today | File |
|---|---|---|
| Who gets a message | Every duck in the channel; a blind duck only when named. Decided in one synchronous function. | `packages/core/src/ducks/router.ts` `routeEvent` |
| When it is decided | Inside the post itself: the recipients are written on the message as it is stored. | `packages/core/src/operations/rooms.ts` `message.post` |
| Waiting turns | In memory only. Per duck per channel: a short list of person messages, one routine, one suggestion. A restart loses what waited. | `packages/core/src/ducks/queue.ts` |
| Limit | Two turns per channel at once, a fixed constant. No limit per duck across channels. | `MAX_PARALLEL_TURNS_PER_ROOM` |
| Record of who was woken and why | A table, written after the turn ends: duck, why, queue state, status, timings. | `packages/core/src/rooms/reactions.ts` |
| Channel settings | A channel has a name, its ducks, a layout and `fanOutPerSave`. No description, no settings page. | `packages/contracts/src/room.ts` `RoomSchema` |

## What OpenBot does (commit `6baae47`)

- **Mailbox.** Every message to an agent is a stored *delivery* before anything runs: recipient,
  order, status (`queued`, `starting`, `running`, `failed`…), the turn it became, its error.
  [`StoredDelivery`](https://github.com/openbot-hub/openbot/blob/6baae47cf5ee793779b5765ed248bb99208fc98b/src/backend/mailbox-store.ts#L236)
- **Lanes.** A delivery belongs to a lane: the agent's own chat, one per channel, one per side
  thread. One turn at a time in a lane.
  [`channelLane`](https://github.com/openbot-hub/openbot/blob/6baae47cf5ee793779b5765ed248bb99208fc98b/src/backend/mailbox-store.ts#L486)
- **Scheduler.** For each lane with something queued it asks one question, "what holds this lane?",
  and gets a named reason or nothing. Nothing means start.
  [`#heldBy`](https://github.com/openbot-hub/openbot/blob/6baae47cf5ee793779b5765ed248bb99208fc98b/src/backend/agent/drain-scheduler.ts#L549)
- **The channel shows the reason** a task waits.
  [`taskWaits`](https://github.com/openbot-hub/openbot/blob/6baae47cf5ee793779b5765ed248bb99208fc98b/src/backend/channel-service.ts#L2607)
- **Per-channel limit is a setting**, 1 to 8, default 2 ("Agents at once").
  [Docs](https://github.com/openbot-hub/openbot/blob/6baae47cf5ee793779b5765ed248bb99208fc98b/docs/architecture/channels-and-messaging.md#L463)
- **The lead routes** in a turn of its own with no tools.
  [Code](https://github.com/openbot-hub/openbot/blob/6baae47cf5ee793779b5765ed248bb99208fc98b/src/backend/channel-service.ts#L1836)

## The joined design

The one idea that joins them: **routing is a delivery to the channel agent.** The channel agent is
a recipient like any duck. Its turn decides who else gets a delivery. So the three phases need no
special path in the core, only the mailbox.

```mermaid
flowchart TD
  P[You post a message] --> S[Stored in the channel log]
  S --> R1{Phase 1, core code: opens with @duck, or a reply in a thread?}
  R1 -- yes --> D1[Deliveries to those ducks]
  R1 -- no, channel has no agent --> D0[Deliveries to every duck, as today]
  R1 -- no --> DA[One delivery to the channel agent]
  DA --> J[Phase 2: its turn makes one Jev call]
  J -- ducks above the certainty --> D2[Deliveries to those ducks, cause: channel agent]
  J -- nobody, or needs a full answer --> M[Phase 3: the same turn runs the model]
  M --> D3[It answers, or hands off: deliveries to ducks]
  D1 & D0 & D2 & D3 --> MB[(Mailbox)]
  MB --> SC[Scheduler: what holds this lane?]
  SC -- nothing --> T[Turn runs]
  SC -- a reason --> W[Channel shows why it waits]
```

### 1. Mailbox

- One stored row per (message, duck): id, channel, duck, lane, status, cause, why, the turn it
  became, error, times.
- **One home, not two.** The reaction record already stores duck, why, queue state, status and
  timings, written after the fact. The delivery is that same row written *before* the turn and
  updated as it moves. The reaction table becomes the mailbox; no second table.
- The message's "who received this" comes from its deliveries, so it grows as the channel agent
  hands off. Today it is fixed at post time.
- A restart keeps queued deliveries. A delivery that was running goes back to queued; the engine
  already resumes a turn from its checkpoint.

### 2. Scheduler

- Replaces the policy inside `queue.ts`. Same shape as OpenBot: for each lane with a queued
  delivery, ask what holds it.
- Holds, each with a name the channel can show: the lane is running; the channel is full; the duck
  is at its limit across channels; the channel is paused; the duck is over budget; the provider is
  not ready.
- Independent lanes start at once. Order inside a lane is the mailbox order.
- Keeps today's rules where they exist: a burst of saves is one turn, a routine holds one place.

### 3. Channel agent

- One system duck, in every channel like the Watcher. Its settings are per channel and live on the
  channel, not on the duck.
- **Phase 1** stays in the core router: leading `@duck`, and a thread reply goes to the ducks in
  that thread.
- **Phase 2** is the start of the channel agent's turn, in a plugin driver: one Jev call with one
  yes/no per duck (criteria: the duck's `description` and the channel's rules) plus one question,
  "does this need a full answer from the channel?".
- **Phase 3** is the rest of that turn: the model, with the channel history, every duck's
  description and capabilities, and a hand-off tool that creates deliveries.
- Because phase 2 is part of a turn and not a hook, the 250 ms hook deadline does not apply.
- **Recursion** has one home, the mailbox: a delivery caused by the channel agent cannot cause
  another. A chain is you → channel agent → duck.

### 4. Channel settings page

Opens from the channel header. Not designed yet: the layout is to be copied from OpenBot's channel
settings panel, so the first step is screenshots of that panel.

| Setting | What it does |
|---|---|
| Name | As today |
| Description | What the channel is for. It is the channel agent's instructions. |
| Rules | Lines you add, in plain words ("questions about tests go to Critic Duck"). Read by Jev and by the model. |
| Routing | Everyone answers (today) or the channel agent picks |
| Certainty | The slider: how sure Jev must be before a duck wakes |
| Model | The model the channel agent uses in phase 3 |
| Ducks at once | 1 to 8, default 2 |
| Ducks | The roster, as today |

Proposed, not asked for: a second kind of rule that needs no AI, a word or pattern that always
sends to a duck, checked in phase 1.

## Order of work, each with its check

| # | Step | Passes when |
|---|---|---|
| 1 | One real Jev call with a yes/no question | A recorded request and reply |
| 2 | Mailbox: deliveries stored before the turn, in the reaction table's place | Tests: a queued delivery survives a restart; the message lists its deliveries |
| 3 | Scheduler with named holds, and "ducks at once" as a channel setting | Tests per hold; the channel shows why a duck waits (screenshot) |
| 4 | Channel settings: the contract, the commands, the page | Screenshot of the page; a changed setting survives a reload |
| 5 | Channel agent, phases 1 and 2 | Tests: `@duck` makes no Jev call; a duck below the certainty makes no model call |
| 6 | Phase 3 and the hand-off tool | Tests: Jev's "full answer" runs the model; a handed-off duck cannot hand off |

Steps 2 and 3 stand on their own: they change how turns wait and start, not who answers.

## Assumed, to confirm

1. A channel with routing set to "everyone" behaves as today.
2. If Jev fails or times out, the turn goes on to phase 3.
3. In phase 3 the channel agent may answer by itself, not only hand off.
4. The channel agent replaces the two "ducks react to ducks" settings and the open `ducks`
   capability: nothing else calls a duck.

## Not checked

- Jev's yes/no request shape (step 1).
- OpenBot's channel settings screen: I read its docs and code, not its interface.
- Whether one delivery row can carry everything the reaction record's readers need; that is the
  first thing step 2 has to read.

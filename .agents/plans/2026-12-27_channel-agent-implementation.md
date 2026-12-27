---
title: Channel agent, mailbox and scheduler — implementation plan
date: 2026-12-27
description: Step by step, with contracts, owners, files, deletions and tests, for the design in 2026-12-27_channel-agent-mailbox-scheduler.md.
tags: [implementation, routing, channel-agent, jev, mailbox, scheduler, channel-settings]
---

# Channel agent, mailbox and scheduler — implementation plan

Implements `2026-12-27_channel-agent-mailbox-scheduler.md`. Written against main at `1fc413b`
(read 2026-12-27). Nothing here is built.

## Progress

| Step | State (2026-12-27) |
|---|---|
| 0 | Not done. Cause found: the 14 failures are macOS only. The tests make folders under `/var/…`, a link to `/private/var/…`, and `overlapsWorkspace` compares the two spellings as text. |
| 1 | **Built**, uncommitted (shares files with another session's uncommitted work). `delivery` table and store in place of `reaction`; a row is written before the turn. |
| 2 | **Part built**: a person's message whose turn never began is answered after a restart, whether the app died or was closed. Not built: hold reasons, the per-duck limit, the wire event and the line in the channel. |
| 3 | **Built.** `description`, `parallelLimit` and `agent` on the room; `room.settings.set`; the queue takes each room's own limit. |
| 4 | **Built.** The settings dialog with the model picker; the channel as an author in the window. |
| 5 | **Built.** Router phase 1 (`leadingAddress`, thread, channel); `plugins/channel-agent` with the Jev check; `DuckPort.handOff`. |
| 6 | **Part built**: phase 3 runs. The old duck-to-duck paths are not removed yet. |

**Step 2 was changed while building it.** The queue is not deleted and `fire` is not split. A waiting
turn keeps its in-memory handle; the stored row is what a restart starts it again from, by firing
the row through the same `fire`. Rules a restart follows:

- `queued` and `resumable` (a message the person posted, no private context) → runs again.
- `running` → `interrupted`. Continuing a half-run model turn is not attempted.
- A save, a routine, a call, or a turn another duck caused → `interrupted`.
- On a normal close, a turn that never began keeps its row `queued` instead of ending interrupted.

**Steps 5 and 6 were changed while building them.**

- Phase 3 is not a second turn. A code driver may answer `PASS_TO_MODEL`, and the same turn goes on
  as a model duck's would, with the spec's instructions, tools and model. That is how "Jev can
  direct the channel to do a proper answer" is expressed, with no deadline to work around.
- The channel answers itself when Jev picks no duck, or when "the channel should answer" is both at
  or above the certainty and above every duck's score. That question scores high on most messages,
  so alone it would send nearly everything to the model.
- "Which duck runs here" has one home, `specFor(roomId, duckId)` in the core, used by the turn and
  by the tools it calls. `runsIn(room, duckId)` in contracts says who may run in a room.
- The key port is `CoreServices.keys?.get(provider)`, optional like the other newer ports; the
  plugin falls back to `OPENROUTER_API_KEY` in the environment.
- The eval lives in `plugins/channel-agent/eval/` and runs the plugin's own `check` and `decide`,
  so the request has one home.
- What a quick check found is kept with its delivery (`DuckPort.explain`, the `delivery_decision`
  table) and the debugger's Routing view draws it: the message, who it reached, and every duck's
  score against the bar.
- The settings page has the model picker, and the channel's replies are shown under its name.

## What the code looks like today

These facts shape every step. Three of them correct what the design plan said.

| Fact | Where |
|---|---|
| A person's message **already stores a delivery per recipient**, with a status (`pending`, `replied`, `silent`, `busy`, `interrupted`, `failed`…). | `Message.deliveries`, `packages/contracts/src/message.ts` |
| Recipients are chosen **inside the post**, synchronously, and written with the message. | `message.post`, `packages/core/src/operations/rooms.ts` |
| On start, **unfinished deliveries are marked interrupted**, not resumed. | `RoomLog.recover`, `packages/core/src/rooms/log.ts` |
| Waiting turns are closures held in memory: per duck per channel a list of person turns (capped), one routine, one suggestion. | `packages/core/src/ducks/queue.ts` |
| A turn's whole request is built at wake time and captured in that closure. | `fire` in `packages/core/src/core.ts`, `DuckSession.run` |
| "Who was woken and why" is a host table, written after the turn. | `packages/core/src/rooms/reactions.ts` |
| **System ducks no longer exist.** A duck is `installed` or `custom`; the Watcher is gone and a save is the system speaking. | `packages/contracts/src/duck.ts` |
| A duck reaches another through `DuckPort.call` (`ask_duck`) and the two listening settings (`routeSpoken`). | `packages/contracts/src/services.ts`, `router.ts` |
| A channel is `id`, `name`, `layout`, `duckIds`, `fanOutPerSave`. | `RoomSchema`, `packages/contracts/src/room.ts` |
| Plugins get no key store. `CoreServices` has no secrets port. | `packages/contracts/src/plugin.ts` |

Corrections to the design plan: deliveries are already stored for messages (not "only in memory");
the channel agent cannot be "a system duck like the Watcher"; and the reaction table is not the only
record that overlaps the mailbox, `Message.deliveries` does too.

## Storage

One SQLite file, `duck.db`, in the data folder. pi-durable keeps its tables in it (`pi…`:
conversations, entries, documents, submissions, tasks), the core's documents (channels, ducks, the
channel log) are pi-durable documents in the same file, and the core's own tables (`reaction`,
`watch_*`, `surface_body`) sit beside them. The delivery table of step 1 is one more core table in
that file. Nothing new is opened.

## Step 0 — main is green

14 tests fail on main today (12 in core workspace and file-grant tests, 2 watcher timeouts). They are
not from this work, but every later check is "the suite passes".

- **Check:** `bun test` reports 0 failures.

## Step 1 — the delivery store (mailbox)

One stored row per (event, duck), written before the turn, for every event kind.

**Contract** — new `packages/contracts/src/delivery.ts`:

```ts
export const DeliveryCauseSchema = z.enum(["person", "channel", "file", "routine", "call", "hook"])
export const DeliveryStateSchema = z.enum(["queued", "running", "done", "dropped", "failed", "interrupted"])

export const DeliverySchema = z.strictObject({
  id: z.string().min(1),
  roomId: z.string().min(1),
  duckId: z.string().min(1),
  /** What to rebuild the event from: its kind and id. The message or change is read back, not copied. */
  event: z.strictObject({ kind: z.string().min(1), id: z.string().min(1) }),
  cause: DeliveryCauseSchema,
  /** The delivery whose turn created this one; absent for a delivery an event created. */
  causedBy: z.string().min(1).optional(),
  why: z.string(),
  lane: z.union([z.literal("manual"), z.literal("routine"), z.strictObject({ suggestion: z.string() })]),
  state: DeliveryStateSchema,
  /** Why it is not running yet, as the scheduler last said (step 2). */
  hold: HoldSchema.optional(),
  outcome: TurnOutcomeSchema.optional(),
  timings: z.record(z.string(), z.number()),
  at: z.number().int().nonnegative(),
})
```

**Owner:** `packages/core/src/rooms/deliveries.ts`, a host table like the reaction table.

**One home.** The delivery row takes over what the reaction record holds (`why`, hook answer,
status, tokens, cost, timings). `reactions.ts`, `ReactionEntry` and the `reaction` table are
deleted; `reactions.list` and the Workshop read deliveries. `Message.deliveries` stays as the
public status on the person's message, and has one writer: the delivery store, when a row for a
message event ends. No data is carried over from the old table.

**Restart.** `queued` rows stay queued. A `running` row goes back to `queued`; the engine resumes
the turn from its checkpoint. `RoomLog.recover` stops marking them interrupted.

**Files:** new `contracts/src/delivery.ts`, `core/src/rooms/deliveries.ts` (+ test); edit
`core/src/storage/migrations.ts` (table), `core/src/core.ts` (record → enqueue/settle),
`core/src/rooms/log.ts` (`recover`), `contracts/src/workshop.ts`, `ui/src/shell/Workshop.tsx`.

**Tests:** a delivery is stored before its turn starts; a settled message delivery updates
`Message.deliveries` once; rows written concurrently for one message all land; after a reopen a
queued row is still queued and a running row is queued again.

- **Check:** those tests, plus the Workshop still lists who was woken and why (screenshot).

## Step 2 — the scheduler

Replaces `queue.ts`. Same question OpenBot's scheduler asks: for each lane with a queued delivery,
what holds it?

**Contract** — in `delivery.ts`:

```ts
export const HoldSchema = z.discriminatedUnion("reason", [
  z.strictObject({ reason: z.literal("lane-running") }),
  z.strictObject({ reason: z.literal("channel-full"), workingDuckIds: z.array(z.string()) }),
  z.strictObject({ reason: z.literal("duck-busy"), roomId: z.string() }),
])
```

**Owner:** new `packages/core/src/ducks/scheduler.ts`.

```ts
export type HoldCheck = (delivery: Delivery, running: readonly Delivery[]) => Hold | undefined
export function createScheduler(options: {
  deliveries: DeliveryStore
  holds: readonly HoldCheck[]            // the application passes the list; a new hold is a new function
  perform(delivery: Delivery, signal: AbortSignal): Promise<void>
}): Scheduler
```

- The limits are arguments. `channel-full` reads the channel's own `parallelLimit` (step 3);
  `duck-busy` reads a new `MAX_ROOMS_PER_DUCK` (4, OpenBot's default). Nothing is hard-coded in
  the scheduler.
- Independent lanes start at once. Order within a lane is the row order.
- Today's coalescing stays, moved onto rows: a person turn over the cap ends `busy`; a new routine
  replaces the waiting one; a suggestion replaces its equal.

**The refactor this forces.** A stored row cannot hold a closure. `fire` splits in two:

- `enqueue` at routing time: write the row.
- `perform(delivery)` at start time: rebuild the event from the row, then do what `fire` does now
  (grants, input, `duck.wake`, `session.run`).

`DuckSession.run` loses its `queue.offer` and is called only from `perform`.

**Shown in the channel.** New wire event `delivery` carrying `{ roomId, duckId, state, hold }`. The
line above the composer (`ThinkingLine`) gains the waiting ducks and the reason.

**Files:** new `core/src/ducks/scheduler.ts` (+ test); delete `core/src/ducks/queue.ts` and its
tests in `router.test.ts`; edit `core/src/core.ts`, `core/src/ducks/session.ts`,
`core/src/debug/snapshot.ts`, `contracts/src/wire.ts`, `contracts/src/limits.ts`,
`ui/src/shell/ThinkingLine.tsx`, `apps/web/src/App.tsx`.

**Tests:** one per hold; lanes in different channels start together; a lane keeps row order; the
coalescing rules; cancel and clear end waiting rows; a `delivery` event is sent for each change.

- **Check:** those tests; a screenshot of a channel with three ducks showing one waiting and why;
  the timing run from 15 Dec still shows two at once.

## Step 3 — channel settings: contract and commands

**Contract** — `RoomSchema` gains:

```ts
description: z.string().default(""),
parallelLimit: z.number().int().min(1).max(8).default(DEFAULT_PARALLEL_TURNS_PER_ROOM),
agent: z.strictObject({
  enabled: z.boolean(),                        // off: every duck answers, as today
  rules: z.array(z.string().min(1)),
  certainty: z.number().min(0).max(1),
  model: ModelRefSchema.optional(),            // phase 3; the app default when absent
}).optional(),
```

`MAX_PARALLEL_TURNS_PER_ROOM` becomes `DEFAULT_PARALLEL_TURNS_PER_ROOM`.

**Command:** `room.settings.set { roomId, settings }` in `core/src/operations/rooms.ts`, stored by
`RoomStore`. A change to `parallelLimit` makes the scheduler look again.

**Files:** `contracts/src/room.ts`, `contracts/src/wire.ts`, `core/src/rooms/rooms.ts`,
`core/src/operations/rooms.ts`, `apps/web/src/connection/mock.ts`, tests beside each.

- **Check:** tests for the command and its bounds; raising the limit starts a waiting duck.

## Step 4 — the channel settings page

Not designed. The layout is to be copied from OpenBot's channel settings panel.

1. Screenshots of that panel (OpenBot is installed at `/Applications/OpenBot.app`), saved under
   `.agents/plans/channel-settings-screens/`.
2. `packages/ui/src/shell/ChannelSettings.tsx`, built from parts that exist: `PromptEditor` for the
   description, `ChannelDucks` for the roster, `Segmented` for the routing mode, the model row from
   `DuckSheet` moved into a shared component and used by both.
3. Opened from `RoomHeader` and `CommandPalette`; wired in `apps/web/src/App.tsx`.

- **Check:** screenshot of the page beside the OpenBot one; a changed setting survives a reload;
  `bun run build:web` and the page works in the running app.

## Step 5 — the channel agent, phases 1 and 2

**Phase 1, in the core router** (`routeEvent`, message case), in this order:

1. The message opens with `@duck` names → those ducks.
2. It is a reply in a thread → the ducks that wrote in that thread.
3. The channel agent is enabled → the channel agent alone.
4. Otherwise → every duck, as today.

The address parser is one function in contracts, `leadingAddress(text, specs)`. Today's `mentionOf`
matches a name anywhere in the text and is replaced by it.

**The channel agent's identity.** It is not in the roster and not in the library. Its spec is
derived from the channel: one function in contracts, `channelAgentSpec(room)`, gives a `DuckSpec`
with the reserved id `channel`, the channel's name, the description and rules as instructions, the
channel's model, the driver `channel-agent` and the `handoff` capability. The core resolves a spec
through one function, `specFor(roomId, duckId)`, which today is `registry.get`.

**The plugin** — new `plugins/channel-agent`:

- `src/jev.ts`: builds the request (one yes/no per duck from its `description`, the channel's
  rules in the state, one question for "the channel should answer"). Moved from the eval's
  `jev-router.mjs`, which then imports it, so the request has one home.
- `src/driver.ts`: the `channel-agent` driver. Makes the Jev call, hands off to the ducks at or
  above `certainty`, and returns nothing to post.
- `src/handoff.ts`: the `handoff` capability with one tool, `hand_off { duckIds }`.
- `eval/`: the promptfoo config, moved from `.agents/plans/jev-routing-eval/`.

**New port** — `CoreServices.deliveries.handOff({ roomId, duckIds, causedBy })`. It writes rows with
cause `channel`. **The recursion rule lives here and nowhere else:** a hand-off whose `causedBy` row
itself has cause `channel` is refused.

**The key.** The plugin needs the OpenRouter key and plugins have no key store. A narrow port is
added, `CoreServices.secrets.get(provider)`, limited to the providers a plugin registered.

**Jev fails or times out** → the driver goes on to phase 3 (step 6). Until step 6 exists it hands
off to every duck.

**Files:** new plugin folder; edit `core/src/ducks/router.ts` (+ test), `contracts/src/duck.ts`,
`contracts/src/plugin.ts`, `contracts/src/services.ts`, `core/src/core.ts`,
`packages/app/src/manifests.test.ts`.

**Tests:** `@duck` makes no Jev call; a thread reply makes none; a duck below the certainty gets no
row; a picked duck's row has cause `channel`; a hand-off from a handed-off duck is refused; a Jev
error does not lose the message. The promptfoo eval stays as the wording check.

- **Check:** those tests; in the running app, a plain message in a channel with the agent on wakes
  only the picked ducks, and the "…" on their replies shows it.

## Step 6 — phase 3 and what is removed

- The driver, when Jev's "channel should answer" is at or above the certainty or nobody was
  picked, runs a model turn through `CoreServices.turns.run` with the channel history, every duck's
  description and capabilities, and `hand_off`. It answers as the channel or hands off.
- **Removed, since the channel agent is now the one way a duck is reached:** `wakesOnDucks`,
  `wakesDucks`, `hearsDuck`, `routeSpoken`, the `ducks` capability (`ask_duck`, `list_ducks`),
  `DuckPort.call`, `MAX_WAKE_DEPTH` and the chain argument of `fire`, and their rows in the duck
  sheet.

**Tests:** Jev's "full answer" runs the model once; the channel's reply is posted under the
channel's name; a handed-off duck has no `hand_off` tool.

- **Check:** those tests; `bun test` green; the eval's seven cases pass at the chosen wording.

## Order and what depends on what

```
0 green main ─▶ 1 delivery store ─▶ 2 scheduler ─▶ 3 settings contract ─▶ 5 phases 1-2 ─▶ 6 phase 3
                                                   └▶ 4 settings page (needs screenshots)
```

Steps 1 and 2 change how turns wait and start, not who answers; they can ship before any of the
rest is decided.

## Decisions this plan takes that are yours

1. **Where the channel agent lives.** In the channel's settings, not a duck in the library.
   **Decided by Yuri, 2026-12-27.**
2. **After a restart, waiting messages are answered.** Today they are marked interrupted.
   **Decided by Yuri, 2026-12-27.**
3. Routing set to "everyone" behaves as today.
4. A Jev failure goes on to phase 3.
5. In phase 3 the channel agent may answer by itself.
6. Step 6's removals: nothing but the channel agent reaches a duck.

## Not known

- OpenBot's channel settings screen (step 4 starts by looking at it).
- Whether rebuilding an event from its kind and id is enough for every kind; an `app` catch-up
  event carries a list of changes and may need them stored with the row. First thing step 1 reads.
- The wording of the Jev questions: the first eval run picked the C++ tutor too often and scored
  "the channel should answer" high on everything.

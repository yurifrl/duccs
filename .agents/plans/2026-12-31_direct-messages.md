---
title: Direct messages with a duck, then the issue reporter
date: 2026-12-31
description: A direct message is a Room of kind "direct" holding one duck; the issue reporter is a DM with a complaints duck that prepares a GitHub issue.
tags: [rooms, direct-messages, issue-report]
---

# Model

A direct message is the existing `Room` document with a new optional field `kind: RoomKindSchema` (`z.enum(["channel", "direct"])`) on `RoomSchema` in packages/contracts/src/room.ts, and exactly one entry in `duckIds`. Missing `kind` means channel, read in one place, `roomKindOf(room)`. No new document kind, store, or message operation: the log, deliveries, queue, drafts, threads and the conversation key `<roomId>#<duckId>` all key on roomId and stay as they are. This is room-kind's model; it wins because differences are picked from `Record<RoomKind, ...>` tables in the unit that owns each rule, so the next kind is a compile error to fill in, not a hunt for `if` branches (smallest-right's boolean), and it costs a fraction of own-entity's Room/Channel split.

One new operation, `room.direct.open { duckId } -> Room` (group `roomWrite`, `outputBySurface: roomOutput`), is find-or-create and the only maker of DMs; `room.create` cannot make one. `RoomStore.openDirect` runs in one `documents.mutate` that reserves `{kind:"duck-spec", id: duckId}` (the per-duck lock) and the new `room_<uuid>` key with `expectedVersion: 0`. The id stays random; a fixed `direct_<duckId>` is rejected because `/work` and the log caches are keyed by roomId and survive a delete. 'Exactly one duck, no channel settings' is enforced in the store: `setSettings`, `addDuck`, `removeDuck` go through a private `updateChannel` that throws `CommandError("invalid", ...)` for a DM.

Three grafts change room-kind:
1. From own-entity, the unread fix. Today a room's dot exists only because the files tab carries a mark. Add `CHAT_MARK = "chat"` and `RoomStore.markIds(roomId)` returning `[CHAT_MARK, ...tab ids]`, used by the three `tabIds` lambdas (core.ts:287, :384, :409) and by `markRead`. One rule for every room, and it is required for a DM without a files tab.
2. From own-entity, `addressed: boolean` is computed once in `fire` and passed into `turnInput`, so a turn resumed after a restart is still told the words.
3. From smallest-right, the debug snapshot sends a finished label (`roomLabel`) so the UI debug views stop writing `#` themselves.

'Private' means only this duck reads it. It is not access control (room, unread and log-index documents go to every connection, client/scope.ts:26-30) and the duck's memory is shared with its channels. The product word is 'direct message'.

# Step 1: direct messages

## A. Contracts: room kind, order and label

Depends on: nothing

Files: `packages/contracts/src/room.ts`, `packages/contracts/test/room.test.ts`

Add `RoomKindSchema = z.enum(["channel","direct"])`, type `RoomKind`, `RoomSchema.kind: RoomKindSchema.optional()`, `roomKindOf(room): RoomKind` (the only reader of the default), `isChannel(room)`, `roomsInOrder(rooms)` (channels first, then DMs, each in given order, same shape as `tabsInOrder` at room.ts:150), and `roomLabel(room, nameOf: (duckId: string) => string | undefined): string` (`#name` for a channel; for a DM the duck's current name, else `room.name`). Nothing uses them yet.

Tests: A stored room with no kind is a channel; `roomsInOrder` keeps relative order; `roomLabel` with a known, renamed and missing duck; `RoomSettingsSchema` still rejects `kind`.

## B. Unread: the chat has its own mark

Depends on: nothing

Files: `packages/contracts/src/room.ts`, `packages/core/src/rooms/rooms.ts`, `packages/core/src/core.ts`, `packages/core/src/rooms/rooms.test.ts`, `packages/core/src/core.test.ts`

Independent of A; fixes an existing coupling (a room's dot depends on a tab existing). Add `CHAT_MARK = "chat"` in contracts and `RoomStore.markIds(roomId): Promise<string[]>` returning `[CHAT_MARK, ...tab ids]`. Replace the three `tabIds` lambdas (core.ts:287, :384, :409) with `rooms.markIds`, and make `markRead` (rooms.ts:210-215) loop the same list. `deleteRoom` already retires unread documents by roomId (core.ts:576-581). Check the web tab dots (apps/web/src/App.tsx:1071) still clear, since they read marks by tab id.

Tests: A room with no tabs shows unread after a duck posts and clears on room.read; an existing channel shows no false dot after upgrade; tab dots unchanged.

## C. Labels: one home for the '#'

Depends on: A

Files: `packages/ui/src/shell/RoomHeader.tsx`, `packages/ui/src/shell/ThreadPanel.tsx`, `packages/ui/src/shell/PageHero.tsx`, `apps/web/src/App.tsx`, `apps/web/src/DeleteChat.tsx`, `packages/core/src/debug/snapshot.ts`, `packages/ui/src/shell/DebugWorkspace.tsx`, `packages/ui/src/shell/RoutingView.tsx`, `apps/tui/src/screen.ts`, `apps/tui/src/composer.ts`, `apps/tui/src/terminal.ts`

One spelling, `#name`, everywhere: the web header and the terminal title lose the space in `# name`, and the terminal rail gains the `#` that tells a channel from a direct message. Reviewed alone. Components take a finished `label`/`title` prop; callers pass `roomLabel(room, nameOf)`. Sites: RoomHeader.tsx:117-119, ThreadPanel.tsx:55, App.tsx:1326, :1460, :1492, DeleteChat.tsx:42 and :55, debug/snapshot.ts:76 (then drop the literal `#` in the two debug views), screen.ts:94, composer.ts:120, terminal.ts:240. Leave ChannelSettings.tsx:94 and App.tsx:272: they are drawn only for a channel or its agent.

Tests: Existing RoomHeader, ThreadPanel, App and TUI screen tests pass, with the one spelling where they name a channel; RoomHeader.test draws the title as given.

## D. Store: openDirect and the channel guard

Depends on: A

Files: `packages/core/src/rooms/rooms.ts`, `packages/core/src/rooms/rooms.test.ts`

Add `RoomStore.openDirect({ duckId, name }): Promise<Room>`: one `documents.mutate` reserving `{kind:"duck-spec", id: duckId}` and the new room key with `expectedVersion: 0`; inside, list rooms and return the DM that holds this duck, else write `{ kind: "direct", duckIds: [duckId], name, fanOutPerSave }`. Comment why the duck key is reserved. Add `channels(): Promise<Room[]>` and `channel(roomId): Promise<Room>` (throws `CommandError("invalid", "A direct message holds one duck and has no channel settings.")`). Route `setSettings`, `addDuck`, `removeDuck` (rooms.ts:134-148) through a private `updateChannel` that makes the same check inside the mutation.

Tests: Twenty concurrent opens for one duck give one room; two ducks give two; settings, add and remove are refused on a DM; after delete, opening gives a new id.

## E. Operation room.direct.open and its handler

Depends on: D

Files: `packages/contracts/src/operation.ts`, `packages/core/src/operations/rooms.ts`, `packages/core/src/core.ts`, `packages/core/src/core.test.ts`, `packages/app/src/local.test.ts`, `apps/web/src/connection/mock.ts`

Add `"room.direct.open"` with `roomWrite("Open the direct message with a duck, making it the first time", z.object({ duckId: DuckSpecSchema.shape.id }), RoomSchema, ["duckId"])` and `outputBySurface: roomOutput`. Handler: `registry.get(duckId)`, `CommandError("invalid")` if missing (so the id `channel` is refused), then `rooms.openDirect`; it does not call `openChannelTabs`. `room.list` returns `roomsInOrder(...)` and its description says both kinds are included. `room.roster.remove` (operations/rooms.ts:119-123) calls `await rooms.channel(roomId)` before `revoke`. `load()` at core.ts:1051 opens channel tabs for `rooms.channels()`. Add the name to the list at local.test.ts:171 and a mock handler plus one sample DM.

Tests: A DM has no files tab at creation or after restart; a refused roster.remove does not cancel a running turn or revoke a grant; unknown duck and `channel` refused; `room.create` cannot make a DM; the operation is offered on web, cli, mcp and tui.

## F. Routing: a DM always addresses its duck

Depends on: A

Files: `packages/core/src/ducks/router.ts`, `packages/core/src/ducks/input.ts`, `packages/core/src/core.ts`, `packages/core/src/ducks/router.test.ts`, `packages/core/src/ducks/input.test.ts`

Export `isAddressed(room, message, spec): boolean` from router.ts: true in a direct room, else `mentions(message, spec)`. `candidatesFor`'s message case (router.ts:147) uses it. `whyCause` (router.ts:218) no longer says 'in the channel' for a DM. `turnInput` (input.ts:44-61) takes `addressed?: boolean` in its context instead of calling `mentions`; `fire` computes it and passes it at core.ts:851, so a resumed turn is also correct.

Tests: A blind duck in a DM wakes and receives the words without an @name; in a channel it still needs its name; a secondhand wake still gets the BLIND text.

## G. Prompt: reply rules by kind

Depends on: A

Files: `packages/core/src/ducks/prompt.ts`, `packages/core/src/ducks/resolve.ts`, `packages/core/src/ducks/session.ts`, `packages/core/src/core.ts`, `packages/core/src/operations/workshop.ts`, `packages/core/src/ducks/ducks.test.ts`, `packages/app/scripts/probe-models.ts`

`REPLY_RULES` (prompt.ts:31) becomes `Record<RoomKind, string>`; the channel text is byte-identical; the direct text says this is a direct message with the person, you are the only duck here, answer every message, start work only when asked. `PromptInput.kind: RoomKind` (required) and `buildSections` reads `REPLY_RULES[input.kind]`. `ResolveOptions.kind: RoomKind`. `SessionOptions.roomKind(roomId): Promise<RoomKind>` is wired in core.ts beside `tabIds` (:384) and read in `resolveFor` (session.ts:153). `prompt.resolve` (workshop.ts:28) passes the named room's kind, channel when none is named.

Tests: Channel prompt text is unchanged (compare to the constant); direct text has no silence rule; prompt.resolve for a DM equals what the turn uses.

## H. Routines stay in channels

Depends on: A, D

Files: `plugins/schedule/src/task.ts`, `packages/core/src/operations/ducks.ts`

`scheduledRoutines` (task.ts:77-81) skips rooms where `!isChannel(room.data)`. `routine.run` with no roomId (ducks.ts:147-148) chooses from `rooms.channels()`; an explicit roomId still works in a DM.

Tests: A scheduled duck with one channel and one DM plans one routine; routine.run with no room never lands in the DM.

## I. Web: open a DM and draw it

Depends on: C, E

Files: `packages/client/src/store.ts`, `apps/web/src/App.tsx`, `apps/web/src/RoomTools.tsx`, `apps/web/src/dock-layout.ts`, `packages/ui/src/shell/DuckSheet.tsx`, `apps/web/src/App.test.tsx`

`rooms(store)` (store.ts:250) returns `roomsInOrder(...)`, so the fallback `allRooms[0]` (App.tsx:573) lands on a channel when one exists. `messageDuck(duckId)` beside `createRoom` (App.tsx:685): request `room.direct.open`, then `openRoom(payload.id)`; errors become a notice. New `ROOM_TOOLS: Record<RoomKind, ComponentType<RoomToolsProps>>` in RoomTools.tsx: channel = today's block at App.tsx:1586-1601; direct = a button that opens the duck's sheet plus `DeleteChat`. `defaultLayout(kind)` reads a `Record<RoomKind, RoomLayout>`; a DM starts with chat in the centre. `createDuck` (App.tsx:827) passes the open room only when it is a channel. `DuckSheet` gets an optional `onMessage` prop (footer at DuckSheet.tsx:1509), passed only for a saved duck and routed through `requestDuckExit`.

Tests: Message a duck from its sheet and land in the DM; the DM is never the first view when a channel exists; no members or settings control; chat fills the centre and a saved layout still wins; opening works when the reply arrives before the room document (the race at App.tsx:571-574).

## J. Sidebar: two lists

Depends on: A

Files: `packages/ui/src/shell/Sidebar.tsx`, `apps/web/src/App.tsx`, `packages/ui/src/shell/Sidebar.test.tsx`

Extract the body of `Chats` (Sidebar.tsx:62) into one `RoomList` (heading, optional + action, rows, empty note, leading `mark: ReactNode`) drawn twice: 'channels' with `#`, 'direct messages' with the duck's `Avatar`. The collapsed strip (Sidebar.tsx:345-361) maps both. App builds rows once (App.tsx:1019) and splits with `isChannel`. First commit extracts with no visible change; second adds the DM list.

Tests: Both lists, unread dots, accessible names, collapsed strip, narrow drawer.

## K. TUI: label, panel and a way in

Depends on: C, E

Files: `apps/tui/src/rooms.ts`, `apps/tui/src/ducks.ts`, `apps/tui/src/screen.ts`

`rooms.ts` `rows()` splits into `channelRows` (invite, members, settings) and `manageRows` (mark read, clear, delete); a DM shows only `manageRows`. `ducks.ts` gains a 'Message' row that sends `room.direct.open`. Order comes from `room.list`.

Tests: rooms.test.ts and terminal.test.ts: a DM offers no invite or settings; the Message row opens the DM.

## L. Picker on the DM list's + button

Depends on: I, J

Files: `packages/ui/src/shell/MessageDuck.tsx`, `packages/ui/src/shell/CreateChannel.tsx`, `packages/ui/src/shell/Sidebar.tsx`

Separable and last. A searchable duck list where one press calls `messageDuck`. Build it only by extracting a shared `DuckPicker` from CreateChannel.tsx; I did not verify that list exists in an extractable form, so read it first and drop this step if it would mean a copy.

Tests: One press opens the DM; CreateChannel tests unchanged.

## M. Behaviour test and docs

Depends on: B, E, F, G, H, I, J, K

Files: `tests/ducks`, `docs/design.md`, `docs/clients.md`

A tests/ducks case: in a DM a duck answers a message it would leave alone in a channel. docs/design.md, no section renumbered: words table (room row; add 'direct message'), section 3 (routines belong to channels), section 4 'Who a message reaches' (the one duck always gets it, blind or not), section 6 (the chat has its own unread mark; a DM has no channel tabs), section 11, and a Settled decisions row. docs/clients.md: `ducc room direct open DUCK`. Then `bun run typecheck`, `bun test --isolate`, `bun run build:web`, and check the running app wide, narrow and collapsed. Delete the plan file once built.

Tests: `task test:ai` case passes with a small model; full typecheck and unit suite.

# Step 2: the issue reporter

- Order: build nothing here until step 1 is accepted. Step 2 adds a duck, a capability and two buttons; it needs no change to the DM model. Both entries call the same `messageDuck(duckId)` from step I.
- 1. External links in the desktop app. No opener plugin or new-window handler was found in apps/desktop/src-tauri (Cargo.toml, src/lib.rs), so a `target=_blank` link probably does nothing there. Confirm by running it, then fix it as its own change (it affects every outside link today). The issue link depends on it.
- 2. Address and template (independent of 1). In packages/contracts/src/distribution.ts export `REPOSITORY`, derive `RELEASES` (:9) from it, and add a pure `newIssueUrl({ template, title, fields })` with a length limit. Add `.github/ISSUE_TEMPLATE/bug.yml` and `request.yml` (the folder does not exist). A test checks the tool's field ids against the template ids.
- 3. New plugin `plugins/issue-report` (independent of 1; needs 2): capability `issue-report` with an exported id constant and one tool `prepare_issue({ kind: "bug" | "request", area, title, body })`. It validates, calls `newIssueUrl`, and returns a `text` part holding a markdown link, which packages/ui/src/marks.tsx:70-85 already draws. A separate plugin avoids editing the two host lists in plugins/capabilities.
- 4. The duck: `plugins/market/definitions/ducks/grouse.yaml`, `addOnFirstStart: true`, `enabled: false` so it does not join new channels (packages/core/src/operations/rooms.ts:66-67), granted `issue-report` and `ask_user`. Instructions: listen, ask only what is missing, classify bug or request, name where in the app, call the tool, remind the person to drop pictures onto the GitHub page. Update README.md:63 ('Eight'). Add a `task test:ai` case, since BASE_RULES (prompt.ts:20-28) says never hand over the answer.
- 5. The entries (needs 3, 4 and step 1): App finds the library duck that holds the `issue-report` capability by the exported constant, never by duck id (docs/design.md 'Nothing is hardcoded for one duck'). One `reportIssue` handler serves a button in the Rail `children` slot (apps/web/src/App.tsx:1527-1528) and one more `DebugDot` action (:1476). Neither is drawn when no such duck is installed. The rail button is the one most people see; release builds hide the debug button by default.
- 6. Opening GitHub: the person presses the link in the chat. Opening it automatically after the duck's turn is outside a click and browsers will likely block it.
- 7. Pictures: not in this step. Messages carry file or duck references only (packages/contracts/src/message.ts:12), library content is text, the engine input is a string, and a prefilled GitHub address cannot carry images. This is the one part of the request the plan does not deliver; see the owner decision.

# Decisions

- **Files in a direct message?** Planned: No files tab: a DM is chat plus the duck's pages. It matches a Discord DM and keeps the default layout simple. It is cheap to reverse: call `openChannelTabs` in the handler and load all rooms. With the chat mark (step B) the unread dot works either way. The cost of 'no' is that you cannot attach or open files in a DM from the web.
- **One DM per duck, or several conversations with the same duck?** Planned: One per duck, reopened each time; 'clear chat' starts over. It is what the request describes and what find-or-create gives. Several would need names, a new-chat action and a different list.
- **Should a duck's scheduled routines run in its DM?** Planned: No, channels only. Otherwise opening a DM fires every schedule a second time (plugins/schedule/src/task.ts:73-93). The cost: a duck used only in a DM never runs its schedules.
- **Is it acceptable that what a duck learns in a DM can surface in a channel?** Planned: Yes, memory stays per duck and the docs say so. Memory and `/home` are per duck today. Separate memory is a feature of its own; the interface must therefore say 'direct message' and never promise secrecy.
- **On a shared server, every signed-in user would share the same DM with a duck. Acceptable for now?** Planned: Yes, same as channels today. Channels are already shared by all signed-in users. Per-user DMs need a user identity in the core, which is a larger change than this feature.
- **Where do DMs live on screen?** Planned: A second list under channels in the same sidebar section. A rail section means editing the closed `RailSection` union, `SECTIONS`, the Sidebar switch and the main-column switch (packages/ui/src/shell/Rail.tsx:10, :26-64).
- **Pictures in the issue report (the request says the person may attach them)?** Planned: First version: the duck asks the person to drop pictures onto the GitHub page. Pictures in chat change the message contract, storage, the engine input and the drivers, and even then a prefilled GitHub address cannot carry them, so the person adds them on GitHub either way. This is a real gap against the request and should be your call.
- **The complaints duck's name?** Planned: Grouse. A real bird whose name also means to complain, so it signals the job without explanation.
- **Ship the report entry before external links work in the desktop app?** Planned: Fix desktop links first. Without it the last step of the flow, opening the issue page, probably does nothing in the desktop app. Nobody has run it; confirm first.

# Not building

- The Room-to-Channel rename, a `direct` document kind, `ChannelStore`/`DirectStore`, the `RoomKind<T>` behaviour interface and a `direct.*` operation family (own-entity). Too large for two kinds, and a new document kind blocks older builds.
- A fixed DM id such as `direct_<duckId>`.
- A boolean `direct` flag with `isDirect` branches and a second `DIRECT_RULES` constant (smallest-right); use the kind and the tables instead.
- Rewriting `room.name` when a duck is renamed; `roomLabel` reads the live name.
- A second in-process lock for find-or-create; `documents.mutate` already serializes by key.
- Access control or hiding a DM from other clients, CLI or MCP.
- Separate memory per room, group DMs, mute or pin, a fifth rail section.
- Refusing `watch.set` or folder linking in a DM; they are room-generic. The missing existence check in `watch.setList` (watch.ts:358) is a separate task for `tk`, not part of this feature.
- A `CapabilityContributionsSchema.entries` field so plugins can add rail buttons (own-entity, step 2). Two callers of one handler do not justify a new plugin contract yet.
- A new catalog block with a button; the markdown link is enough.
- Opening the GitHub page automatically after the duck's turn.
- Rewording capability prompts that say 'room' or 'channel' to a duck in a DM; harmless and left alone.

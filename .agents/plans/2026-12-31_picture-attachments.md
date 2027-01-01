---
title: Picture attachments in every chat
date: 2026-12-31
description: A person attaches pictures to a message, sees them, the duck sees them when its model can, and the person can move them to a GitHub issue page.
tags: [messages, attachments, pictures]
---

# Model

> Superseded where it differs by "# Revised steps" at the end of this file: BYTES, LIFETIME and WHAT CAN RUN IN PARALLEL below describe the database design the owner turned down.

Build extend-refs, with five things taken from blob-first.

MESSAGE SHAPE. A picture is a fourth ref kind, `"picture"`, not a part. The post carries `{kind:"picture", id}`; the server pins `name` and `mediaType` onto the stored ref through a new `StoredMessageRefSchema` (discriminated union on kind) that replaces the inline extend at packages/contracts/src/message.ts:112. Ref kinds get exhaustive maps in each layer (`messageRefs` in core, `Refs.tsx` in ui, a record in the terminal), so the next kind fails to compile until handled. No plugin registry: the kind is a stored format owned by contracts.

BYTES. One core host table `message_picture(id, room_id, name, media_type, bytes, posted, at)`, BLOB in SQLite and BYTEA in Postgres, migration version 7 in both lists. One owner: new `packages/core/src/rooms/pictures.ts` (`openPictureStore`). No generic `ContentStore` contract: it would have one user, and the engine does not read the table.

TRANSPORT. Two web-only, parallel operations, `picture.add` and `picture.read`, base64 over the authenticated socket. No HTTP route. The server generates the id and decides the type from the file's first bytes.

LIFETIME. `pin` is one atomic UPDATE that marks the row posted and refuses another room's picture. `add` prunes unposted rows past the TTL. `roomLog.clear` returns the refs it removed and the handler deletes those exact ids; `deleteRoom` calls `removeRoom`. Not blob-first's generation column: it needs the epoch inside `prepareRefs`, which is not there.

TURN INPUT. `TurnPicture = {id, name, mediaType, bytes: Uint8Array}` in contracts. `DuckInput.pictures` and `EngineInput = {text, pictures}` are required fields. Bytes are read once per turn in core and sent inline at submit. Not transcript references: that rests on an unseen library hook, gives an image field a second meaning, and reads the database mid-turn on the one connection (see postgres-secrets.ts:69-73). It stays a recorded follow-up, and `TurnPicture.id` is carried so it needs no contract change later.

WHO SEES THEM. A duck gets a message's pictures when it gets that message's words first-hand: not on duck-caused turns; yes on hand-off and resumed turns; a blind duck only when named (the existing `mentions` rule, input.ts:58-60). `messageText` always adds `[picture: name]`, so every duck, the digest and every driver know a picture exists.

TAKEN FROM BLOB-FIRST.
- A per-message byte total (`MAX_MESSAGE_PICTURE_BYTES`) beside the per-picture and count limits.
- `picture-file.ts`: shrink in a canvas, but only a picture that is over the limits (owner decision 5).
- Paste only when the clipboard holds image files and no text; drop reacts only to `Files`.
- One shared blob-download function, moved out of apps/web/src/App.tsx:866-874.
- The thread panel's switch to `Composer` as its own commit, before any picture UI.

TO GITHUB. Each picture has Copy image (PNG to the clipboard, blob passed as a promise inside the click) and Download. A message with more than one picture also has Download all. The person pastes or drags onto the issue page; the reporter duck names the screenshots from the `[picture: name]` text and needs no new mechanism.

WHAT CAN RUN IN PARALLEL.
- A0 (library and adapter facts, read-only) runs beside S0.
- S0 then C1 are sequential (both edit limits.ts).
- After C1, four tracks touch disjoint files: core (ST2 -> W3 -> T4), client drafts (D6), thread panel (TH7), terminal (TUI11).
- After T4, the three drivers E5a, E5b, E5c run in parallel.
- UI: U8 (packages/ui) after TH7; WEB9 (apps/web) after U8 and D6; DESK10 after WEB9.
- W3, T4, TH7 and WEB9 edit files the direct-messages work has open (core.ts, session.ts, log.ts, App.tsx, mock.ts, contracts index.ts), so they start only after it lands. S0, A0, ST2, D6 and TUI11 do not wait for it; C1 touches contracts index.ts, so it adds one export line after that file settles.

# Steps

> First draft, kept for the record. Build from "# Revised steps" at the end of this file, not from here.

## S0. Raise the schema version so a start stops copying the database

Depends on: nothing

Files: `packages/contracts/src/limits.ts`, `packages/core/src/storage/migrations.ts`, `packages/core/src/storage/migrations.test.ts`, `docs/design.md`

Own commit. Set SCHEMA_VERSION (limits.ts:213) to 6, the last version of both MIGRATIONS and POSTGRES_MIGRATIONS. migrate throws unless a pending step equals the target (migrations.ts:256-258), so state in a comment that the constant is the last version of both lists. Fix the comment at migrations.ts:143 and the sentence at docs/design.md:535-537.

Tests: migrations.test.ts: from version 1 on each list, the first start applies the steps and the second start applies nothing and writes no backup file; a database at a higher version is still refused.

## A0. Confirm the facts nobody has read (no code change)

Depends on: nothing

Files: 

Read the pinned library typings and run small probes. Needed answers: pi-ai user content accepts {type:"image", data, mimeType} and replaces it for models without image input; what pi-durable does with images under compaction; the Claude SDK 0.3.337 message-stream prompt type and whether the in-process tool server works with it; ACP 2.13.2 promptCapabilities.image; Bun's default socket frame limit; whether HostExecutor.get returns the row of UPDATE ... RETURNING on the SQLite and Postgres adapters; the strictest provider image size limit; whether the AIHub listing carries a vision field. Record the answers in the tk task. A 'no' on RETURNING changes ST2 to a transaction; a small frame limit changes the numbers in C1.

Tests: None; output is the recorded answers with the file or command that proved each.

## C1. Contracts: the picture ref kind, limits and two operations

Depends on: S0

Files: `packages/contracts/src/picture.ts`, `packages/contracts/src/part.ts`, `packages/contracts/src/message.ts`, `packages/contracts/src/limits.ts`, `packages/contracts/src/operation.ts`, `packages/contracts/src/index.ts`, `packages/contracts/test/message.test.ts`

picture.ts: PictureTypeSchema (image/png, image/jpeg, image/gif, image/webp) and PictureSchema {id, name, mediaType}. part.ts: add "picture" to the enum. message.ts: StoredMessageRefSchema, a discriminated union (file {id, version?}, duck {id}, surface {id}, picture {id, name, mediaType}) used by MessageSchema.refs; ComposerRefSchema extracts file, duck, picture; roomLine answers "picture" or "N pictures" for a message with no text and no block. limits.ts: MAX_PICTURE_BYTES, MAX_MESSAGE_PICTURES, MAX_MESSAGE_PICTURE_BYTES, UNPOSTED_PICTURE_TTL_MS. operation.ts: picture.add {roomId, name, data} -> PictureSchema and picture.read {roomId, id} -> {mediaType, data}, expose ["web"], execution "parallel"; one refs helper with the count limit used at :194 and :338.

Tests: Stored refs written before this change still parse; a posted ref with name or mediaType set by the client loses them; picture-only room line; digests differ for different picture ids; more than MAX_MESSAGE_PICTURES is refused; the terminal schema accepts a picture ref.

## ST2. Storage: migration 7 and the picture store

Depends on: C1, A0

Files: `packages/core/src/storage/migrations.ts`, `packages/contracts/src/limits.ts`, `packages/core/src/rooms/pictures.ts`, `packages/core/src/rooms/pictures.test.ts`

messagePictures(bytesType) built like deliveryTables, appended as version 7 to both lists; SCHEMA_VERSION becomes 7. openPictureStore({host, now}) with add (room id given by the caller, size check, type from the first bytes, insert unposted, prune old unposted rows), pin(roomId, ref) as one atomic statement returning name and mediaType or CommandError "Attach this picture again.", read(roomId, id), remove(roomId, ids), removeRoom(roomId).

Tests: Accepts the four types by their bytes; refuses SVG, text named .png and oversize; refuses another room's picture in pin and read; prunes only old unposted rows; byte-exact round trip; pin twice is stable. The same cases run on Postgres when DUCC_TEST_POSTGRES_URL is set.

## W3. Core wiring: pin dispatch, handlers, clear and delete

Depends on: ST2

Files: `packages/core/src/rooms/message-refs.ts`, `packages/core/src/rooms/file-mentions.ts`, `packages/core/src/rooms/log.ts`, `packages/core/src/operations/rooms.ts`, `packages/core/src/core.ts`, `packages/core/src/core.test.ts`, `packages/core/src/rooms/log.test.ts`

After direct messages land. message-refs.ts: messageRefs(kinds: { [K in MessageRef["kind"]]: RefKind<K> }) whose pin runs all refs concurrently, pins a repeated ref once and enforces MAX_MESSAGE_PICTURE_BYTES; file-mentions.ts keeps only the file rule. core.ts: open the store beside openDeliveryStore (:303), pass messageRefs(...).pin as prepareRefs (:563), add pictures.removeRoom to the Promise.all at :583. log.ts: clear returns the refs of the messages it removed; AppendMessageInput.refs takes the stored type. operations/rooms.ts: picture.add and picture.read handlers (room must exist), and room.clear removes the returned picture ids.

Tests: A retry with the same sendId gives one message and pins once; a retry with different pictures is a conflict; clear and delete remove the rows; a post made right after a clear keeps its picture; a picture from another room is refused; the byte total is enforced.

## T4. Turn input: pictures reach the duck's turn

Depends on: W3

Files: `packages/contracts/src/duck.ts`, `packages/contracts/src/engine.ts`, `packages/core/src/ducks/parts.ts`, `packages/core/src/ducks/input.ts`, `packages/core/src/ducks/input.test.ts`, `packages/core/src/ducks/session.ts`, `packages/core/src/ducks/ports.ts`, `packages/core/src/core.ts`, `packages/core/src/core.test.ts`, `packages/engine-pi/src/adapter.ts`, `packages/engine-pi/src/crash-child.ts`

Contracts: TurnPicture {id, name, mediaType, bytes}; DuckInput.pictures (required); EngineInput {text, pictures}; Engine.submit and AdmittedSubmission.input take EngineInput; a shared sentence constant beside turnText for agents that cannot be shown pictures. parts.ts: messageText adds `[picture: name]` per picture ref. input.ts: turnPictures(spec, event, {secondhand}) beside turnInput, one rule (first-hand only; a blind duck only when named). core.ts instruction() reads the bytes concurrently, once per turn (memoized in the fire closure, since contentOf runs again after PASS_TO_MODEL), and returns {instruction, digest, pictures}. session.ts contentOf passes them in all three returns; runModelTurn submits them. adapter.ts here only accepts the new type and sends text, so the tree compiles; update every submit caller and fake engine.

Tests: input.test.ts and core.test.ts: first-hand, handed-off, resumed, duck-caused, blind named and blind unnamed turns; a wake hook that replaces the text keeps the pictures; @address routing is unchanged by a picture; the digest names the picture.

## E5a. Bundled engine: send image blocks, and a vision flag for gateway models

Depends on: T4, A0

Files: `packages/engine-pi/src/adapter.ts`, `packages/engine-pi/src/adapter.test.ts`, `packages/engine-pi/src/model.ts`

adapter.ts submit and commit send [{type:"text"}, {type:"image", data: base64, mimeType}] when there are pictures, the plain string otherwise. model.ts: `images?: boolean` on OpenAICompatibleModel (:28) and the listing's vision field in GatewayEntry (:219), using the field name A0 found; if the gateway sends none, leave those models on text and say so in docs.

Tests: adapter.test.ts: the request content with and without pictures; a model without image input gets the library's placeholder text; a gateway entry with and without the vision field.

## E5b. Claude driver: one user message with image blocks

Depends on: T4, A0

Files: `plugins/driver-claude/src/driver.ts`, `plugins/driver-claude/src/driver.test.ts`

With pictures, pass the SDK's message-stream form: one user message of base64 image blocks plus turnText(input). Text-only turns keep the string at driver.ts:49.

Tests: driver.test.ts with the scripted query: prompt shape with and without pictures; the tool server still answers in stream mode. One real run by hand.

## E5c. ACP driver: image blocks when the agent accepts them

Depends on: T4, A0

Files: `plugins/driver-acp/src/runtime.ts`, `plugins/driver-acp/src/driver.ts`, `plugins/driver-acp/src/driver.test.ts`, `plugins/driver-acp/src/fixture-agent.ts`

askOnce takes prompt blocks instead of text. Add image blocks only when runtime.capabilities.promptCapabilities?.image is true; otherwise append the shared sentence from contracts.

Tests: Fixture agent with and without the image capability: blocks sent, or text with the sentence.

## D6. Client drafts: attach, and hold the send while uploads run

Depends on: C1

Files: `packages/client/src/drafts.ts`, `packages/client/src/drafts.test.ts`

inRoom(roomId, send, addPicture?) gains attach(files, threadRoot): refuses over-limit files early, uploads concurrently, adds {kind:"picture", id} to the draft that is current when each upload ends. Draft gains `attaching: number`; post waits while it is above 0. Terminals pass no addPicture.

Tests: Concurrent uploads; a failed upload leaves the others; post waits for uploads; another room's or thread's draft is untouched; a retry keeps the same refs.

## TH7. Thread panel uses the Composer (no picture feature yet)

Depends on: C1

Files: `packages/ui/src/shell/ThreadPanel.tsx`, `packages/ui/src/shell/ThreadPanel.test.tsx`, `apps/web/src/App.tsx`

Own commit, after direct messages land. Replace the one-line Input and its own send rule (ThreadPanel.tsx:44-46, 65-86) with Composer. ThreadReply gains refs, filled where replies are built in App.tsx.

Tests: A reply sends with Enter, a refs-only reply sends, @ mentions work in a thread, replies show their ref chips.

## U8. UI pieces: exhaustive Refs, the Picture view, Composer attach

Depends on: TH7

Files: `packages/ui/src/shell/Refs.tsx`, `packages/ui/src/shell/Picture.tsx`, `packages/ui/src/shell/picture-file.ts`, `packages/ui/src/shell/save-blob.ts`, `packages/ui/src/shell/Message.tsx`, `packages/ui/src/shell/Composer.tsx`, `packages/ui/src/shell/ThreadPanel.tsx`

Refs.tsx: one Record from ref kind to view, moved out of Message.tsx:142, used by Message, Composer and ThreadPanel. Picture.tsx: fixed-height thumbnail with the name as alt text, open large, Copy image (PNG, converted through a canvas, blob passed as a promise inside the click), Download, Download all on a message with several, and a "picture unavailable" state; bytes come through an injected readPicture(id): Promise<Blob>, like renderSurface. save-blob.ts: the one anchor-download function. Composer.tsx: onAttach?(files) from an attach button with a hidden file input, onPaste (image files and no text only), and a drop target that reacts only to `Files`; tiles are removed with dropRef. picture-file.ts: shrink a picture that is over the limits before upload (per owner decision 5).

Tests: Pick, paste, drop and remove; pasted text still pastes; a picture-only send; Copy and Download call the injected functions; the unavailable state; object URLs are released.

## WEB9. Web app wiring and the mock connection

Depends on: U8, D6, W3

Files: `apps/web/src/state/pictures.ts`, `apps/web/src/state/drafts.ts`, `apps/web/src/App.tsx`, `apps/web/src/App.test.tsx`, `apps/web/src/connection/mock.ts`

pictures.ts: a loader keyed by room and id returning a cached Blob, at most 4 reads in flight (a connection refuses above 8), only for pictures in view, seeded by an upload. drafts.ts passes addPicture. App.tsx wires onAttach, readPicture and ThreadPanel, and uses save-blob.ts for the duck export too. mock.ts answers picture.add and picture.read. Then `bun run build:web` and check the bundle in the running app.

Tests: App.test.tsx: attach, send and see a picture in a channel, a direct message and a thread; more than 8 pictures in view without a busy error; a failed upload keeps the draft.

## DESK10. Desktop: let drops reach the page, then check by hand

Depends on: WEB9

Files: `apps/desktop/src-tauri/src/lib.rs`

Turn off Tauri's own drag-drop handler on the window builder (lib.rs:77-81). Check drop, paste, Copy image, Download and panel dragging in the real macOS and Linux windows. If downloads do nothing, add a download handler on the same builder, not a workaround in web code.

Tests: By hand in the built desktop app; record the result per platform in the tk task.

## TUI11. Terminal: show a picture's name

Depends on: C1

Files: `apps/tui/src/document.ts`, `apps/tui/src/composer.ts`, `apps/tui/src/document.test.ts`

document.ts:142-145 becomes a record by ref kind and prints `picture · name`. composer.ts:115 shows the word picture instead of an id; reuse (:37) keeps the ref. No attaching from the terminal.

Tests: A message with a picture ref prints its name; reuse keeps the ref; the label has no raw id.

## DOC12. Docs and one duck behaviour test

Depends on: E5a, WEB9, TUI11

Files: `docs/storage.md`, `docs/design.md`, `docs/clients.md`, `tests/ducks`

storage.md: where pictures live, what clear and delete remove, that a picture sent to a model stays in its conversation and with the provider. design.md sections 4, 6 and 12, including the host-tables sentence at :527. clients.md: what each client can do. One tests/ducks case where a vision model reads a known word from a screenshot; the harness send needs picture support. Delete the plan file from .agents/plans once built.

Tests: `task test:ai` case passes with a vision model; docs match the shipped limits.

# Decisions

- **Where do pictures live?** Decided by the owner (2026-12-31): as files in the data folder, `pictures/<roomId>/<id>`, never in the database. No table, no migration. The price: a second thing to back up beside `duck.db`, and an install with no data folder has no pictures.
- **What does a server install (Helm chart, Postgres, no persistent disk) do?** Decided: it has no picture store. `picture.add` and `picture.read` answer CommandError "unavailable", the snapshot says `pictures: false`, and the web app offers no attaching there. A Postgres-backed store behind the same `PictureStore` interface is a recorded follow-up.
- **Raise the schema version (S0)?** Dropped. Nothing in this work touches the database, so SCHEMA_VERSION stays as it is; the start-up copy of the database is a separate question for its own task.
- **Who names a picture?** Open. Choices: The post carries the name, the server validates it and takes the type from the file | A sidecar file per picture holds the name. Recommended: The post carries the name. It is only a label the person gave their own picture, so it travels with the ref; the media type is never taken from the client. A sidecar would make pin two file operations instead of one rename.
- **Does the engine's conversation history hold the picture bytes, or a reference resolved per request?** Choices: Bytes, sent at submit (first version) | References resolved by a per-request hook. Recommended: Bytes, sent at submit (first version). Bytes are plainly typed and need nothing unverified. The cost: each picture is stored again per duck conversation, is sent again on every later model call until the chat is cleared or compacted, and a provider retry adds a copy. A chat with many screenshots can reach a provider's request limit, which is why the per-message byte total exists. A0 found that nothing bounds a request's size, so E5a adds a `beforeRequest` hook that leaves the oldest pictures out of one request once a budget is passed; stored history is untouched. References stay a follow-up: they store a non-image value in an image field and read storage mid-turn.
- **Should Clear chat delete the chat's pictures?** Choices: Yes, delete them | No, keep them. Recommended: Yes, delete them. The messages that showed them are gone, so kept pictures would be unreachable data. A reporter's screenshots are then gone unless downloaded first. Copies already sent to a model provider, or kept by a Claude or ACP agent, cannot be recalled either way, and the docs must say so.
- **What happens to a picture that is too large?** Choices: Refuse it with a clear message | Shrink only pictures over the limits | Always shrink to 2000 px on the long edge. Recommended: Shrink only pictures over the limits. The limits are 3.375 MiB and 2000 px on the long edge, so shrinking checks both. Ordinary retina screenshots are often above them, so refusing would fail the most common paste. Always shrinking loses fine detail in the chat and on GitHub for pictures that were fine. Shrinking only when needed keeps originals where possible; the tile should say when it happened.
- **Which limits?** Settled by A0 for one picture: 3,538,944 bytes (3.375 MiB) and 2000 px on the long edge, the libraries' own caps. Still the owner's to confirm: 6 pictures and 10 MiB per message, and the per-request budget E5a starts from. No workspace-wide cap in the first version.
- **Does the server check a picture's pixel size?** Open. Choices: Only the web client shrinks to 2000 px | The server also reads the header of the four formats and refuses larger. Recommended: Only the web client, in the first version. Only the web surface can add a picture and it always shrinks first, so a larger one needs a hand-made client; a server check needs a header parser for four formats.
- **Replace the thread reply box with the full composer?** Choices: Yes, one composer everywhere | Leave threads without pictures for now. Recommended: Yes, one composer everywhere. 'Every chat' includes threads, and a second input is a duplicate that would need its own paste, drop and upload rules. It also brings @ mentions and multi-line text to threads, which changes how the reply box looks and behaves.
- **Does a blind duck that is named in a message get its pictures?** Choices: Yes, when named | Never. Recommended: Yes, when named. It already gets the words of a message that names it (input.ts:58-60), and the pictures are part of what was said. The comment that says a blind duck gets no files must be reworded to say attached library files, not pictures.
- **Warn in the composer when the duck's model cannot see pictures?** Choices: No, the duck says it could not see the picture | Yes, warn before sending. Recommended: No, the duck says it could not see the picture. A warning needs an image flag on every provider model, and in a channel the answering duck is not known until routing, so it could only be exact in a direct message.

# Not building

- Transcript references (history holds a reference, bytes resolved per request). Recorded as a follow-up. The per-request picture budget is built, in E5a.
- A Postgres-backed picture store for server installs. Recorded as a follow-up behind the same `PictureStore` interface; until then a server install has no pictures.
- Any database table, migration or schema version change for pictures.
- A sidecar or index file per picture. The file name carries the type and the stored ref carries the name.
- A generic ContentStore / ContentReader contract. One picture store in core is enough until a second user exists.
- An HTTP route for upload or <img src>. Local HTTP has no authentication and production would need a new session check in two hosts.
- Picture width and height on the stored ref. The thumbnail has a fixed height instead; dimensions would need a header parser on the server or trust in the client.
- Content-hash dedupe of pictures, which would force reference counting.
- Uploading pictures to GitHub for the person. It needs a GitHub sign-in and publishes in their name.
- Attaching from the terminal, command line or MCP, and exposing picture.add or picture.read there. They show the picture's name only.
- An `images` field on ProviderModelSchema, a vision flag for gateway (AIHub) models, and a pre-send warning. Gateway models stay on text until someone with a key checks one `/models` answer.
- Ducks posting stored pictures, and images in tool results.
- Pictures in the save-to-markdown export. It renders parts only, so pictures are left out like file refs; documented as a limit.
- Persisting drafts across a reload. A reload loses the draft and the unposted files expire.
- SVG, video or any non-picture attachment.
- A workspace-wide storage cap or a storage-used display.
- Stripping location data from untouched originals. Note it in docs; only shrunk pictures lose it.
- A sweep for files left posted with no message after a crash or a refused post. They are bounded and go when the room is deleted.
- A pixel-size check on the server (see Decisions).
- Fixing the web host's dropped outbound send past 16 MiB. Recorded in `tk` as its own defect; the loader's limit of 2 reads keeps pictures under it.

# Owner decision (2026-12-31): files, not the database

Pictures are stored as files in the data folder, not in `duck.db`. This replaces the `message_picture`
table, migration 7 and step S0 (the schema version is not raised by this work). Steps ST2 and W3 must
be reworked before building: a picture store in core that writes `pictures/<roomId>/<id>` under the
data folder, with the room folder as the ownership check, unposted files pruned by age, exact ids
removed on clear and the folder removed with the room. Open: where a shared server install (Postgres)
keeps them, which depends on whether it has a persistent data folder.

# Library facts confirmed (step A0, 2026-12-31)

These replace the guesses in the steps above.

- **Limits (C1):** the libraries cap an image at 2000x2000 px and 4,718,592 bytes of base64, so the
  per-picture limit is 3.375 MiB raw (3,538,944 bytes), not 3.5 MiB, and shrinking checks pixels as
  well as bytes. Types: PNG, JPEG, GIF, WebP.
- **Request size (E5a):** nothing in pi-ai or pi-durable enforces a request's size, and compaction
  counts a picture as about 1,372 tokens whatever its bytes. A picture-heavy chat that gets a 413
  does not recover. E5a therefore registers a `beforeRequest` generation hook (pi-durable
  `GenerationHooks.beforeRequest`, which exists and rewrites one request without touching stored
  history) that replaces the oldest pictures with their `[picture: name]` text once a byte and count
  budget is passed. This moves out of "Not building"; transcript references stay there.
- **Engine input (E5a):** pi-ai user content accepts `{type:"image", data: <bare base64>, mimeType}`;
  a model without image input gets `(image omitted: model does not support images)` per request.
  pi-durable's `submit`/`admit` accept content arrays. Compaction drops images silently, so the
  `[picture: name]` text is the only trace in a summary.
- **Claude (E5b):** `prompt` accepts an `AsyncIterable<SDKUserMessage>` with base64 image blocks, and
  the in-process tool server works with it. One real run with a picture is still to be done by hand.
- **ACP (E5c):** image block `{type:"image", data, mimeType}`; flag
  `agentCapabilities.promptCapabilities?.image`. `askOnce` has two callers, so `usage.ts` joins the
  step's files.
- **Gateway models (E5a):** no vision field is known for the AIHub listing. Those models stay on text
  until someone with a key checks one `/models` answer.
- **Operations (C1, WEB9):** do not mark `picture.add`/`picture.read` `browserOnly` (it caps input at
  64 KiB); use `expose: ["web"]`. The web host drops a message once 16 MiB is buffered outbound on a
  connection and ignores the failed send, so the web loader reads at most 2 full-size pictures at a
  time. The dropped send itself is a web-host defect to record in `tk`.

# Revised steps

This section replaces "# Steps". It folds in the owner's decision (files, not the database) and every
fact from step A0. S0 and migration 7 are gone; A0 is done. Step ids that survive keep their meaning.

## The design the steps build

WHERE THE BYTES ARE. One folder per room under the data folder:

```
<dataDir>/pictures/<roomId>/<id>             a picture a message holds
<dataDir>/pictures/<roomId>/unposted/<id>    uploaded, not posted yet
```

The application hands the folder over the way it hands every other one: `ProjectPaths` gains
`pictures`, `resolvePaths` fills it (`<dataDir>/pictures`) and `ensurePaths` creates it. The core
opens the store with that one path and never builds it from `dataDir` itself.

THE ID CARRIES THE TYPE. The server makes the id: `pic_<uuid>.<ext>`, ext one of `png`, `jpg`, `gif`,
`webp`, chosen from the file's first bytes. The file is named by its id, so the media type is read
from the name and needs no database, sidecar or index. One table in contracts (`PICTURE_TYPES`, ext to
media type) is the only place the four types are listed; `PictureIdSchema`, `PictureTypeSchema` and
`pictureType(id)` are derived from it.

THE NAME TRAVELS WITH THE REF. `picture.add` takes bytes and answers `{id, mediaType}`. The client
keeps the file's name in the draft ref and posts `{kind:"picture", id, name}`. The server validates
the name (`PictureNameSchema`: trimmed, 1 to 255 characters, no control characters, no `/` or `\`),
sets `mediaType` from the id, and stores `{kind:"picture", id, name, mediaType}`. A `mediaType` the
client sends is dropped.

PIN IS ONE RENAME. Pinning a picture to a message is `rename(unposted/<id>, <id>)` inside the folder
of the room being posted to. It is atomic, and it is the ownership check: the path is built from
that room, so another room's picture is simply not there. When the rename finds nothing, a file
already at `<id>` means the post is a retry and the pin is done; otherwise the answer is
CommandError "stale", "Attach this picture again.".

NO PATH FROM THE CLIENT. The store builds paths only from a room id matching `^[A-Za-z0-9_-]+$` and
an id matching `PictureIdSchema`; anything else is refused before any file call. The handlers also
check that the room exists. A client never supplies a name that becomes part of a path.

WRITING SAFELY. `add` writes `unposted/<id>` with the exclusive-create flag (`wx`). No staging file is
needed: the id is given to the client only after the write ended, so a half-written file has an id
nobody holds, and the age prune removes it.

LIFETIME.
- Unposted files older than `UNPOSTED_PICTURE_TTL_MS` (by mtime) are removed: the room's own
  `unposted` folder on each `add`, run beside the write and never awaited by the reply, and every
  room's once when the core opens, not awaited by the start.
- `roomLog.clear` returns the refs of the messages it removed; the handler removes those exact
  picture ids. An unposted picture in a draft survives a clear.
- `deleteRoom` removes `pictures/<roomId>` whole.

WHERE THERE IS NO DATA FOLDER. A server install passes no `paths`. There the core opens
`absentPictureStore()`, built like `openMentionWatch()` (packages/core/src/rooms/file-mentions.ts):
`add`, `pin` and `read` throw CommandError "unavailable", `remove` and `removeRoom` do nothing, and
`available` is false. No caller checks which store it got. The message is defined once, in
pictures.ts. A Postgres-backed store is a third implementation of the same `PictureStore` interface,
recorded as a follow-up.

HOW A CLIENT LEARNS. The snapshot gains `pictures?: boolean` beside `storageMode`
(packages/contracts/src/wire.ts). The core sets it from `pictures.available`; the client store keeps
it in `store.header.pictures`; the web app passes `onAttach` to the composer only when it is true,
and a composer with no `onAttach` shows no attach button and ignores pasted and dropped files. It is
not derived from `storageMode`: the fact is "this core has a picture store", and a later store for
server installs turns it on without a client change. An older host sends nothing, which reads as no.

LIMITS, each defined once in packages/contracts/src/limits.ts:
`MAX_PICTURE_BYTES` 3,538,944 (3.375 MiB), `MAX_PICTURE_EDGE_PX` 2000, `MAX_MESSAGE_PICTURES` 6,
`MAX_MESSAGE_PICTURE_BYTES` 10 MiB, `UNPOSTED_PICTURE_TTL_MS`. The request budget of E5a belongs to
the bundled engine and is defined there, not in contracts.

## Build order

```
C1
then, in parallel:   [ST2 -> W3 -> T4]   [D6]   [TH7]   [TUI11]
then, in parallel:   [E5a]   [E5b]   [E5c]   [U8]
then:                WEB9
then, in parallel:   [DESK10]   [DOC12]
```

No two steps that run at the same time edit the same file. Three edits were moved to make that true:

- `packages/contracts/src/index.ts`, `picture.ts` and `limits.ts`: T4 needed `TurnPicture` and the
  "cannot be shown" sentence, and ST2 needed limits, while D6, TH7 and TUI11 compile against
  contracts. All of it moves to C1. After C1 the only contracts files any step edits are `duck.ts`
  and `engine.ts`, by T4 alone.
- `packages/client/src/store.ts` (the `pictures` header field) goes to D6, the one step in
  packages/client, not to WEB9 or W3.
- `packages/engine-pi/src/model.ts` leaves E5a: no vision field is known, so nothing is edited there.

Files two steps share, always one after the other: `core.ts` and `core.test.ts` (W3 then T4),
`engine-pi/src/adapter.ts` (T4 then E5a), `ThreadPanel.tsx` (TH7 then U8), `apps/web/src/App.tsx`
(TH7 then WEB9), `plugins/driver-*/src/driver.test.ts` (T4's fixture fix, then E5b and E5c).

The parallel steps share one working tree (work is on `main` in the main checkout), so a repo-wide
`bun run typecheck` can fail on another track's half-made edit. Each step runs its own package's
tests; the full typecheck and `bun test --isolate` run at each join (after C1, after the four tracks,
after the E5/U8 group, after WEB9).

The direct-messages work is still uncommitted in files W3, T4, TH7 and WEB9 edit (`core.ts`,
`session.ts`, `log.ts`, `App.tsx`, `mock.ts`, contracts `index.ts`, `store.ts`). C1 starts only after
it lands.

Follow-ups to record in `tk` before C1 starts: a Postgres-backed picture store; the web host
dropping an outbound message past 16 MiB without an error; the vision field of the AIHub listing;
transcript references.

## C1. Contracts: the picture ref kind, limits, two operations, the folder and the snapshot flag

Depends on: nothing (A0 is done; S0 is dropped)

Files: `packages/contracts/src/picture.ts`, `packages/contracts/src/part.ts`, `packages/contracts/src/message.ts`, `packages/contracts/src/limits.ts`, `packages/contracts/src/operation.ts`, `packages/contracts/src/wire.ts`, `packages/contracts/src/settings.ts`, `packages/contracts/src/index.ts`, `packages/contracts/test/message.test.ts`, `packages/contracts/test/settings.test.ts`, `packages/core/src/storage/paths.ts`, and the test helpers that write a whole `ProjectPaths` by hand (`packages/core/src/testing.ts`, `plugins/watcher/src/pick.test.ts`, `plugins/watcher/src/complete.test.ts`, `plugins/market/src/testing.ts`, `plugins/capabilities/src/test-support.ts`)

picture.ts: `PICTURE_TYPES` and what is derived from it (`PictureTypeSchema`, `PictureIdSchema`, `pictureType(id)`), `PictureNameSchema`, `PictureSchema {id, mediaType}`, `TurnPicture {id, name, mediaType, bytes: Uint8Array}`, and the one sentence for an agent that cannot be shown pictures. part.ts: add "picture" to the ref kind enum. message.ts: `StoredMessageRefSchema`, a discriminated union (file {id, version?}, duck {id}, surface {id}, picture {id, name, mediaType}) used by `MessageSchema.refs` in place of the inline extend at :112; `ComposerRefSchema` takes file, duck and picture {id, name}; `roomLine` answers "picture" or "N pictures" for a message with no text and no block. limits.ts: the five limits above. operation.ts: `picture.add {roomId, data}` -> `PictureSchema` and `picture.read {roomId, id}` -> `{mediaType, data}`, base64, `expose: ["web"]`, `execution: "parallel"`, and NOT `browserOnly` (it caps input at 64 KiB); one refs helper carrying the count limit, used at :194 and :338. wire.ts: `pictures?: boolean` on the snapshot payload and its schema. settings.ts: `pictures` on `ProjectPathsSchema`. paths.ts: `resolvePaths` fills it and `ensurePaths` creates it, in this step, because the schema would otherwise refuse every start. The step ends with a green typecheck; where the new union needs a narrowing in a file a later step owns, make only the narrowing.

Tests: Stored refs written before this change still parse; a posted picture ref keeps its name and loses a client `mediaType`; a name with a path separator or control character is refused; an id that is not `pic_<uuid>.<ext>` is refused and `pictureType` answers for each of the four; picture-only room line; digests differ for different picture ids; more than `MAX_MESSAGE_PICTURES` is refused; the terminal schema accepts a picture ref; the snapshot parses with and without `pictures`; `resolvePaths` names the folder.

## ST2. The picture store: files in a folder

Depends on: C1

Files: `packages/core/src/rooms/pictures.ts`, `packages/core/src/rooms/pictures.test.ts`

The `PictureStore` interface and its two implementations. `openPictureStore({dir, now, log})`: `available: true`; `add(roomId, bytes)` checks the size, decides the type from the first bytes, makes the id, writes `unposted/<id>` with `wx`, starts the room's prune without awaiting it, answers `{id, mediaType}`; `pin(roomId, refs)` takes one message's picture refs, pins a repeated id once, stats them all, refuses a total above `MAX_MESSAGE_PICTURE_BYTES` before renaming anything, then renames them concurrently and answers the stored refs (name kept, `mediaType` from the id); `read(roomId, id)` answers `{mediaType, bytes}` of a posted picture, or CommandError "missing"; `remove(roomId, ids)`; `removeRoom(roomId)` (recursive, no error when absent); `prune()` over every room's `unposted` folder. `absentPictureStore()`: `available: false`, the three refusals with the one "unavailable" message, the two no-ops. Every path goes through one private function that checks the room id and the picture id. No database, no migration, no change to limits.ts.

Tests: In a temporary folder: accepts the four types by their bytes and names each file by its type; refuses SVG, text named .png and oversize; `pin` and `read` refuse another room's picture; a room id or picture id holding `..`, `/` or a wrong shape is refused before any file call; `pin` twice is stable; an expired or unknown id answers "stale"; a total above the message limit renames nothing; prunes only old unposted files, never a posted one; byte-exact round trip; `removeRoom` leaves other rooms alone; the absent store answers "unavailable" and its removals do nothing.

## W3. Core wiring: open the store, pin dispatch, handlers, clear, delete, the snapshot flag

Depends on: ST2

Files: `packages/core/src/rooms/message-refs.ts`, `packages/core/src/rooms/file-mentions.ts`, `packages/core/src/rooms/log.ts`, `packages/core/src/operations/rooms.ts`, `packages/core/src/core.ts`, `packages/core/src/core.test.ts`, `packages/core/src/rooms/log.test.ts`, `packages/app/src/production-core.test.ts`

After direct messages land. core.ts: beside `openDeliveryStore` (:304), `const pictures = paths ? openPictureStore({dir: paths.pictures, now, log}) : absentPictureStore()`, then `pictures.prune()` started and not awaited, its failure logged; `messageRefs({...}).pin` passed as `prepareRefs` (:568); `pictures.removeRoom(roomId)` added to the `Promise.all` at :588; `pictures: pictures.available` in `snapshotOf` (:961). message-refs.ts: `messageRefs(kinds: { [K in MessageRef["kind"]]: RefKind<K> })`, where a kind pins all of one message's refs of that kind in one call and the kinds run concurrently; the next kind fails to compile until it is listed. file-mentions.ts keeps only the file rule, as the file kind. log.ts: `clear` returns the refs of the messages it removed; `AppendMessageInput.refs` takes the stored type. operations/rooms.ts: `picture.add` and `picture.read` handlers (the room must exist; base64 in and out), and `room.clear` passes the picture ids `roomLog.clear` returned to `pictures.remove`, beside the engine resets that are still running.

Tests: A retry with the same sendId gives one message and pins once; a retry with different pictures is a conflict; clear removes the cleared messages' files and delete removes the folder; a post made right after a clear keeps its picture; a picture from another room is refused; the byte total is enforced; the snapshot says `pictures: true` with a data folder. production-core.test.ts: without paths the snapshot says `pictures: false`, `picture.add` and `picture.read` answer "unavailable", and a post carrying a picture ref is refused the same way.

## T4. Turn input: pictures reach the duck's turn

Depends on: W3

Files: `packages/contracts/src/duck.ts`, `packages/contracts/src/engine.ts`, `packages/core/src/ducks/parts.ts`, `packages/core/src/ducks/input.ts`, `packages/core/src/ducks/input.test.ts`, `packages/core/src/ducks/session.ts`, `packages/core/src/ducks/ports.ts`, `packages/core/src/core.ts`, `packages/core/src/core.test.ts`, `packages/engine-pi/src/adapter.ts`, `packages/engine-pi/src/crash-child.ts`, and every caller or fake that builds the two inputs (the engine-pi tests, `packages/app/scripts/probe-models.ts`, `plugins/driver-claude/src/driver.test.ts`, `plugins/driver-acp/src/driver.test.ts`, `plugins/driver-model/src/index.test.ts`, `plugins/channel-agent/src/channel-agent.test.ts`, `plugins/schedule/src/task.test.ts`, `plugins/capabilities/src/test-support.ts`)

Contracts: `DuckInput.pictures` (required) and `EngineInput {text, pictures}`; `Engine.submit` and `AdmittedSubmission.input` take `EngineInput`. `TurnPicture` already exists from C1, so index.ts is not touched. parts.ts: `messageText` adds `[picture: name]` per picture ref. input.ts: `turnPictures(spec, event, {secondhand})` beside `turnInput`, one rule (first-hand only; a blind duck only when named). core.ts `instruction()` reads the files concurrently through `pictures.read`, once per turn (memoized in the fire closure, since `contentOf` runs again after PASS_TO_MODEL), and returns `{instruction, digest, pictures}`; a picture whose file is gone is left out and its `[picture: name]` text stays, so a missing file never fails a turn. session.ts `contentOf` passes them in all three returns; `runModelTurn` submits them. adapter.ts here only accepts the new type and sends text, so the tree compiles.

Tests: input.test.ts and core.test.ts: first-hand, handed-off, resumed, duck-caused, blind named and blind unnamed turns; a wake hook that replaces the text keeps the pictures; @address routing is unchanged by a picture; the digest names the picture; a picture whose file was deleted leaves the turn running with the name only.

## E5a. Bundled engine: image blocks, and a per-request picture budget

Depends on: T4

Files: `packages/engine-pi/src/adapter.ts`, `packages/engine-pi/src/adapter.test.ts`

submit and commit send `[{type:"text", ...}, {type:"image", data: <bare base64>, mimeType}]` when there are pictures, the plain string otherwise. Register a pi-durable `GenerationHooks.beforeRequest` hook: once a request holds more pictures or more picture bytes than the budget, it replaces the oldest image blocks in that one request with a short text block, and leaves stored history alone. The `[picture: name]` already in the turn's text keeps the name visible. The two budget numbers are constants in this package, set from provider request limits the step can cite and confirmed by the owner (starting point: 10 pictures and 15 MiB of raw bytes per request). A model without image input needs nothing here: the library sends `(image omitted: model does not support images)`. No `model.ts` change and no gateway vision flag.

Tests: The request content with and without pictures; a model without image input gets the library's placeholder; under the budget the hook changes nothing; over it the oldest pictures become text, the newest stay, and the stored history still holds every picture; the budget counts bytes and count separately.

## E5b. Claude driver: one user message with image blocks

Depends on: T4

Files: `plugins/driver-claude/src/driver.ts`, `plugins/driver-claude/src/driver.test.ts`

With pictures, pass `prompt` as an `AsyncIterable<SDKUserMessage>`: one user message of base64 image blocks plus `turnText(input)`. Text-only turns keep the string at driver.ts:49.

Tests: driver.test.ts with the scripted query: prompt shape with and without pictures; the in-process tool server still answers in stream mode. One real run with a picture by hand, recorded in the tk task.

## E5c. ACP driver: image blocks when the agent accepts them

Depends on: T4

Files: `plugins/driver-acp/src/runtime.ts`, `plugins/driver-acp/src/driver.ts`, `plugins/driver-acp/src/usage.ts`, `plugins/driver-acp/src/driver.test.ts`, `plugins/driver-acp/src/fixture-agent.ts`

`askOnce` takes prompt blocks instead of text; both callers change, driver.ts:210 and usage.ts:47 (which sends one text block). Add `{type:"image", data, mimeType}` blocks only when `agentCapabilities.promptCapabilities?.image` is true; otherwise append the shared sentence from contracts.

Tests: Fixture agent with and without the image capability: blocks sent, or text with the sentence; the usage command still gets its answer.

## D6. Client: drafts attach, the send waits for uploads, and the store keeps the flag

Depends on: C1

Files: `packages/client/src/drafts.ts`, `packages/client/src/drafts.test.ts`, `packages/client/src/store.ts`, `packages/client/src/store.test.ts` (new; the existing store test in apps/web is left to WEB9)

drafts.ts: `inRoom(roomId, send, addPicture?)` gains `attach(pictures, threadRoot)` for pictures already prepared as `{name, bytes}`: refuses one over `MAX_PICTURE_BYTES` or past `MAX_MESSAGE_PICTURES` early, uploads concurrently, and adds `{kind:"picture", id, name}` to the draft that is current when each upload ends. Draft gains `attaching: number`; post waits while it is above 0. A caller that passes no `addPicture` (the terminal, or the web app where `pictures` is false) has no `attach`. store.ts: `pictures?: boolean` in the header, copied from the snapshot beside `storageMode`.

Tests: Concurrent uploads; a failed upload leaves the others; post waits for uploads; another room's or thread's draft is untouched; a retry keeps the same refs; an "unavailable" answer surfaces as the upload's error. store.test.ts: the header holds the flag, and a snapshot without it reads as undefined.

## TH7. Thread panel uses the Composer (no picture feature yet)

Depends on: C1

Files: `packages/ui/src/shell/ThreadPanel.tsx`, `packages/ui/src/shell/ThreadPanel.test.tsx`, `apps/web/src/App.tsx`

Own commit, after direct messages land. Replace the one-line Input and its own send rule (ThreadPanel.tsx:44-46, 65-86) with Composer. ThreadReply gains refs, filled where replies are built in App.tsx.

Tests: A reply sends with Enter, a refs-only reply sends, @ mentions work in a thread, replies show their ref chips.

## U8. UI pieces: exhaustive Refs, the Picture view, Composer attach

Depends on: TH7

Files: `packages/ui/src/shell/Refs.tsx`, `packages/ui/src/shell/Picture.tsx`, `packages/ui/src/shell/picture-file.ts`, `packages/ui/src/shell/save-blob.ts`, `packages/ui/src/shell/Message.tsx`, `packages/ui/src/shell/Composer.tsx`, `packages/ui/src/shell/ThreadPanel.tsx`, `packages/ui/src/index.ts`, and a test beside each new file

Refs.tsx: one Record from ref kind to view, moved out of Message.tsx:142, used by Message, Composer and ThreadPanel. Picture.tsx: fixed-height thumbnail with the name as alt text, open large, Copy image (PNG, converted through a canvas, blob passed as a promise inside the click), Download, Download all on a message with several, and a "picture unavailable" state for any failed read; bytes come through an injected `readPicture(id): Promise<Blob>`, like renderSurface. save-blob.ts: the one anchor-download function. Composer.tsx: `onAttach?(files)` from an attach button with a hidden file input, onPaste (image files and no text only), and a drop target that reacts only to `Files`; with no `onAttach` none of the three exists, which is the whole of "attaching is not offered"; tiles are removed with dropRef. picture-file.ts: shrink a picture only when it is over `MAX_PICTURE_BYTES` or over `MAX_PICTURE_EDGE_PX` on its long edge, and say on the tile that it happened.

Tests: Pick, paste, drop and remove; pasted text still pastes; a picture-only send; without `onAttach` there is no button and a dropped file does nothing; a picture over 2000 px is shrunk though its bytes are under the limit, and one within both limits is untouched; Copy and Download call the injected functions; the unavailable state; object URLs are released.

## WEB9. Web app wiring and the mock connection

Depends on: U8, D6, W3

Files: `apps/web/src/state/pictures.ts`, `apps/web/src/state/pictures.test.ts`, `apps/web/src/state/drafts.ts`, `apps/web/src/App.tsx`, `apps/web/src/App.test.tsx`, `apps/web/src/connection/mock.ts`, `apps/web/src/connection/fixture.ts`

pictures.ts: a loader keyed by room and id returning a cached Blob, at most 2 reads in flight (the web host drops a message once 16 MiB is buffered outbound on a connection; two full-size pictures are about 9 MiB of base64), only for pictures in view, seeded by an upload. drafts.ts passes `addPicture` only when `store.header.pictures` is true. App.tsx reads `store.header.pictures` once and, when true, wires `onAttach` (shrink with picture-file.ts, then `attach`); `readPicture` and ThreadPanel are wired either way, so a picture in an old message shows its unavailable state instead of nothing; the duck export uses save-blob.ts. mock.ts answers `picture.add` and `picture.read` and its snapshot says `pictures: true`. Then `bun run build:web` and check the bundle in the running app.

Tests: App.test.tsx: attach, send and see a picture in a channel, a direct message and a thread; a failed upload keeps the draft; with `pictures` false or absent the composer has no attach button and a paste of an image does nothing. pictures.test.ts: never more than 2 reads in flight with many pictures in view; a second view of one picture reads once.

## DESK10. Desktop: let drops reach the page, then check by hand

Depends on: WEB9

Files: `apps/desktop/src-tauri/src/lib.rs`

Turn off Tauri's own drag-drop handler on the window builder (lib.rs:77-81). Check drop, paste, Copy image, Download and panel dragging in the real macOS and Linux windows. If downloads do nothing, add a download handler on the same builder, not a workaround in web code.

Tests: By hand in the built desktop app; record the result per platform in the tk task.

## TUI11. Terminal: show a picture's name

Depends on: C1

Files: `apps/tui/src/document.ts`, `apps/tui/src/composer.ts`, `apps/tui/src/document.test.ts`

document.ts:142-145 becomes a record by ref kind and prints `picture · name`. composer.ts:115 shows the picture's name instead of an id; reuse (:37) keeps the ref. No attaching from the terminal: it passes no `addPicture`, and the two operations are exposed to the web surface only.

Tests: A message with a picture ref prints its name; reuse keeps the ref; the label has no raw id.

## DOC12. Docs and one duck behaviour test

Depends on: E5a, WEB9, TUI11

Files: `docs/storage.md`, `docs/design.md`, `docs/clients.md`, `charts/duccs/README.md`, `tests/ducks`

storage.md: pictures are files under `pictures/` in the data folder and are backed up with it, beside `duck.db`; what clear and delete remove; that unposted uploads expire; that a picture sent to a model stays in its conversation and with the provider; that originals keep their location data. design.md sections 4, 6 and 12: the folder in the layout, the snapshot flag, and no change to the host-tables sentence at :527. clients.md: what each client can do, and that a server install offers no attaching yet. charts README: the same one sentence. One tests/ducks case where a vision model reads a known word from a screenshot; the harness send needs picture support. Delete the plan file from .agents/plans once built.

Tests: `task test:ai` case passes with a vision model; docs match the shipped limits.

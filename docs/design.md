# DUCCS design

How DUCCS (Ducks Under Central Command) is built, and why. Code comments cite this file as `§N`, meaning
the numbered sections under [Architecture](#architecture). **Never renumber or reuse a section number,
or a step number inside one.** An obsolete section keeps its number and says so.

Where this file and the code disagree, the code is right and this file has a bug. Behavior the types
suggest but the code does not carry out is marked **Not wired**; the open work is in `tk`.

Other documents own their subject and are not repeated here:

| Subject | Document |
|---|---|
| Running the app, command line, terminal and MCP clients | [README](../README.md) |
| Writing a plugin: manifest, registrations, hooks, views, published pages | [plugin-authoring.md](plugin-authoring.md) |
| Duck definition files, folders, adding a marketplace | [duck-files.md](duck-files.md) |
| Local and production storage, library files, provider keys | [storage.md](storage.md) |
| The coding workspace and private selections | [coding.md](coding.md) |
| Production server, sign-in, Helm | [deployment.md](deployment.md) |

## Overview

DUCCS is a chat app where a group of ducks helps you think through your own code. The product rules:

- **Ducks nudge; they do not hand over the answer.** Read-only is the concept, held by the ducks'
  prompts, not a hard limit: a duck can write where you grant it (§7).
- **Answers are rendered.** The product lives on what it can show: diagrams, diffs, tables, interactive
  pages. Duck output goes into messages and pages, not into your project.
- **Prompts carry behavior**, so they can be inspected, tried and rolled back (§8).
- **Nothing is hardcoded for one duck.** A duck that knows one website is an ordinary duck with the
  `website` capability. The product is the means to build and share ducks.
- **The core is thin and has no interface of its own.** Capabilities are plugins; every client uses the
  same operations.
- **No sandbox.** Plugins and a duck's shell run with your permissions. Grants decide what a duck is
  offered; they do not contain hostile code.

Words used throughout:

| Word | Meaning |
|---|---|
| duck | An agent: a model driven by a prompt or, rarely, plain code (§3) |
| room | One conversation with its ducks and tabs. Its kind is a channel or a direct message |
| channel | A room you name and choose the ducks of. A room stored without a kind is one |
| direct message | A room with exactly one duck. Each duck has at most one |
| tab, page | Something shown beside the chat (§6) |
| surface | A versioned body a renderer draws, in a message or in a tab (§6) |
| capability | A grant: tools, prompt text and settings a duck can hold (§3) |
| skill | A folder with a `SKILL.md` a duck can read (§7) |
| routine | A saved instruction with a trigger (§3) |
| turn | One run of a duck, from its input to its final answer |
| conversation | One duck's history in one room, kept by the engine (§5) |
| wake, delivery | Choosing a duck for an event, and the stored row that records it (§4) |

Saving files is not a duck's work. The files tab, watching and edit cards belong to the channel; the
system is their author.

## Non-Functional Requirements

Every limit is a named constant with its unit and reason in
[`limits.ts`](../packages/contracts/src/limits.ts), and nothing else declares one. Two are targets, not
enforced: the unread mark within about 1 s of a save, and a duck's first rendered part within about 8 s.
Several other constants there have no reader yet (tk-mccr).

## Critical User Journeys (CUJs)

### CUJ 1: A save becomes a rendered answer

You save a watched file. The channel shows an unread mark and an edit card with the diff, and a duck
whose file patterns match answers in the channel, where you can reply (§4).

### CUJ 2: Install a skill and attach it to a duck

You install a skill from a git address or folder. A duck that has it sees its name and description in
the prompt and opens the folder when needed (§7, §9).

### CUJ 3: A duck builds a canvas and you comment on an element

A canvas page appears when the duck first writes one. A comment names one element of it (§6).

### CUJ 4: Iterate a prompt and roll it back

You try an edited prompt against a recorded change, and return to an older version if it is worse (§8).

### CUJ 5: Save a surface to a folder

A message or page is written as a markdown note in a folder you chose (§10).

## Architecture

### 1. System shape

One Bun process, the core, holds all state and logic. The web app, the desktop window, the terminal, the
command line and MCP are clients of it (§11).

```mermaid
flowchart TD
  clients["web · desktop · tui · cli · mcp"] --> hub["client connection"]
  hub --> core["core: rooms, ducks, hooks, operations"]
  plugins["plugins"] --> core
  core --> port["engine port"]
  port --> pi["engine-pi"]
  pi --> db[("SQLite or PostgreSQL")]
  core --> db
```

The core has seven parts: plugin host and hook bus (§2), duck registry and routing (§3, §4), rooms with
their members, tabs, unread marks, log and surfaces (§6), operations, the client connection (§11), document storage (§12), and the engine port
(§5). It opens no file, builds no engine and reads no environment. The composition root,
`packages/app`, decides those and hands them in.

| Package | May import from the workspace |
|---|---|
| `packages/contracts` | nothing |
| `packages/core`, `packages/engine-pi`, `packages/client` | contracts |
| `packages/ui` | contracts, client |
| `packages/app` | contracts, client, core, engine-pi and the plugins it composes |
| `plugins/*` | contracts; a plugin with a view also imports ui. Never the core or another plugin |
| `apps/web` | contracts, client, ui |
| `apps/cli`, `apps/mcp`, `apps/tui` | app and contracts; tui also client |
| `apps/desktop` | nothing: it starts the core as a process |

Local app data lives in one folder per user ([where](../README.md#storage-modes)):
`duck.db`, `duck.lock`, `skills/`, `plugins/`, `ducks/<duck>/home`, `rooms/<room>/work`, `pub/` and
`market/`. The files a person may edit by hand, settings and duck definitions, live in a separate
[config folder](duck-files.md#local-folders). Production has no data folder.

When it is ready, a launcher prints one line, `ducc: <url>`. The desktop shell reads its address there.

### 2. Plugins and hooks

A plugin is a folder with a `plugin.json` and one module that returns its registrations as data. It
loads whole or not at all: every registration is checked before any is committed, and a refusal is a
line in the load report. Installed folders load before bundled ones, so an installed plugin replaces the
bundled one with the same id.

The registration kinds, in order: `drivers`, `tools`, `capabilities`, `renderers`, `tabTypes`,
`triggers`, `promptSections`, `saveTargets`, `marketSources`, `providers`, `hooks`, `tasks`.
[plugin-authoring.md](plugin-authoring.md#what-you-can-register) describes each kind, `CoreServices` and
every hook with its payload.

A plugin receives `CoreServices` and nothing else: no database handle, router or transaction.

Rules the hook bus keeps:

- Handlers of one hook run in series, in registration order. Each gets the draft the last one left;
  objects merge by key and arrays accumulate. The core commits the draft.
- A handler that throws is logged and skipped. One that outruns `HOOK_DEADLINE_MS` is detached and its
  answer dropped. `files.pick` is exempt, because it waits for a person.
- No hook can deny a tool call. `tool.before` rewrites arguments or parks the call.
- A hook name nobody emits is refused at load.

**Not wired:**

- `promptSections` and `triggers` are accepted, but the core never reads them (tk-5jsv for triggers).
- `CoreServices.state` is documented as durable but is held in memory, so it is lost when the core stops
  (tk-quk). Everything a plugin keeps there is affected: schedule stamps, install records, agent
  sessions and the docs cache.

### 3. The duck

A duck is a spec: one versioned document, `DuckSpec` in
[`duck.ts`](../packages/contracts/src/duck.ts). It is data, not code. Its powers come from capabilities.

| Fields | What they decide |
|---|---|
| `id`, `name`, `title`, `description`, `color` | Who it is. The channel agent reads the description to choose a duck |
| `origin`, `bundled` | Installed or your own. A bundled duck is read-only; you customize a copy |
| `enabled` | Whether it joins new channels by itself. Channels it is already in are unaffected |
| `instructions`, `replyStyle`, `model` | Its prompt and model |
| `blind` | It is told only that something happened, or the words of a message meant for it (§4). No room history or files |
| `skills`, `capabilities` | What it can read and do. Each grant has its own config |
| `caresAbout`, `routines` | What wakes it (§4). Patterns say which kinds of file; the watched files are chosen in the channel |
| `wakesOnDucks`, `wakesDucks` | Whether it hears other ducks, and whether they may hear it. Both off by default |
| `driver` | Set only on a duck that is code |
| `limits` | `maxTurns` bounds rounds of tool calls. `turnTimeoutMs` bounds the whole turn, waiting included |

`limits.budgetUsd`, `limits.duckCallDepth` and `limits.compaction` can be edited but are **not wired**,
and turns always report 0 tokens and $0 (tk-v8h).

Resolving a spec into a running duck happens at the start of every turn, so an edit applies to the next
one:

1. **Prompt.** Sections in order: the base and reply rules in
   [`prompt.ts`](../packages/core/src/ducks/prompt.ts), instructions, reply style, memories, the skills
   index, one section per capability, then whatever `prompt.build` adds.
2. **Tools.** The union of the granted capabilities' tools. When two grants bring the same name, the
   first wins and its config applies.
3. **Model.** The duck's own, else the app default. A missing thinking level comes from the default.
4. **Mounts.** `/work` and `/home` when a grant asks for them, and one `/skills/<name>` per skill (§7).
5. **Driver.** The one the duck names, else the one its model's provider names.
6. **Conversation.** One per duck per room, `<roomId>#<duckId>`. A blind duck has one too.

**Providers.** A provider lists models and names the driver that runs them. The built-in `model` driver
is the engine's own loop (§5). `driver-claude` and `driver-acp`, local only, run the turn in an outside
agent with the same prompt and tools. A code driver can return `PASS_TO_MODEL` to hand its turn to the engine.

**Memories** are a separate document, `duck-memory/<duckId>`, so rolling back a prompt never changes what
a duck learned. You and the duck can both edit them.

**Routines.** A schedule is an interval such as `5m`, never under one minute, or a cron expression. The
`schedule` plugin runs it with the routine's own instruction. Known limits:

- Schedules are read when the core starts, so a changed one needs a restart (tk-ev5x).
- Schedules belong to channels. A duck you only talk to in a direct message never runs them.
- `file` and `comment` routines wake the duck but do not pass it their instruction. A `message` routine
  has no effect.
- A window missed while the core was stopped is not made up.

### 4. From a file save to a reaction

Watching is local only. The `watcher` plugin owns the file system half: seeing, grouping, reading and
diffing. The core owns the other half: cards, unread marks and waking ducks.

1. **Seen.** A file system event is narrowed to the rooms whose watches cover the path.
2. **Card opened.** The first event of a group posts a `running` edit card and marks the tabs unread.
3. **Grouped.** The group settles after 200 ms of quiet, or 2 s at most.
4. **Read and diffed.** In a pool of workers (§11). A file over 1 MB gets a card with no diff.
5. **Card replaced.** The finished card takes the running card's place.
6. **Marked.** The unread marks land in the same commit as the card. If the bytes did not change, the
   running card is removed and nothing wakes.
7. **Fanned out.** The change is recorded, `files.changed` runs, and the router wakes ducks.

Cards are written by the system, never by a duck. Files present when a watch starts are a baseline, not
changes. A watch can be quiet: ducks still react, but no card is posted.

**After a restart** each room compares its files with what it remembers. The 20 most recently changed
are handled as ordinary saves; one message names the rest.

**Who a message reaches.** Every duck in the room that is not blind reads it and decides whether to
answer; a duck with nothing to add replies `[silent]` and nothing is posted. A blind duck hears only a
message that names it. In a direct message every message is for its one duck, blind or not, and the
duck is told to answer each one.

**The channel agent** changes that when a channel turns it on. It is the channel's own member, derived
from the channel's settings, and never a duck in the library. A message then goes to:

1. the ducks it opens by naming, or all of them for `@everyone`;
2. else the ducks already in the thread;
3. else the agent. A quick check scores each duck, and those above the channel's certainty get the
   message with no model call. The check needs an OpenRouter key. With no key, no clear pick or an
   error, the agent's model answers or hands the message off.

**What else wakes a duck:**

- a save, when `caresAbout` or a `file` routine matches; inside a linked folder, the duck's `wake` grant
  on that link decides instead;
- another duck speaking, when both allow it;
- `ask_duck`, an unhandled page action, a `comment` routine, a schedule, or a hook.

**Bounds:**

- A duck runs one turn at a time in a room. Ducks in a room run beside each other, two at once unless
  the channel sets another number, up to eight. Rooms do not hold each other back.
- Questions queue in order, up to 16 per duck and room. Saves and routines share one waiting place, and
  the newest replaces the one waiting.
- A save wakes at most four ducks. Any event wakes at most 32.
- A chain of ducks waking ducks stops at depth 4 and never returns to a duck already in it.
- `ask_duck` goes three deep and refuses a duck already in the chain.

**Deliveries.** Each duck chosen for an event gets a stored row before its turn runs: why it was chosen,
its state and how it ended. After a restart, a message whose turn never began is answered; a turn that
had begun ends as `interrupted`.

### 5. Tool calling

Everything a duck does beyond writing text is a tool call. A tool returns two things: `output`, short
text for the model, and `part`, what the room shows. The contract is
[`tools.ts`](../packages/contracts/src/tools.ts).

The pipeline for every call:

1. **Park.** The engine records the call and waits. It never runs core code.
2. **Validate.** The duck must hold the tool. `tool.before` may rewrite the arguments, which are then
   checked against the tool's schema. A bad call is answered with the reason.
3. **Execute.** The tool may show progress parts. `tool.after` may replace the output or the part. A
   grant that changed during the call stops the turn.
4. **Commit the result.** The output, the part and any document or surface version the call produced are
   delivered together.

The bundled tools. Local-only capabilities are absent from production.

| Capability | Tools | Where |
|---|---|---|
| `blocks` | `post_block` | both |
| `ask` | `ask_user` | both |
| `ducks` | `list_ducks`, `ask_duck` | both |
| `memory` | `remember`, `list_memories`, `edit_memory`, `forget` | both |
| `website` | `site_pages`, `show_page` | both |
| `markdown` | `explain_write` | both |
| `docs` | `docs_fetch`, `docs_quote` | both |
| `canvas` | `canvas_create`, `canvas_patch`, `canvas_read` | both |
| `html` | `publish`, `write_page` | local |
| `workspace` | `read`, `write`, `edit`, `list`, `search` | local |
| `shell` | `bash` | local |
| `files.read` | `read_file`, `list_files`, `search_files` | local |
| `files.watch` | `watch_add`, `watch_remove`, `watch_list` | local |
| `save` | `save` | local |
| `mcp` | `mcp_list`, `mcp_call`, for the one server named in the grant | local |
| `channel-agent` | `hand_off`, for the channel agent only | both |
| `coding.*` | private reads and reviews, see [coding.md](coding.md#sharing-a-selection) | both |

**Waiting.** A tool that returns `park` waits for an answer that arrives as a signal. `ask_duck` uses
this: the asked duck answers in its own conversation in the room, and its words become the output.
`ask_user` parks too, but **no client can answer it**, so the turn runs until its timeout.

**Crashes.** `afterCrash` says whether the engine may run a call again after the process died
(`rerun`) or must report it interrupted (`interrupt`).

**The engine port.** `Engine` in [`engine.ts`](../packages/contracts/src/engine.ts) is the only door to
the agent engine: configure, submit, commit, signal, reset, watch and read. `packages/engine-pi`
implements it over pi-durable and is the only package that imports it. The core drives a turn by reading
the calls the engine parked and answering them until nothing is left to run. A provider error that often
clears by itself (401, 408, 429, 5xx) is retried twice.

**Private turns** carry material you attached to one question. They run in an engine that keeps nothing
on disk, offer only `protected` tools, and publish only their final text. See
[private operations](plugin-authoring.md#private-operations-and-attachments).

### 6. Messages and tabs

A room log is a list of messages. A message has an author (`you`, `system` or a duck), a time and
parts: text, a `tool-<name>` part, or a catalog block. A reply carries `threadRoot`. `refs` name files,
ducks and surfaces. Text is markdown drawn as elements, never as HTML, with `@duck` mentions marked.

**The catalog.** One Zod definition per component in
[`catalog.ts`](../packages/contracts/src/catalog.ts) serves message blocks, both canvas languages and
the prompts. The components, in order: `text`, `summary`, `table`, `stats`, `grid`, `code`, `diff`,
`warning`, `image`, `diagram`, `mermaid`, `slides`, `deck`, `video`, `source`, `surface`, `file`,
`hidden`. A canvas may also use the layouts `section`, `band`, `stack`, `row`, `columns` and `card`.
Each leaves as a `data-<name>` part, except `text`, `file` and `diff`, which is `data-edit`.

**Surfaces.** A surface is a versioned body placed `inline` in a message or in a `tab`. The renderers:

| Renderer | Tab type | Body | How it is edited |
|---|---|---|---|
| `json-render` | `canvas.json-render` | a spec of elements | JSON patches on the spec |
| `openui` | `canvas.openui` | an OpenUI Lang program | statements merged by name |
| `html` | `html` | a folder of files, or the address of an outside site | a whole new version |

Markdown pages (`markdown`) are text stored on the tab itself, with no surface behind them.

How a canvas edit becomes a version:

1. **Checked.** The renderer applies the patch and validates the result against the catalog itself. A
   refusal goes back to the duck as text.
2. **Drafted.** The new body is written as a draft beside the current version. Readers still see the
   current one.
3. **Dropped on failure.** If the call fails, the draft goes and the version stays.
4. **Promoted.** The call's result commits version N+1, its unread mark and the message part together.

The first write of a canvas has nothing to draft over, so it publishes version 1 directly; HTML pages
also publish directly. Old versions stay readable, and only whole versions exist. Bodies are stored once
by content hash.

**Tabs.** The channel's own tabs come first; `files` is the one it has, with no duck behind it. A duck's
tab appears when a call has something to show, never when the duck joins. Its title comes from the call,
else the capability's config. A direct message has no channel tabs: it is the chat and its duck's pages.

**Unread marks.** The chat has a mark of its own, and so has each tab. A room shows a dot while any of
them is unread. Opening a room reads all of them, and so does anything that arrives while the room is on
screen in a visible window.

**A renderer has two halves.** The core half validates, patches and lists element ids. The view half is
the plugin's prebuilt browser module, imported when first needed. A view that fails costs its own tab,
not the room.

**The bridge.** A page reports an *action* or a *comment*, naming surface, version and element.

- An action goes to the `surface.action` hook. If no handler claims it, the duck that owns the page is
  woken with it.
- A comment becomes a message that refers to the surface, and wakes ducks with a `comment` routine.

**Published pages** run their own scripts in a frame, on an origin of their own, so they cannot reach the
app's page, storage or socket. The bridge accepts messages only from a frame holding the nonce it was
given; an outside site never gets one. Origins and content policy are described in
[published pages](plugin-authoring.md#published-pages).

### 7. Duck file system and skills

**A duck's own folders** are mounts. A tool sees only the mounts its duck earned, and a path that leaves
one is refused.

| Mount | Access | Holds |
|---|---|---|
| `/work` | read, write | Scratch space of the room, shared by its ducks. Needs `workspace` |
| `/home` | read, write | What one duck keeps across rooms. Needs `workspace` |
| `/skills/<name>` | read | One attached skill |

The six tools over them are `read`, `write`, `edit`, `list`, `search` and `bash`. Paths are confined for
the file tools only; `bash` starts in `/work` but runs as you.

**Your files** keep their real absolute paths. You link a folder or file to a channel. On each link, a
duck's grant has three parts: `access` (`none`, `read` or `write`), `context` (its text may be shown to
the duck) and `wake`. Linking alone grants nothing and watches nothing. A path is
typed, with completions from the disk, or chosen in the computer's own file dialog. Older watch entries that belong
to no link still work: every duck in the room may read them, and adding one posts a single message
saying so. A watch covers a file, a folder's whole subtree or a glob; names starting with a dot must be
spelled out. The app's own data folder can never be watched or read. The rules live in
[`watch-paths.ts`](../packages/contracts/src/watch-paths.ts) and
[`workspace.ts`](../packages/contracts/src/workspace.ts).

Files kept in the database, and mentioning a file in a message, are described in
[storage.md](storage.md#edit-and-share-files).

**Skills** use the Agent Skills format: a folder with a `SKILL.md`. Only the name and description enter
the prompt. The duck opens the rest with `read`, so it needs `workspace`.

**Node scripts** in skills run on Bun through a shim, `plugins/capabilities/bin/node`. The shim
translates `--version`, `--test` and `--check`, passes on flags Bun shares, and refuses any other
leading flag, so a check can never turn into a run.

### 8. Prompt workshop

| Feature | What it does |
|---|---|
| Full prompt | Shows the resolved system text, each section's source, and the tools |
| Replay | Runs a duck, saved or edited, on a recorded change in a scratch conversation |
| History | Every save of a spec is a version. Rollback writes an old one forward as the newest |
| Steps | On a duck's message: what it thought and the tools it ran |
| Reaction record | The ended deliveries of §4: why a duck was chosen, what `duck.wake` answered, timings |

A replay posts no message and wakes nobody. **Its tools run for real**: each capability declares a
`replay` policy (`real`, `recorded` or `refused`), but nothing reads it. A replayed duck can write
files, run commands and create pages.

Changes and ended deliveries are kept for 30 days; lists show the newest 50. The full prompt does not
include memories or sections added by `prompt.build`, and its token estimate is always 0.

The debug views show live queues, waits and traces. They open from one button, switched on in Settings.

### 9. Marketplace

The marketplace is local only. A catalog row describes a duck, a skill or a plugin and points at its
source; the row itself is not code. The `market` plugin registers three sources, listed as one:

| Source | Lists |
|---|---|
| `folders` | Your definition folders |
| `shipped` | The duck files in `plugins/market/definitions/ducks` |
| `bundled` | `plugins/market/catalog.json`, and any address you paste |

[duck-files.md](duck-files.md) covers definition files, precedence between folders and how bundled ducks
are updated.

- **Kind** is read from the fetched tree: `SKILL.md`, `plugin.json` or a duck spec. More than one is
  refused.
- **Inspect before install.** What an entry needs comes from its fetched source, never from the catalog.
- **Commit.** An install records the commit it used; for a plain folder, a digest of its files. A
  reviewed install is refused if the source moved since.
- **Install** copies a skill or plugin folder into the data folder, or saves a duck's spec. A plugin
  loads at once and runs inside the core; one that does not load is removed.
- **Tier** is `featured`, `verified` or `community`. Only a featured row carries a preview. A pasted
  address is always `community`.

There is no publishing to a shared catalog. `duck.export` produces the shape a catalog row carries.

Known gaps: install records are lost when the core stops (tk-quk), the web app does not list installed
skills and plugins (tk-kaf), previews are prepared but not shown (tk-s8ix), and a duck cannot be deleted
(tk-f4xb).

### 10. Saving to a folder, and editing a file

**Save targets.** A target receives a message's parts, or one surface version with its body, and answers
with the path it wrote. The bundled `markdown` target writes a note with front matter into the folder
set at `saveFolders.markdown`, and copies a published page beside it. Point it at an Obsidian vault and
that is the Obsidian integration. An existing note is never overwritten.

**File editing.** The interface edits UTF-8 text files up to 1 MiB in linked or watched places. A save
names the text it started from and is refused if the disk changed since. The watcher sees it like any
other save. The editor and its tools are described in [coding.md](coding.md).

### 11. Clients and settings

**Operations.** Every command is declared once in
[`operation.ts`](../packages/contracts/src/operation.ts) with its schemas and the clients that may use
it: `web`, `cli`, `mcp` or `tui`. Plugins can define more. The README shows
[how to add one](../README.md#add-an-operation-once).

**The wire.** A client sends commands and receives replies on one connection
([`wire.ts`](../packages/contracts/src/wire.ts)). A web client also receives four events: `snapshot`,
then `patch` for each commit, `progress` for parts of a running turn, and `turn` when one starts or
settles. A connection gets messages only for the room it opened, plus what the shell shows for all
rooms. After a reconnect it reads a new snapshot.

**Starting and attaching.** The first local client starts the core, and later ones attach over a private
local socket. The core stops after the last client leaves and its work is done, so nothing runs in the
background. The one exception is a desktop update, which ends the core with whatever is connected, because the
build it runs from is being replaced. A production server runs until it is stopped.

**Credentials.** The first frame must carry a token. Locally, the web token exists only in memory and in
the printed address; the local socket's key is in `duck.lock`, readable only by you. Production sign-in
is in [deployment.md](deployment.md).

**Servers.** The web host serves the app and its socket on one loopback port, and published pages on a
second (§6). It serves one verified web release, and a loaded window keeps the release it started with.

**Off the event loop.** Diffs run in two workers, so a large file does not hold up a turn. Work inside
one connection is capped, and cancelling never waits for a free place.

**Settings.** Locally they are `settings.json` in the config folder, and in production a document.
Provider keys are never part of them; see
[provider API keys](storage.md#provider-api-keys). The list of MCP servers in Settings is **not wired**:
a duck uses the server written in its own `mcp` grant.

**Interface rules.**

- React with Tamagui, one theme in `packages/ui/src/theme.ts`, light and dark.
- A channel's ducks are managed in the channel. A new channel starts with the enabled ducks.
- Direct messages are listed under the channels, by their duck's current name. One opens from the list's
  + or with Message on the duck's settings sheet. `room.direct.open` is the only operation that makes one.
- A direct message is not private. Every client sees it like any other room, and what the duck remembers
  from it goes with the duck into its channels (§3).
- Notification is a mark inside the app: an unread dot on the room and its tabs. There are no system
  notifications.
- Words fit the screen. Long paths are shortened or wrapped, with no sideways scrolling.

**Desktop (cited as Stage 10).** The Tauri shell starts the core, reads the printed address and opens a
window on it. The token is never written to a file, put on a command line or logged.

### 12. Storage and the one writer

One database holds everything: the engine's tables, prefixed `pi`, and the core's. Locally that is
SQLite in `duck.db`; in production, PostgreSQL. [storage.md](storage.md) compares the two modes.

- **One connection.** The composition root opens it once and shares it, so a tool result, its message
  and its surface version can commit together.
- **One writer.** Locally, `duck.lock` refuses a second core before the database is opened; a lock left
  by a dead process is taken over. In production the database session holds the lock.
- **Durability.** SQLite runs in WAL mode with `synchronous = NORMAL`: a commit survives the process
  dying, but the newest may be lost on power failure.
- **Start order.** Lock, open, migrate, load plugins, then serve clients. A failure before the plugins
  stops the start. A plugin that fails is reported locally, and stops a production start.

**Documents** are versioned bodies written through the engine. They are what clients receive. The kinds:
`room`, `tab`, `unread`, `room-log-segment`, `room-log-index`, `room-watch`, `workspaces`,
`library-file`, `surface`, `duck-spec`, `duck-memory`, `duck-budget`, `settings`, `skill`, `plugin`,
`market-catalog` and `library-content`. The last is never streamed to clients. Nothing writes
`duck-budget`, `skill`, `plugin` or `market-catalog` yet.

**Host tables** hold what no client renders: surface bodies by hash, deliveries, and the watcher's
memory (remembered files, open cards, recorded changes).

**The room log is segmented** so that an append rewrites one segment, not the whole room. A segment
closes at 200 messages or 256 KB. The index lists the segments and holds the room's last line, which is
all the sidebar needs.

**Migrations** run in one transaction. The local file is first copied beside itself as
`duck.db.bak-<n>`, keeping three. A database or document kind newer than the build is refused. The
version row never passes 1, so today every start repeats the later steps and makes a copy.

Nothing removes surface bodies or published pages that are no longer used.

### 13. Claims, and what settled them

What the design needs from its engine, and the test that checks it:

| Claim | Checked by |
|---|---|
| A parked call, and an unfinished tool that may run again, survive `kill -9` | `packages/engine-pi/src/restart.test.ts` |
| The engine works against a real model provider | `packages/engine-pi/src/real-provider.test.ts` |

The core does not call the engine's own recovery (`Engine.resume`) at start; it relies on the stored
deliveries (§4).

## Settled decisions

Choices that would otherwise be reopened, with the reason:

| Decision | Why |
|---|---|
| Bun for the core, with no Node fallback | One runtime to ship; the engine runs on it unmodified |
| React with Tamagui | One component set serves messages, both canvas languages and all views |
| json-render and OpenUI, plus HTML | Each suits different material. A grant picks the canvas language |
| pi-durable behind a port | It provides durable conversations and waiting. The port keeps it replaceable |
| No sandbox, and no approval prompt per tool call | Installing a plugin or granting a shell is the act of trust |
| Ducks react by themselves, and can also be chosen | Patterns cost no model call; an agent can judge what patterns cannot |
| Nothing runs with every client closed | No background process to manage. Ducks catch up on reopening |
| Whole-surface versions only | "What did the model see" has one answer |
| Markdown files, not an Obsidian connector | A folder is enough, and there is no sync to maintain |
| Ducks install once for the app | Channels then choose from the library |
| A direct message is a kind of room, one per duck | The log, queue, threads and conversations work as they are. Clearing the chat starts over |

The original build plan, its numbered stages and its spikes are finished and were removed. Git history
has them.

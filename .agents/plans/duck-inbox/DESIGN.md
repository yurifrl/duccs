# Duck Legion

*   **Author:** Yuri
*   **Status:** Draft
*   **Date:** 2026-12-06

--------------------------------------------------------------------------------

## Overview

Duck Legion is a chat app where a group of ducks helps you think through your own code. A **duck** is an
agent in the app: a model driven by a prompt, or plain code such as a file watcher. Ducks read your code
and talk about it: they explain, they render diagrams, they ask questions. By design they do not write
your code for you, and their prompts hold that.

A **room** is a chat with a name and a set of ducks. When you save a file, the ducks that watch it react
within seconds and post into the room.

A duck speaks in two places. A message is a reply in the chat and stays inside the message design. A
**tab** is a page beside the chat that a duck owns; tabs have types, and the type says what the tab can
show. A **canvas** is a tab whose body is a page the duck builds and revises, rendered by json-render or
OpenUI; the renderer is fixed per duck in its spec. An HTML tab shows a self-contained page, or an
outside website's page in a frame.

A **skill** is a folder in the Agent Skills format — a `SKILL.md` plus any scripts and files — that
teaches a duck something. A **routine** is a saved instruction plus a trigger: a schedule, a file change,
a comment or a new message. A **plugin** is code that extends the core. The app is plugin-first: the core
is thin, and ducks, skills and plugins attach to it.

The **marketplace** lists ducks, skills and plugins. Featured skills show what rich output looks like,
and any skill installs from its source. A duck, a skill or a code plugin installs once into the app's
data folder and is then available to every room.

The app runs as a Tauri desktop app, and as a web app served by the same core process. The core is
detached from any interface: the React app is one client of it. Model keys come from the system
environment or from a config page, as in omp (the terminal coding agent). The app is Duck Legion; its
data lives in one folder per user, the one this platform keeps app data in (§12).

**Names from outside this document.** *Bun* is the JavaScript runtime the core runs on (§13, Stage 0).
*Tauri* is the desktop shell that hosts the app window. *pi-durable* (`@earendil-works/pi-durable`) is
the agent engine we use: it owns conversations, model turns, tool calls, waiting and storage, and the
port in §5 is the only door to it. *json-render* (`@json-render/core`, `@json-render/react`) renders a
JSON spec of elements; *OpenUI* (`@openui` packages) renders lines of OpenUI Lang. *MCP* (Model Context
Protocol) is the standard a connected tool server speaks. All of them render the same catalog (§6).

## The Problem

A person learning something hard in their own code loses the lesson in two ways. An answer handed over
ends the thinking: you get the result and not the understanding. And most answers arrive as text, which
cannot show structure, flow, a diff or a state.

The file-aware tools we looked at are coding assistants: they answer by writing the code for you. None of
them turns a save into a step toward your own conclusion.

Duck Legion takes the other position. Ducks read your code and react to the files you save, and they answer
with rendered material — diffs, diagrams, tables, interactive pages — built to make you do the last step.

## Goals

*   **Every answer renders.** Every answer a duck gives carries at least one rendered element from the
    catalog in §6; text alone is not a complete answer.
*   **The done criterion.** You save a file; within about a second a mark inside the app (an unread dot
    on the room and tab) tells you ducks reacted to that change; the reaction carries rendered elements;
    you reply to the ducks right there.
*   **Ducks explain; they do not write your code.** The interface itself can open and edit your files.
*   **Duck output renders into the interface.** Whatever a duck makes appears in a message or a canvas,
    not in your project files.
*   **Three canvas renderers.** json-render, OpenUI and HTML all ship as canvas renderers; markdown is a
    plain tab type. A duck picks its canvas renderer in its duck sheet (the duck's settings page).
*   **A code plugin can add a surface to the client.** A plugin that registers a tab type or a renderer
    ships one prebuilt browser ES module as its view half; the app loads it, so an installed plugin can
    add a new kind of tab, not only new server behavior.
*   **Ducks get the agent harness.** Files, a shell, skills and a private file system to build in.
*   **Prompts set behavior, and they are editable.** You can write a duck's prompt and iterate on it:
    read the full prompt a duck receives, try a prompt against a recorded file change, keep a version
    history with rollback, and see why a duck did or did not react to a change. A code duck's behavior is
    its code; its prompt is the note beside it.
*   **Every agent is a duck, and a duck need not be AI.** A duck can be plain code: the file watcher is a
    system duck that notices a save and writes the edit card. There is one kind of duck; "blind" — a turn
    that receives only the instruction, not the room — is a setting in its sheet.
*   **Both ways of reacting to a save.** A duck can declare what it cares about and react by itself, and
    orchestrator ducks can call others. Every duck describes what it can do, so an orchestrator knows
    which duck to call.
*   **Typed tabs.** Tabs have types that say what they can show: canvas with json-render, canvas with
    OpenUI, HTML, markdown and files — the five in §6. Some ducks manage tabs. The default is one duck,
    one tab; a duck can be given more. A message can also be json-render, OpenUI or HTML, but it stays
    within the message design; the canvas tab is where a duck expresses itself freely.
*   **One skill definition.** A skill installs into the app and becomes available to ducks; one skill
    can sit on many ducks.
*   **A marketplace.** Ducks, featured skills and code plugins. Any skill installs from its source, and
    install from a link is in this release's scope.
*   **The tools to build ducks like unseel, not unseel itself.** unseel (a duck that reads one website and
    shows its pages) is an example, not a deliverable and never hardcoded. The duck creation system must
    let the author build a duck that knows a website and shows its pages in a frame, and the marketplace
    system must let that duck be listed. The same holds for skills: anatomy (a skill that documents a
    codebase) is an example of a skill installed from its source.
*   **Routines.** A saved instruction plus any trigger: a schedule, a file change, a comment or a new
    message (`message` is a kind a plugin registers, §3).
*   **Saving for later.** What a duck saves — a message or a published page — is written as markdown into
    a folder you choose. Point that folder at an Obsidian vault and it is the Obsidian integration.
*   **Two ways to run.** The Tauri desktop app, and a web app served by the same core process.
*   **The core is detached from any interface.** The React app is one client. A terminal interface can
    be added later without changing the core.
*   **Plugin-first and thin.** The core is thin; its internal interfaces are hooks that agents and
    extensions plug into, the way the pi agent harness handles extensions.
*   **Model keys.** Read from the system environment, or entered on a config page, as in omp (the terminal
    coding agent).

## Non-Goals

*   **No sandbox, guardrails, permission or approval machinery, for ducks or for installed plugins.**
    Ducks do not write your code, and their prompts hold that; nothing in the system enforces it.
*   **No reduced first version.** The product ships as a full feature.
*   **Nothing runs while the window is closed.** Ducks catch up on changes when the app is reopened.
*   **Publishing to a shared catalog.** Publishing ducks or skills to a shared catalog is decided later.
    Install from a link is in this release's scope.

## Non-Functional Requirements

One number per limit, stated once. Every figure below is the one its section implements.

| Requirement | Target | Where it is implemented |
|---|---|---|
| Mark latency | About 1 s after the first save of a group, measured by Stage 3's check | §4 steps 2–3 |
| First rendered element | About 8 s from the save at the tail | §4 promise |
| Save-group ceiling | 2 s; a group never withholds the mark until it settles | §4 grouping |
| Hook deadline | 250 ms per handler; an overrun is detached and its decision dropped | §2 |
| Event-loop budget | No commit does more than a few milliseconds of work on the loop | §11 |
| Diff work | Files up to 1 MB, in a two-worker `Worker` pool; a larger file is a change record with no diff | §4, §11 |
| Room-log segment | 200 messages or 256 KB, whichever comes first | §12 |
| Wake chain | 32 wakes per causality, depth 4, visited set | §4 |
| Duck-to-duck calls | Depth 3, one call at a time per duck, 120 s per call | §3, §4 |
| Fan-out per save | `fanOutPerSave`: 1 for a new room, up to 4 | §4 |
| Turns at once per room | 2 ducks run a turn in one room at the same time; the next starts when a place frees | §4 |
| Active-work timeout | `turnTimeoutMs`; a parked question is not active work | §3, §4 |
| Catch-up | At most 20 files per room per reopen, one digest message naming the rest | §4 |
| SQLite busy timeout | 5000 ms, one connection, one prefix | §12 |
| Durability | A commit survives process death; the newest commit may be lost on power loss | §12 |
| Tokens per turn | A turn stops at the model's output limit; spend is bounded per duck by `budgetUsd` and per room by the room switch | §3, §4 |
| Recovery | Startup rebuilds a room-log segment from the entries; nothing else is reconstructed from guesses | §12 |
| Concurrency | One core process per database, enforced by a lock file | §12 |
| Compatibility | Bun 1.4.4 or newer; macOS arm64 is the tested platform | the build's `engines.bun`; Stage 0 runs on 1.4.4 |
| Privacy | Model keys come from the environment or the config page and are never sent anywhere but the chosen provider | §11 |

## Open Questions

None. Every design question the author raised is decided and recorded in `PLAN.md` ("Open points: None").
What remains unknown is technical, and §13 lists each item with the check that settles it.

## Critical User Journeys (CUJs)

### CUJ 1: A save becomes a rendered answer

**Given** a room with a watched file and a duck whose `caresAbout` matches its path,
**When** you save the file,
**Then** within about a second the room and its tab show an unread mark, the room shows an edit card
with a diff, and the duck posts a message carrying at least one rendered element.

Check: save a watched file; the mark appears; the edit card shows the diff; a rendered part follows within
about eight seconds.

### CUJ 2: Install a skill and attach it to a duck

**Given** a git URL for a skill folder,
**When** you paste it into the market search, install it, and attach it in the duck sheet,
**Then** the skill is installed at its pinned commit, the duck's prompt lists it by name and one line, and
the duck reads `SKILL.md` when a question needs it.

Check: install from the URL; attach; ask something the skill answers; the duck's answer follows the skill.

### CUJ 3: A duck builds a canvas and you comment on an element

**Given** a duck with the `canvas` capability,
**When** you ask it for a diagram,
**Then** a canvas tab appears and fills in while the turn runs, and you can select an element and comment
on it without waiting for a model turn.

Check: the tab renders; the comment lands on the element; the duck replies in the room.

### CUJ 4: Iterate a prompt and roll it back

**Given** a room with recorded changes,
**When** you edit a duck's prompt in the workshop and replay a recorded change,
**Then** the workshop shows the parts the new prompt would have posted, the room stays unchanged, and the
version list keeps every version.

Check: a replay posts nothing; the new version is listed; rollback writes the old version forward as a
new one.

### CUJ 5: Save a surface to a folder

**Given** a rendered surface in a message or a tab,
**When** you save it,
**Then** a markdown file with front matter and fenced blocks appears in the folder you chose, and the place
it came from shows where it went.

Check: the file exists, opens as markdown, and the saved record names its path.

## Technical Plan (Architecture)

### 1. System shape

One Bun process holds all state and logic. It runs on the same machine as the interface and is started
by the desktop shell, or by hand when the app is opened in a browser. The React app is a client of it.
The core has seven parts and nothing else.

**One data folder per user, and no project folder.** The app keeps everything it stores in one folder
per user: `~/Library/Application Support/Duck Legion` on macOS, `%APPDATA%/Duck Legion` on Windows, and
`$XDG_DATA_HOME/duck-legion` (else `~/.local/share/duck-legion`) elsewhere, with `DUCK_DATA_DIR` naming it
instead when a caller does. Inside it live the database `duck.db`, `skills/`, `plugins/`,
`ducks/<duck>/home/`, `rooms/<room>/work/<duck>/`, `rooms/<room>/pub/`, `market/` and `settings.json`; the
core is handed that folder and resolves nothing else. A watch-list entry is a full path anywhere on the
computer — a file, a folder's whole subtree, or a glob — and change records, cards, `files.read` and
`files.search` all name files the same way. A room's list grows from the app or from the machine's own file
dialog: the core opens it for `files.pick` and adds what the person chose, still as full paths. Duck mounts are
subfolders of the data folder, so the database sits outside every mount without being moved elsewhere (§12).

| Part | What it is |
|---|---|
| Plugin host | Loads plugin modules at start and at install, and holds what each registered. |
| Hook bus | Named hooks the core emits; plugins subscribe and return decisions over the data the core already holds. |
| Duck registry | Duck specs as versioned documents, the resolution of a spec into a running duck, and routing: which ducks react to an event. |
| Room log | Append-only messages with parts, per room, plus rooms, members, tabs and unread marks. |
| Engine port | One small interface to the agent engine over our own types: configure, submit, commit, signal, watch, resume. The composition root builds the implementation (§5, §12). |
| Storage | One SQLite file opened once through the package's own database facade; the engine's entries and documents live on that same handle under a table prefix (§12). |
| Client connection | One local socket per client: snapshots and patches out, commands in. |

What the core does not contain: any tool, any renderer, any tab type, any trigger, any file watching,
the marketplace, skills, save targets, or a call to a model provider. It holds no prompt text of its own
either: the base rules ("nudge, never answer") are a bundled `promptSections` registration loaded first,
like every other section. The app ships bundled plugins that supply all of the rest, and they load
through the same host as a plugin you write.

```text
  Tauri window (React)      browser tab        a terminal client, as another client
          \                    |                        /
           \______ one client connection, one token __/
                             |
                    ┌────────┴────────┐
                    │      core       │
                    └────────┬────────┘
   plugin host · hook bus · duck registry · room log · engine port · storage · client connection
                             │
   ┌──────────┬──────────────┼───────────────┬────────────────┐
 model      file           canvas          marketplace      save targets
 driver     watcher        renderers       sources          (a folder, Obsidian)
```

Who calls whom: the interface sends commands and reads state; it never runs a duck or a tool. The core
receives a command, writes what it can commit, and calls the hook bus. A hook returns a decision; the
core commits it or submits a turn through the engine port. The engine calls tools; a tool may render a
part, park on a wait, or write a document. Everything a person sees is read back from storage.

**Words used throughout.** A **room** is one conversation with a set of ducks and its tabs. A **turn**
is one model response and the tool calls it makes; a **run** is the turns from one input to its final
answer; a **conversation** is one duck's whole history in one room, kept by the engine (§5). A **wake**
is the router choosing a duck for an event. The **room digest** is the compact state a turn's input
carries instead of the whole room: the room's members, its tabs, its watch list and the newest messages,
capped at 4 KB, built by the model driver (§5). The **catch-up digest message** is a different thing: the
one message the watcher posts after a reopen, naming what changed while the window was closed (§4). A
**task** is durable engine work that outlives a turn, such as the watcher. A **duck sheet** is the panel
where you edit a duck's spec. A **watch list** is a room's set of file paths and globs the core watches
(§4).

### 2. Plugins and hooks

A plugin is a folder with a `plugin.json` manifest and one module. The manifest names the plugin, its
version and the app version it needs (`appVersion`); the host refuses a plugin whose requirement this build
does not meet. The module exports one function that returns its registrations; registering is data, and the
host decides what to do with each kind.

```ts
type Plugin = {
  id: string; name: string; version: string; appVersion: string
  view?: string                        // one prebuilt browser ES module in the plugin folder, served as a static file and loaded with `import()` (§6)
  registers?: {
    drivers?: DuckDriver[]               // how a duck runs: a model loop, or code
    tools?: Tool[]
    capabilities?: Capability[]          // tools + prompt section + optional tab type
    renderers?: Renderer[]               // core half and view half
    tabTypes?: TabType[]
    triggers?: TriggerKind[]             // a new reason for a duck to wake
    promptSections?: PromptSection[]
    saveTargets?: SaveTarget[]
    marketSources?: MarketSource[]
    providers?: ProviderSource[]         // where providers come from: what a duck's brain runs on
    hooks?: HookSubscription[]
    tasks?: TaskDefinition[]             // durable work the engine runs, such as the watcher
  }
}
```

**The twelve registration kinds.** Each has a type in `packages/contracts` and a bundled plugin that
registers one, so none is declared without a user.

| Kind | The type, in one line | Who registers one |
|---|---|---|
| `drivers` | a `DuckDriver`: how a duck runs, a model loop or code | `driver-model` (a model loop), `watcher` (code); a third party may add one |
| `tools` | a `Tool`: the row shape of §5's tool table | the capability plugin that owns it |
| `capabilities` | a `Capability`: its tools, a prompt section, optionally a tab type | `capabilities`; the core adds one per connected MCP server (§11) |
| `renderers` | a `Renderer`: the core half of a catalog type, its schema and validators (§6) | `render-json-render`, `render-openui`, `render-html` |
| `tabTypes` | a `TabType`: who owns the tab, and for a canvas tab which renderer fills it (§6) | `render-json-render`, `render-openui`, `render-html`, `capabilities` (`markdown`), `watcher` (`files`) |
| `triggers` | a `TriggerKind`: `schedule`, `file`, `comment` or `message` (§3) | `schedule`, `watcher`, the core |
| `promptSections` | a `PromptSection`: a named block of prompt text with a place in the order (§3) | `driver-model` (the base rules), `capabilities` |
| `saveTargets` | a `SaveTarget`: takes markdown and a body and writes it (§10) | `save-markdown` |
| `marketSources` | a `MarketSource`: where catalog entries are read from (§9) | `market` |
| `providers` | a `ProviderSource`: the providers it offers right now, with the driver each names (§3) | the composition root (the engine's own catalog), `driver-claude` |
| `hooks` | a `HookSubscription`: one hook name and one handler | any plugin |
| `tasks` | a `TaskDefinition`: durable work the engine runs (§5) | `watcher`, `schedule` |

`view` is not a registration: it is the one client module a plugin adds (§6).

**What a plugin is handed.** The host gives a plugin `CoreServices` and nothing else, and the type lives
in `packages/contracts/src/plugin.ts`; every member is listed here:

```ts
type CoreServices = {
  ids: { drivers: string[]; tools: string[]; capabilities: string[]; renderers: string[]
         tabTypes: string[]; triggers: string[]; promptSections: string[]; saveTargets: string[]
         marketSources: string[]; providers: string[]; hooks: string[]; tasks: string[] }   // as the host resolved them
  engine: Engine                  // the engine port (§5): submit, commit, signal, watch, resume
  pages: PageServer               // serves a plugin's own files and folders (§6, §9)
  unload: () => void              // called once, when the plugin is replaced or removed
}
```

It holds no database handle and no path to the database file, so an installed plugin cannot open or move
`duck.db` (§12). The ids are how a handler addresses what its own plugin registered: a `duck.wake`
handler asks whether the waking duck's spec turns on its tab type, and `prompt.build` adds the section it
registered. The host calls `unload` when the plugin is replaced or removed. A plugin can still run code
with your permissions, which is what the no-sandbox non-goal means (see Non-Goals).

**A plugin's view half.** A plugin that registers a renderer or a tab type carries one prebuilt browser ES
module in its folder, named by the manifest's `view`. The page server serves it as a static file and the
client loads it with `import()` the first time the plugin's tab type is used: no install-time bundling and no
rebuild of the app. A bundled plugin's module is built with the app and registered the same way, so one
mechanism serves both (§6); the module imports `react` and `packages/ui` from import maps the page shell
declares.

**The hook bus.** A hook has a name, a payload the core passes, and an optional return. Handlers run in
series; each receives the draft the previous one returned, and `undefined` leaves it unchanged. That is
`AsyncSeriesWaterfallHook` from `tapable`. What we own is the per-hook deadline, the throw isolation and
the room scope. The core commits the final draft.

| Hook | Emitted by | Fires when | The handler receives | It may return |
|---|---|---|---|---|
| `files.changed` | `rooms/changes.ts` | a grouped save is committed | the change record, the rooms whose watch list holds the file | extra ducks to wake, a line for the edit card |
| `files.search` | `client/commands.ts` | the composer sends a `files.search` command | the query, a room's watch list | matches, or nothing |
| `files.pick` | `client/commands.ts` | the app asks for the machine's file dialog | the room | the paths the person chose, or why no dialog ran |
| `room.message.posted` | `rooms/log.ts` | a message commits | the message, the room | ducks to wake |
| `duck.wake` | `ducks/router.ts` | the router has a candidate duck | the spec, the event, the draft input | drop it, replace the input, add ducks |
| `duck.turn.settled` | `engine/session.ts` | a turn ends | the duck, the outcome, tokens and cost | ducks to wake |
| `prompt.build` | `ducks/prompt.ts` | a duck's prompt is assembled | the spec, the sections so far | one more section |
| `tool.before` | `ducks/tool-pipeline.ts` | before a call runs | the call name, the arguments, the duck | rewritten arguments, or a wait |
| `tool.after` | `ducks/tool-pipeline.ts` | after a result exists | the call, the result | a replaced output or part |
| `surface.published` | `rooms/surfaces.ts` | a surface version commits | the surface, the message that carries it | ducks to wake |
| `surface.action` | `client/commands.ts` | an element action crosses the bridge | surface id, version, element id, name, params | an answer to a waiting call, or a wake |
| `surface.comment` | `client/commands.ts` | a comment crosses the bridge | the comment and its element | a wake, and a line for the message |
| `app.opened` | `packages/app/src/compose.ts` | the core starts after the window was closed | the change cursor and the time away | catch-up wakes |

Every emitter above is a file in `packages/core` except `app.opened`, which only the composition root can
emit; `packages/app` therefore calls `core.opened(cursor, awayMs)` once after `resume()`. The core file
that emits is the one that owns the state: the room-log append, the surface commit, the change record and
the command dispatch each own the hook they emit, so no hook fires from the bus itself.

Rules the bus keeps:

- A handler that throws is logged, skipped, and listed on the config page. It never fails a turn.
- A handler has a 250 ms deadline. One that overruns it is detached, not killed: the bus hands its work
  to a durable engine task registered by the same plugin (its `tasks` definition, §5), the hook carries
  on as if the handler returned nothing, and the task finishes by signalling the core through the engine
  port (`signal`), which then emits the follow-up the handler meant to decide — a wake, a line on the
  card. The overrun is listed on the config page with its duration. A handler that needs the network or a
  model call does that work in such a task from the start, so no hook holds a turn open.
- No hook can block a tool. `tool.before` rewrites arguments or parks a call; there is no deny path and
  no approval card anywhere in the system.
- A plugin that registers a hook name nobody emits is reported at load, not ignored.

### 3. The duck

A duck is a spec: one versioned document, edited in the interface. It is data, not code. What it can do
comes from capabilities, which are code: a third party adds behavior by shipping a plugin that registers
capabilities, a driver or a trigger kind.

| Group | Field | Meaning |
|---|---|---|
| Identity | `id`, `name`, `title`, `color`, `origin` | Who it is in a room. `origin` is `system`, `installed` or `custom`. |
| Identity | `description` | One line about what this duck is for. Orchestrators read it to decide whom to call. |
| Loop | `driver` | Set only on a code duck: the id of a plugin driver that runs it with no model. Every other duck runs on the driver its model's provider names. |
| Mind | `instructions`, `replyStyle` | Its prompt, and how it answers. |
| Mind | `model` | Provider, model id, thinking level. Falls back to the app default. |
| Mind | `blind` | True: the turn gets the instruction only. False: it also gets the room and the room's watch files. |
| Knowledge | `memories` | Not a spec field: short facts the duck keeps, in its own versioned document at `duck-memory/<duckId>` (§3, §12). You edit them; the duck may add if granted `memory`. |
| Knowledge | `skills[]` | Installed skill folders, attached by reference. One skill can sit on many ducks. |
| Powers | `capabilities[]` | Granted capability ids, each with its own config. |
| Reach | `caresAbout` | The duck's default routine: the file patterns that make it a candidate when a save lands, run with the duck's own instructions. |
| Reach | `routines[]` | Named instructions with a trigger: a schedule, a file change, a comment, a new message. |
| Reach | `tabs` | The tab types it may own, and how many. One tab per duck by default. |
| Bounds | `limits` | Turns per run, depth of duck-to-duck calls, a timeout for active work in a turn, a spend ceiling in dollars, and when its conversation is compacted. A parked question is not active work. Loop bounds, not permissions. |

```ts
type DuckSpec = {
  id: string; name: string; title: string; description: string
  color: string; origin: "system" | "installed" | "custom"
  driver?: string                          // a code duck only; every other duck's loop follows its provider
  instructions: string; replyStyle?: string; model?: ModelRef
  blind: boolean
  skills: string[]
  capabilities: { id: string; config: unknown }[]
  caresAbout: string[]                    // the default routine's file patterns
  routines: { id: string; name: string; instruction: string; on: Trigger }[]
  tabs: { types: string[]; max: number }   // tab types it may own; at most one canvas renderer (§6)
  limits: {
    maxTurns: number; duckCallDepth: number; turnTimeoutMs: number
    budgetUsd: number                                                 // spend ceiling, §4
    compaction: { reserveTokens: number; keepRecentTokens: number }   // §3
  }
}

// The spec holds what you wrote. Memories and spend are separate documents: duck-memory/<duckId> (§3, §12)
// and duck-budget/<duckId> (§11).

// A reason a duck wakes. The core routes the event and never interprets it; a plugin owns each kind.
type Trigger =
  | { kind: "file"; pattern: string }                  // the save trigger; `caresAbout` is this with the duck's instructions
  | { kind: "schedule"; every: string }                // a schedule expression, parsed by the schedule plugin
  | { kind: "comment"; surface?: string }
  | { kind: "message"; pattern?: string }
  | { kind: string; config: unknown }                  // a kind a plugin registered

type TriggerKind = {
  id: string
  describe(config: unknown): string                    // the one line the duck sheet shows
  validate(config: unknown): unknown                   // the form the sheet and the file reject
}
```

`caresAbout` is not a second matching rule beside routines: it is the default routine, whose `on` is a
file pattern and whose instruction is the duck's own. A duck with routines and no `caresAbout` reacts
only through them.

The duck's memories are a separate versioned document, `duck-memory/<duckId>`, written by the `memory`
and `website` capabilities. Only you can edit the spec, so prompt history and rollback never carry what a
duck learned (§8).

**What a conversation keeps.** The duck's conversation grows until the engine compacts it: older turns
become one summary entry ahead of the turns it keeps. `limits.compaction` sets the two token counts,
`reserveTokens` (how much room a request must leave) and `keepRecentTokens` (how much recent talk
survives whole), and the engine picks the model that writes the summary. Compaction never touches
`duck-memory/<duckId>`: what a duck decided to remember is a document, not a turn. It runs in the
background, so a turn is never blocked on a summary; a provider that answers "too long" triggers one
and the turn retries once.

**Capabilities the app ships as bundled plugins.** Each is a package of tools and a prompt section,
and some register a tab type. A duck is built by switching these on in its sheet and writing its prompt;
nothing is written for one particular duck.

```ts
type Capability = {
  id: string
  tools: Tool[]                     // its tools; §5 lists every one the app ships
  promptSection: string             // what the duck is told it can do
  tabType?: string                  // the tab type it may own, when it registers one
  replay: "real" | "recorded" | "refused"
}
```

| Capability | What it gives the duck |
|---|---|
| `blocks` | Post rich blocks from the catalog (§6) in a message. |
| `canvas` | Own a canvas tab and build or patch it. No config: the renderer comes from the duck's `tabs.types` (§6), and a duck naming two canvas renderers there is refused at save. |
| `html` | Publish a page it built in its folder, and show a page in a frame in a message or an HTML tab. One tool, `show_html { source: { folder } \| { url } }`, so a published folder and an outside address are one code path. |
| `website` | Know one website. Config: the site address. It reads the site's page list into the duck's memories and binds `show_html` to that site. |
| `markdown` | Own a markdown tab. |
| `workspace`, `shell` | Its own files, and a shell that starts in them (§7). |
| `files.read` | Read and search your files. Its reach is the room's watch list (§4): the paths and globs the core watches for that room. |
| `files.watch` | The watcher: a code driver, the watch list, the files tab (§4). |
| `docs` | Fetch and quote configured documentation addresses. `fetch_doc` returns a quote with its URL and title, which is why it is not `show_html`. |
| `ask` | Ask you a question and wait for the answer. |
| `ducks` | See the room's ducks with their descriptions and call one. This is what makes a duck an orchestrator. |
| `memory` | Add to and remove from its own memories. |
| `save` | Save a message or a surface through a save target (§10). |
| `mcp:<server>` | The tools of a connected Model Context Protocol (MCP) server, named in the config page (§11). |

A duck that knows a site and shows its pages, which is what the unseel example needs, is an ordinary
duck with `website` and `html` switched on. A third party adds a capability by shipping a plugin.

A capability declares how its tools behave under replay: `real` (reproduce it for real, like `read_file`),
`recorded` (a recorder renders its part and writes nothing, like publish, save or `ask_duck`), or
`refused` (a readable line). A new capability that declares none is treated as `recorded`, so replay can
never reach an undeclared side effect.

Resolving a spec into a running duck, in this order:

1. **Prompt.** The base rules ("nudge, never answer", a bundled `promptSections` registration loaded
   first), then `instructions` and `replyStyle`, then memories, then the skills index (name and one line
   each), then one section per granted capability, then anything `prompt.build` adds.
2. **Tools.** The union of the granted capabilities' tools, deduplicated by name. Nothing else is
   callable.
3. **Model.** The duck's model, or the app default. The provider it names is what chooses the loop, and a
   provider key comes from the environment first.
4. **Mounts.** Mounts follow grants: `/work` and `/home` come with `workspace`; `/skills/<name>` for each
   attached skill; `/watch` when a file capability is granted, holding the room's watch list: the paths
   and globs the core watches.
5. **Driver.** The driver the model's provider names: the engine's own loop, or the one a source's
   provider names. A code duck names its own driver instead, receives the same input object a model duck
   would and returns parts; it calls no model and spends no tokens.
6. **Conversation.** One per duck per room, held by the engine. `blind` decides how much of the room
   reaches it; the conversation itself is the same shape either way.

An edit re-resolves the duck from its next turn. A version is written on every save, so a prompt can be
rolled back (§8).

### 4. From a file save to a reaction

The watcher is a plugin with a durable task (engine work that survives a restart, §5). It holds a watch
list per room and a change cursor. The path below is the one the done criterion measures.

| Step | Who does it |
|---|---|
| 1. A save is seen | watcher, file system events |
| 2. The mark and a `running` edit card are written | core, on the first event of a group |
| 3. Saves are grouped | watcher: 200 ms of quiet, 2 s ceiling |
| 4. The file is read and diffed | watcher, for files up to 1 MB; a larger file is recorded as a change with no diff, and the card says so |
| 5. The card is replaced in place | room log, when the group settles |
| 6. Unread marks are set | core, in the same commit as step 5 |
| 7. `files.changed` runs | hook bus |
| 8. Ducks are chosen | router, from `caresAbout` and routines, then `duck.wake` |
| 9. Turns are submitted | engine port |
| 10. A duck answers with rendered parts | the duck, first part within a few seconds, more as it builds |

Two promises are the contract, and the save-pipeline stage's check is how they are measured: the mark
appears about one second after the first save of a group, and a model duck's first rendered element about
eight seconds after the save. Step 2 keeps the first promise honest when a group runs to its 2 s ceiling:
the card exists in `running` state before the group settles, and step 5 supersedes it under the same part
id, so the reaction is never finalized before the group settles, and never withheld until then either.
The steps' durations are guidance in the watcher plugin's own doc; they follow the machine.

How a duck is chosen:

- **Declared reach.** A pattern in `caresAbout` (the default routine) or in a routine with a file
  trigger matches the changed path. No model call is involved.
- **Orchestration.** A duck with the `ducks` capability receives the change through `duck.wake`, reads
  the room roster's descriptions, and calls others with `ask_duck`. The call parks; the orchestrator
  does not hold a process while it waits.
- **A duck that answers.** `room.message.posted` and `duck.turn.settled` let a duck react to a reaction,
  which is how a canvas learns that another duck produced something.

Rules for turns:

- **One turn per duck per room.** A second event while a turn runs takes the duck's one queue slot. The
  queue coalesces: the duck's next turn sees the newest event and a count of the ones it missed, never
  an interleaving of two.
- **Ducks answer at the same time.** The ducks one event wakes each run in their own conversation, beside
  each other, and a room runs two turns at once (`MAX_PARALLEL_TURNS_PER_ROOM`, OpenBot's
  `CHANNEL_PARALLEL_LIMIT`); the rest wait in the order they were woken and start as a place frees. Rooms
  do not hold each other back. None of the ducks woken by one event reads what the others answer to it,
  so each gives its own view; they read those answers on the next event. Writes to one room's log run
  one at a time, so two answers that land together are both kept.
- **Fan-out per save.** `fanOutPerSave` is one duck for a new room and up to four, set per room. At most
  that many ducks start per change without a model call; the rest queue behind them and start as slots
  free. The cap is per room and it is a loop bound, not a gate on what a duck may do.
- **One causality, one bound.** Every wake carries the id of what started it: the change, the message,
  the settled turn, the action or the call. The woke count, the chain length and the visited set are kept
  per causality, not per run, so a chain that crosses runs still ends. A chain stops past 32 wakes (a
  setting) or past chain depth 4 (a core constant, `CHAIN_DEPTH`); a wake that revisits a duck already
  visited in its chain is refused with a readable line in the room. Every wake a hook returns, including
  one added by `duck.wake`, goes through the router, so this rule has one home. `maxTurns` bounds a run;
  this bounds the chain.
- **Duck to duck.** `limits.duckCallDepth` (three by default) deep, one call at a time per duck, a 120 s
  timeout per call, and a call dies with the turn that made it. A call chain that revisits a duck is
  refused with a readable error.
- **Nothing wakes on an unchanged file.** The watcher stores each watched file's content and its hash
  when the watch starts. A save whose bytes did not change records no change and wakes no duck. A file
  first seen at watch start is recorded whole, with no baseline to diff against; a deletion is a change
  record with no diff; a file above 1 MB is a change record whose card says it was too large to diff
  (§11). Catch-up after a reopen compares against the cursor's hashes, not against the files as they
  are now, so a week of edits reads as a week of edits.
- **Spend has a ceiling.** A turn's tokens and cost are written to `duck-budget/<duckId>` in the same
  commit as the result. A duck whose spend reached `limits.budgetUsd` does not start; the room shows it
  as over budget, and you raise the budget or turn the duck off. A turn already running finishes.
- **The room has a switch.** One control in the room header stops every duck in it: no wake starts a turn
  while it is off, queued events are held, and the spend meter beside it shows the room's running cost.
- **A parked duck holds its slot.** If it is waiting on `ask_user`, later events for that duck queue.
  Nothing is lost: events coalesce into the next turn. The room shows the queue on the duck's tab header.
  `turnTimeoutMs` bounds active work only, so a person who thinks for a minute does not lose the question.
  A park may carry its own `until` (epoch ms; absent means no deadline); a park never answered, or one
  that holds a slot past the app's next start, is shown as abandoned on the tab header and pruned when
  its conversation is next opened.

When the app is reopened, the watcher compares its change cursor with the files on disk and produces
one grouped change per file, marked as having happened while you were away. A schedule that came due
while the window was closed runs once, coalesced. Catch-up is ordered, because a week away can produce
dozens of files across four ducks competing with your first look: it starts with at most 20 files per
room (a setting) and the watcher posts one digest message per room naming the rest, then the most-changed
files, and each duck's turn reports what it has not reached yet. The one-turn-per-duck rule still holds,
so a duck's answer covers its whole set, not its first file. The tail of a large set may never be
discussed, and the digest says how much was left rather than hiding it. No save is replayed individually,
and no turn runs while the window is closed.

### 5. Tool calling

Everything a duck does is a tool call. Posting a block, building a canvas, reading a file, asking a
question, calling another duck: all of it.

```ts
type Tool = {
  name: string; description: string
  parameters: z.ZodTypeAny        // validated before the call runs
  afterCrash: "rerun" | "interrupt"   // may it run again if the process died mid-call?
  execute(args, ctx): Promise<ToolResult>
}

type ToolResult = {
  output: string                  // short text the model reads next
  part?: MessagePart              // what the room shows
  park?: { wait: WaitKey; until?: number }   // `until`, epoch ms; absent when the park has no deadline
}
```

Two audiences on purpose: `output` is a line or two of text for the model, `part` is the rendered thing
for you. A duck never re-reads its own canvas to continue, and you never see raw tool text.

**Every tool the app ships.** A capability carries its tools, so this table is the whole vocabulary a
duck can call. A tool is registered by the plugin's manifest inside the capability that owns it.

| Tool | Capability | What it does | After a crash |
|---|---|---|---|
| `read_file`, `list_files`, `search_files` | `files.read` | read, list and search inside the room's watch list and `/skills` | rerun |
| `write_file`, `move_file`, `delete_file` | `workspace` | write inside `/work` and `/home` | interrupt |
| `bash` | `shell` | a shell that starts in `/work` | interrupt |
| `post_blocks` | `blocks` | validate a block against the catalog and post it | rerun |
| `canvas_create`, `canvas_patch`, `canvas_read` | `canvas` | build or patch a canvas; the renderer comes from `tabs.types` | rerun |
| `publish_page`, `show_html` | `html` | copy a `/work` folder into `pub/` with its CSP, or frame a page | rerun |
| `show_html` | `website` | the same frame, bound to the configured site's address | rerun |
| `write_markdown`, `patch_markdown` | `markdown` | write or patch the markdown tab | rerun |
| `fetch_doc` | `docs` | fetch a configured address and return a quote with its URL and title | rerun |
| `ask_user` | `ask` | park until you answer | interrupt |
| `list_ducks`, `ask_duck` | `ducks` | read the roster; call a duck in an owned conversation and park | interrupt |
| `remember`, `list_memories`, `edit_memory`, `forget` | `memory` | read and write `duck-memory/<duckId>` | rerun |
| `save_surface`, `save_message` | `save` | write through a save target | interrupt |
| each of the server's tools | `mcp:<server>` | wrapped with the server's own schema | interrupt |

Two capabilities grant `read_file` and `show_html`; the tool is the same tool, granted twice, and the
union is deduplicated by name so a duck with both grants sees one.

`afterCrash` and `replay` answer different questions. `afterCrash` is what the engine does to one call
whose process died mid-call. `replay` (§3) is what the prompt workshop does with a tool when it replays a
recorded change; a replay never reaches a real side effect.

The pipeline, for every call from every duck:

1. **Validate.** Arguments are checked against `parameters`. A failure returns a readable error to the
   model, which may retry. There is no third step for permission, because there is no permission system.
2. **Commit intent.** The call is written before it runs, with a `running` part under the call id. A
   crash leaves a detectable record, and the room can paint what the duck is building.
3. **Execute, and report progress.** A tool that builds a surface sends progress as an event on the
   client connection, tagged with its call id: at most one a second, at least 500 ms apart, none for a
   call that finishes inside a second, and dropped on reconnect. Progress is not stored and makes no
   version; the `running` part from step 2 is what the view renders before any progress lands. Partial
   *arguments* are not a channel we rely on: the spike showed a real OpenAI-compatible gateway delivers
   a tool call's arguments in one chunk, so nothing about the view depends on streaming them.
4. **Commit the result** with the final part, the surface version and every document write, in one
   engine commit. The final part supersedes the `running` one under the same id.

Waiting. `ask_user` and `ask_duck` use one mechanism: the tool returns `park`, the call holds no process
and survives a restart, and an answer arrives as a signal. The core is the only thing that may send a
signal, and it checks that the answer belongs to the call it is waiting on.

Crash. A call with `afterCrash: "rerun"` runs again. An `interrupt` one does not; the model receives an
interrupted result and decides. A call that creates something uses its call id as an idempotency key, so
a rerun cannot make a second version.

What the engine forces, from reading the installed package:

| Finding | What the design does about it |
|---|---|
| A transaction can only write the engine's own conversations, tasks and documents | The room-log segments, the surfaces and the duck documents are engine documents, and `Engine.commit` writes them with the entry in one transaction. |
| A signal needs a task id and a key that works once | The port takes both: `signal(taskId, key, value)`. A key is minted per park and consumed on first use. |
| An approval binds to the arguments it saw | Nothing is approved, so nothing can be re-approved with different arguments. |
| json-render ships its own patch path | `applySpecPatch` and `parseSpecStreamLine` from `@json-render/core` apply RFC 6902 to a spec and read a stream; the renderer's core half maps our parts to and from it instead of adding a patcher. |
| json-render silently drops prop validation once the catalog holds two or more components | The core half validates every element against the catalog's Zod schemas itself. json-render's validator is never the gate. |
| OpenUI ships an official parser | We use `@openuidev/lang-core` and never parse the language by hand. |
| The one-catalog idea needs Zod 4 and React 19 | Both are pinned, with the renderer packages, at exact versions. Both spikes ran on those versions. |
| A file diff would be written by hand | `diff` (`structuredPatch`) produces the unified diff and the hunks the edit card shows; the watcher never diffs by hand. |
| A cron expression would be parsed by hand | `Bun.cron.parse(expression, from)` returns the next due time as a `Date` (checked on 1.4.4); the scheduler stores that time and asks again when it fires, so there is no parser of ours and no `croner`. |
| A duck's HTML page would be sanitized by hand | `sanitize-html` runs at publish against an allow-list that matches the CSP; an element the list drops is reported to the duck, never silently rewritten. |
| What Bun 1.4 already ships, checked before a dependency is added | `Bun.cron.parse` (the next due time for a cron expression), `Bun.markdown` (markdown parsing), `Bun.Archive` (skill zips), `Bun.serve` static routes (the page server), `Bun.TOML` and `Bun.JSONC` (catalog config), the global `Worker` (the off-loop pool; there is no `Bun.Worker`). No built-in covers a unified diff or HTML sanitizing, so those two are pinned dependencies; the JSON Patch path comes with json-render. |
| The sub-agent pattern is in the engine's README | `ask_duck` creates an owned conversation and parks on it, following that pattern. |

The transaction is the engine's: only it writes entries, documents and tasks together. So the port
carries one, and every type it names is ours:

```ts
// All of these live in `packages/contracts`, which depends on Zod alone.
type ConversationId = string; type SubmissionRef = string; type WaitRef = string
type ToolSpec = { name: string; description: string; parameters: z.ZodTypeAny }
type ModelRef = { provider: string; model: string; thinking?: "low" | "medium" | "high" }
type EngineConfig = { system: string; tools: ToolSpec[]; model: ModelRef }
type EngineEntry = { kind: "tool-result" | "message"; callId?: string; content: string; part?: unknown }

type CommitUnit = {
  conversation: ConversationId
  entry?: EngineEntry            // a transcript record, such as the tool result
  documents?: DocumentWrite[]    // room-log segment, surface version, spec, memories
  admitted?: SubmissionRef       // a submission admitted in the same commit, when there is one
}

interface Engine {
  configure(conversationId: ConversationId, config: EngineConfig): Promise<void>
  submit(conversationId: ConversationId, input: string, ref: SubmissionRef): Promise<void>
  commit(unit: CommitUnit): Promise<void>
  signal(taskId: string, key: WaitRef, value: unknown): Promise<void>
  watch(conversationId: ConversationId, onChange: () => void): () => void
  resume(): Promise<void>                 // startup recovery: continue what the last process left
}
```

The engine is built, not attached: `engine-pi` exports `createEngine({ storage })`. The composition root
(`packages/app`, §12) opens the file once with `openNodeSqliteDatabase(path, { busyTimeoutMs: 5000 })`
and hands it to `SqliteStorage.open(db, { prefix: "pi_" })` (both from
`@earendil-works/pi-durable/storage/sqlite/node`,
checked in the installed package: `openNodeSqliteDatabase` wraps chord's `node:sqlite`, and
`Harness.open(storage, options, context)` runs over the storage). The core keeps the same `db` handle for
its own migration and host writes, so one connection serves both schemas (§12). `CommitUnit` is plain
data: the core builds one and `engine-pi` writes it in a single `conversation.commit((tx) => …)`.
A part is not put on `output` or `structuredOutput` — those carry the model's text and a program's value —
and it does not use `details`, which is a UI's channel for the engine's own entries: our UI reads the
room log, so the part rides the room-log segment, a document written in the same commit as the entry. Tools cross the port as Zod schemas, and `engine-pi` converts each with
`z.toJSONSchema` when it registers it (checked on the installed Zod 4.6.7: it emits JSON Schema 2020-12).
Nothing outside `engine-pi` imports pi-durable, and `engine-pi` owns the commit builder; `packages/core`
never constructs a transaction. The port earns its place on its own — one importer, and an engine that
can be replaced.

### 6. Messages and tabs

A room log is a list of messages. A message is an author, a time and a list of parts. Text is a part;
a block is a part; a reference to a surface is a part.

```ts
type Message = {
  id: string; roomId: string; author: "you" | DuckId; at: number
  parts: MessagePart[]
  threadRoot?: string             // set on a reply
  refs?: { kind: "file" | "duck" | "surface"; id: string }[]
}

type MessagePart =
  | { type: "text"; text: string }
  | { type: "data-<name>"; data: Record<string, unknown> }
  | { type: "tool-<name>"; state: "running" | "done" | "interrupted"; output?: string }
  | { type: "file"; mediaType: string; filename: string; url: string }
  | { type: "data-surface"; data: { surfaceId: string; version: number } }
  | { type: "data-hidden"; data: { title: string; promise?: string; wraps: MessagePart[] } }
```

A message may be parts alone, or one line of text above the parts. The row, the header, the thread action
and the hidden strip are shared; what sits inside is whatever the duck sent.

Stored copies of a URL and title would give a duck two doors to cite through and the UI two to render, so
there is one address for it: `data-source` is the rendered citation, and `refs` is addressing — what a
save, a reaction or a link follows. `Message` carries no source of its own.

**Surfaces.** A surface is the one body every renderer renders. A block in a message is a surface
placed inline; a canvas is a surface placed in a tab. The placement is the difference, not the kind:
a block is a json-render, OpenUI or HTML body carried inline in its part, and a canvas is the same body
carried by a tab.

```ts
type Surface = {
  id: string; roomId: string; ownerDuckId: string
  renderer: "json-render" | "openui" | "html"   // the three canvas renderers; a markdown tab holds text, not a surface
  placement: "inline" | "tab"
  title: string; version: number
  contentHash: string        // this version's structure
  bodyHash: string           // the bytes it points at
}
```

Every completed write makes version N+1 and the old versions stay readable. A body is stored once and
pointed at: `bodies(hash, bytes)` is shared with images and published pages, so a 300 KB deck patched once
stores one new structure and one new body, and a read resolves the hash through the same cache an image
uses. A tool that builds a surface commits progress at most once a second (§5): those progress commits
write a **draft** body on the surface document and publish no version, so a client renders a body while
the call runs and history never shows a half-built version. Step 4 of the pipeline promotes the draft to
version N+1, so a patch inside one turn leaves one new version and `v1, v2, v3` still means three things
that happened, not one per model step. Unreferenced bodies go with the sweep that already prunes `pub/`. A
comment, a reaction and an annotation point at a surface id, a version and an element id, so a note made
on v3 still says so after v4 lands. A call that dies mid-build leaves the surface at its previous version
and its draft un-promoted, and the room shows the interrupted part.

| Tab type | Registered by | Body | Used for |
|---|---|---|---|
| `canvas.json-render` | `render-json-render` | a spec: `root` plus a flat element map | a duck's canvas |
| `canvas.openui` | `render-openui` | lines of OpenUI Lang | a duck's canvas |
| `html` | `render-html` | a published folder | figures, and an outside site in a frame |
| `markdown` | `capabilities` | text | an explainer tab |
| `files` | `watcher` | the room's watch list | the room's file tab |

A duck owns one tab by default and may own more if its `tabs.max` allows. Its renderer is fixed in the
spec, and `tabs.types` is the only place it lives: the `canvas` capability derives its renderer from
that field at resolve time instead of carrying a second, editable copy. A duck draws its canvas one
way, and a duck that wants another way is another duck.

**Two halves per renderer.** The core half runs in the core process, so a model gets validation errors
without a browser; the view half runs in the client.

| Half | Runs in | Answers |
|---|---|---|
| core | core process | `prompt()`, `validate(body)` against our own catalog schemas, `patch(body, patch)`, `elementIds(body)` |
| view | client | `mount(element, body, bridge)` |

A view half can come from an installed plugin. The plugin folder holds one prebuilt browser ES module
(its `view` field, §2); the core serves it as a static file from the page server, and the client appends
it to the view registry with a dynamic `import()` keyed by tab type. The plugin's author builds that
module; the app never builds or bundles installed code. Bundled plugins use the same path, so one
mechanism serves both, and a module that fails to load is a reported load failure for that renderer, not
a broken app.

**One patch path per body format, and one only.** A json-render spec is patched by `applySpecPatch`, and
its operations come from `parseSpecStreamLine` — both in `@json-render/core`, checked in the spike:
`applySpecPatch` applies RFC 6902 in place and returns the same object. An OpenUI program is patched by
`mergeStatements(existing, patch, rootId)` from `@openuidev/lang-core`, checked there too: re-emitting
one statement replaces it, and a statement no longer reachable from `root` is dropped. An HTML body is a
folder, so its patch is `publish_page` writing a new folder version; nothing diffs pages. A markdown
body is text, so `patch_markdown` writes the new text whole as a new version. There is no patcher of our
own and no separate JSON Patch dependency.

**The catalog.** One Zod definition per component produces the json-render catalog and the OpenUI
library, and one React component set (Tamagui) draws both. This is the vocabulary a duck can send.

| Component | Part | Properties |
|---|---|---|
| text | `text` | `text` |
| summary | `data-summary` | `title`, `items` |
| table | `data-table` | `columns`, `rows` |
| stats | `data-stats` | `items`: `{ label, value }` |
| grid | `data-grid` | `layout` (`2up` or `4up`), `items`: `{ title, detail }` |
| code | `data-code` | `lang`, `file`, `lines[]`, margin notes |
| diff | `data-edit` | `file`, `stat`, `title`, `blurb`, `hunks[]`: `{ kind: "hunk" \| "ctx" \| "add" \| "del", text }` |
| warning | `data-warning` | `level`, `title`, `text` |
| image | `data-image` | `kind` (`inline-svg` or `url`), `alt`, `caption`, `svg` or `url` |
| diagram | `data-diagram` | `kind` (`flow` or `tree`), `nodes`, `edges`, `svg` |
| mermaid | `data-mermaid` | `source`; the block renders it and keeps the source |
| slides | `data-slides` | `deck`, `slide`, `total`, `title`, `kicker`, `foot` |
| deck | `data-deck` | `title`, `progress`, `question`, `chips[]` |
| video | `data-video` | `provider`, `title`, `duration`, `poster`, `url` |
| source | `data-source` | `domain`, `path`, `url`, `head`, `quote`, `code[]`, `foot` |
| surface | `data-surface` | `surfaceId`, `version` |
| file | `file` | `filename`, `mediaType`, `url` |
| hidden | `data-hidden` | `title`, `promise`, `wraps[]`: any block above |

No component caps a count. Density is the view's business — it wraps, scrolls or picks a compact
variant — and the prompt advises a compact default without making a long table or a wide stats row
unrepresentable.

**The bridge.** All three surface views (json-render, OpenUI, html) report through one bridge, so a duck
never learns which renderer you touched. A markdown tab has no bridge: it is text.

```text
action   { surfaceId, version, elementId, name, params }   a press, a submit
comment  { surfaceId, version, elementId, text }           your note on an element
```

A comment becomes a room message that points at the element and wakes ducks with the `comment` trigger.

An action takes one of three routes, checked in this order: a handler the catalog component declares in
its core-half definition runs in the core and patches the body (`slides` handles `next` and `prev`,
`deck` handles `choose`, `grid` handles `sort`; a capability may register more), and the result is a new
version; otherwise it answers a waiting `ask_user` parked on it; otherwise it wakes the owning duck with
the action as input. `surface.action` therefore returns an answer, a handled result, or a wake. A quiz
answer, a step-through and "next slide" cost no model turn, and the handlers are visible where the
component is defined rather than hidden in UI code.

**HTML, two cases, and only one of them is ours to control.** A published folder is a copy in `pub/`,
served by the page server with a CSP minted at publish time (`script-src 'self'`, `connect-src 'none'`
unless the page ships a `page.json` manifest, whose only field is `"connectSrc": [urls]`, naming extra
sources) and framed with scripts allowed and no same-origin, which makes its origin opaque. Each mount
mints a nonce, and the bridge accepts a message
only from that frame's window handle carrying that nonce: a published page can post an action and cannot
reach Tauri or the network, which is the containment criterion in `PLAN.md`. An outside site is the same
frame pointed at its own URL. We set the same frame permissions, we cannot set its CSP, and whether it
allows being framed is its own choice; its messages are refused because it never holds a nonce, and the
design claims no more than that.
**Threads, reactions, annotations.** A reply carries `threadRoot`; the room shows a count and opens a
panel. A reply wakes the ducks already in that thread. A reaction is stored per element
(`surfaceId:elementId`) and never wakes a duck. An annotation is the same record as a comment, kept as
its own layer so it never enters the page's own HTML; when you send it, it also posts a message.

### 7. Duck file system and skills

Mounts are not one grant. `bash`, `/work` and `/home` come from the `workspace` capability; `read_file`
comes from `files.read` or `workspace`; `/skills` comes from having a skill attached at all, because a
prompt that names a skill it cannot open is a broken prompt. A duck sees the mounts it earned and
nothing else. Every path a tool or the shell asks for is resolved and refused if it leaves its mount, so
`..` cannot reach another duck's folder or the database.

| Mount | Access | What it holds |
|---|---|---|
| `/work` | read, write | Scratch and builds for this room. The shell starts here. |
| `/home` | read, write | What the duck keeps across rooms: notes, reusable pieces. |
| `/skills/<name>` | read only | Only the skills attached to this duck. Present with or without workspace; read by the `read_file` tool. |
| `/watch` | read only | The room's watch list, present only with the file capability. |

On disk, everything the app stores lives in the one data folder: `duck.db`, a `skills/<skill>/` folder
as published, `plugins/<plugin>/`, `ducks/<duck>/home/`, `rooms/<room>/work/<duck>/`,
`rooms/<room>/pub/<surface>/vN/`, `market/` and `settings.json`. Duck mounts are specific subfolders, so
the database file sits outside every mount without being moved anywhere: no mount can reach it. Ducks cannot read each other's folders. Sharing happens by publishing, or by text through
`ask_duck`.

A **skill** is a folder in the Agent Skills format: `SKILL.md` at the root with a name and a description
in the header and instructions in the body, plus any scripts and reference files. The one-line skills
in the mock are the same format with only a `SKILL.md`.

- **Install.** From a git URL, or a local folder, into `skills/<name>/` in the data folder, at a pinned
  commit. The layout matches what `npx skills add` produces, so an existing skill installs unchanged.
- **Attach.** Chosen in the duck sheet. One skill, many ducks.
- **Load on demand.** Only the name and the description go into the prompt. The duck reads `SKILL.md`
  and its references with `read_file` when the work calls for it.
- **Needs.** At install the host scans the folder for what it will need (shell, Node, a browser, the
  network) and shows it next to the entry. Attaching a skill is always allowed: its `SKILL.md` and
  references are readable with or without workspace. Only its scripts need `bash`, so a duck without
  workspace still reads the skill and says what it would run, and the sheet offers the one-click grant.
- **Trust.** A skill's scripts run with your permissions. The trust level is information, not a gate.

The core is Bun, and Node may not be installed. A skill's Node scripts run with Bun acting as Node, through
a `node` shim on `PATH`: a short `/bin/sh` script that hands every `node …` call to `bun`. This is checked
(§13): a real Node-free skill toolchain, about 4.5k lines of Node-builtin build code, built byte-identically
under the shim. Two caveats remain, and the shim is written to make both visible rather than quiet.

*   **Stringifying a function.** `Function.prototype.toString()` returns Bun's transpiled source, not the
    file's source: adjacent `const` declarations are merged and dead temporaries folded, where Node returns
    the verbatim text. A build that inlines `fn.toString()` into a page produces different bytes, and a
    byte-for-byte reproduction test fails loudly. Nothing is masked.
*   **Node-only flags.** The shim translates `--version`/`-v`, `--test` and `--check`, passes through the
    flags Bun itself understands (`-e`, `-p`, `--watch`), and refuses any other leading flag with a message
    and a non-zero exit. It never drops a flag: `node --check file.mjs` cannot turn into a run of the file,
    so a validator cannot silently become a runner.

The app adds no second runtime and never silently falls back to one.

### 8. Prompt workshop

A prompt holds a duck's behavior, so the interface has a place to write one and watch it change.

| Feature | What it shows | What it stores |
|---|---|---|
| Full prompt | The exact system prompt, the tool list with descriptions, and the input the next turn would carry | Nothing; it is read from the resolved duck |
| Replay a change | Runs a duck against a recorded file change, in a scratch conversation, and posts nothing to the room | The last 50 change records per room: path, diff, watch state, room digest |
| History and rollback | Every saved version of the spec, with a diff between any two | One version per save, by the same document store as everything else |
| Reaction record | For each change: which ducks matched and why, what each hook returned, queue state, the turn outcome, tokens and cost | The record itself, pruned after 30 days |

Replay is how a prompt is iterated without touching your rooms: the same duck, the same recording, a
scratch conversation, and the parts it would have sent rendered in a preview column. Rollback writes an
old version forward as a new version, so history is never rewritten.

Replay runs in a scratch conversation owned by the workshop, and only the tools replay can honestly
reproduce run: `read_file`, `list_files` and `search_files` read the recorded watch files for real; every
tool that would post, write, publish, save or wake another duck is replaced by a recorder that renders its
part into the preview column and writes nothing; `ask_user` and `ask_duck` answer from the recording or
refuse with a readable line. The scratch conversation is deleted when the panel closes.

### 9. Marketplace

A catalog lists installable things: ducks, skills and code plugins. Nothing in a catalog is code; it
points at where code lives. A catalog is itself just a folder or repository of entries, registered as
a marketplace source, so the author builds and curates the marketplace by adding entries to it: an
exported duck spec, a skill's source, a plugin's source. More than one source can be registered.

```ts
type MarketEntry = {
  id: string; kind: "skill" | "duck" | "plugin"
  name: string; tagline: string; description: string
  author: string; license: string; tags: string[]
  source: { git: string; ref: string; path?: string }     // ref is a pinned commit
  tier: "featured" | "verified" | "community"
  featured?: { rank: number; blurb: string; preview: Preview }    // required when tier is featured
  starterDuck?: DuckSpec                                  // skills only
}
```

```ts
type Preview = { source: "page" | "image"; path: string; caption?: string }
```

How each entry kind supplies one: a skill's `preview.path` names the page its build produced and
committed; a duck's or a plugin's names an image or page committed beside it. Both `source.path` and
`Preview.path` are relative to the root of the pinned commit — never to each other — so `source.path`
names the folder or file to install and `preview.path` resolves before install as well as after it. The
market fetches the preview into the cache and frames it exactly as a published page (§6).

A copy of the catalog ships in the app, so the page works offline and on first launch; the app
refreshes it from a repository we own and caches it in the data folder's `market/`. `tier` is one fact, not
three: `featured` means we curated it and is exactly the entries that carry the `featured` block (a
shelf `rank`, a `blurb`, a live preview); `verified` means the source is known and was reviewed;
`community` means anything else. A `featured` block on a non-featured entry fails the catalog load
instead of decorating it, and a starter duck stays a skill's field because only a skill can carry one.
Install from a link is in scope for this release: pasting a git URL into search installs a skill folder,
an exported duck spec or a plugin as `community`, and records the commit. What an entry needs is not in
the catalog at all — a catalog cannot know what code needs before it fetches it. Needs come from one
place, the install-time inspection of the fetched source, and the install dialog shows them, with the
plain statement that it runs code, before anything is written. An installed plugin is loaded by the
plugin host and runs inside the core process. An update is a new pinned commit; the app shows it and
never applies it silently. If the new version needs more than the old one, it says so first.
Install-time inspection is authoritative; nothing in the catalog repeats it.

Publishing to a shared catalog is out of scope. A duck you build exports as its spec document, which is
the same shape a `duck` entry carries, so the format is ready for it.

### 10. Saving to a folder, and editing a file

**Save targets.** A save target is a plugin with one job: take a surface version or a message and write
it where the person wants it.

```ts
type SaveTarget = {
  id: string; name: string
  save(entry: SaveEntry): Promise<{ path: string }>
}

type SaveEntry =
  | { kind: "message"; title: string; room: string; parts: MessagePart[] }
  | { kind: "surface"; title: string; room: string; surface: Surface; body: Uint8Array }
```

The target receives the surface's own record, version and renderer included, and the body already
resolved from its hash; it never guesses the type from bytes.

The bundled target writes markdown with front matter into a folder you choose (an Obsidian vault is the
case it is built for): the text, the blocks as code fences and links, and any published page copied
beside it. The save record names its path, and the message shows that path in its footer.

**File editing.** Decided: keep it simple. The interface opens a file in a plain markdown view that can
be edited, and saving writes the file to disk. The watcher sees that save like any other. There is no
merge or conflict handling.

### 11. Clients and settings

The interface is React with Tamagui. The desktop app is a Tauri window that starts the core. The same
React app is built once and ships as the `web-host` plugin's asset; that plugin serves it at its own
address with the socket handshake, so a browser tab runs the same build as the window and neither
brings its own. A build without that plugin serves no page at all, which is what makes the core
detached in fact: a terminal client attaches to the socket and the core never learns it has no web
client at all.

One connection carries everything: commands in, and snapshots followed by patches out. The client holds
no state the core does not; a reconnect re-reads a snapshot and continues.

**The wire.** One WebSocket carries both directions, and its contract is `packages/contracts/src/wire.ts`;
no engine type appears on it. Every frame is `{ v: 1, type, id?, payload }`, and `id` names the command a
reply answers. The client sends these commands, each payload a type contracts already has:

| Command | Payload |
|---|---|
| `room.open` | `{ roomId }`; the reply is the snapshot |
| `message.post` | `{ roomId, text, threadRoot?, refs? }` |
| `surface.action` | `{ surfaceId, version, elementId, name, params }` |
| `surface.comment` | `{ surfaceId, version, elementId, text }` |
| `files.search` | `{ roomId, query }` |
| `files.pick` | `{ roomId }`; the reply is the chosen paths, empty when the dialog was dismissed |
| `watch.set` | `{ roomId, paths }` |
| `duck.save` | `{ duckId, spec }` |
| `install` | `{ source, kind }` |

The core sends three events:

| Event | Payload |
|---|---|
| `snapshot` | every document the open room names, each with its version |
| `patch` | `{ kind, id, version, body }` per changed document, batched into one frame per commit |
| `progress` | `{ conversationId, part }`: a rendered part while a call runs, never durable, and never an engine record |

Both servers listen on `127.0.0.1` at a port the OS hands out at start: one HTTP server serves the app and
upgrades to this socket, the page server is the second and serves published pages and market previews
alone. The client learns the port and the token from the URL the core prints at start
(`http://127.0.0.1:<port>/?token=…`); the Tauri shell reads both from the sidecar's first output line and
passes them to the window. The socket's first frame carries the token, and the core closes a socket whose
first frame does not match.

**The token never touches disk.** It is minted at launch and held in the core's memory: no file, no
environment variable, no command line. A second process cannot attach because the lock file refuses it
(§12) and because the token exists only in the first process's memory.

**One loop, and what is kept off it.** The core has one event loop, and it is for routing, not for bytes.
Reading and diffing a save group runs in a pool of two `Worker`s (the global one Bun ships, checked
present on 1.4.4; files up to 1 MB, and it returns a unified diff); applying an RFC 6902 patch to a
published surface runs in the same pool. A client update is computed per changed kind: a room-log
segment for messages, the segment index and room metadata for a tab, an unread mark or the roster, and
the surface document for a version. A commit that touches several
kinds sends one update carrying all of them, so the unread mark of §4 step 6, which changes room metadata,
never waits for a message segment. A model turn is I/O and holds nothing. No commit does more than a few
milliseconds of work on the loop, which is what keeps the one-second mark from waiting behind a 1 MB diff.

The config page holds: model keys per provider, read from the environment first and written here only
when the environment has none; the default model; the MCP servers the core may connect to; the plugin
list with a load report and the hooks each one registers; the bundled catalogs; and the folders save
targets write into.

**MCP servers.** A duck holding an `mcp:<server>` capability reaches that server through
`@modelcontextprotocol/sdk` (checked on the installed 1.32.2: `Client` with `StdioClientTransport` and
`StreamableHTTPClientTransport` both load on Bun). A server's config lives with every other setting, in
`settings.json` in the data folder under `mcp.servers.<name>`: either `{ transport: "stdio", command, args, env }`
or `{ transport: "http", url }`. A server's client starts the first time a duck holding its capability
needs a tool and stops with the core; a failed start is listed on the config page and leaves that
capability's tools absent, not broken.

### 12. Storage and the one writer

One SQLite file, `duck.db` in the data folder, opened once by the composition root (`packages/app`).
Duck mounts are specific subfolders of that folder, so the file sits outside every mount and no shell or
file tool has a path to it. The interface never opens it. The engine's entries
and documents live in the same file through the engine port, which is what lets a tool result, its room
message and its surface version commit together.

Two owners on one file is where this breaks, so the contract is explicit:

- **One connection, one prefix.** The composition root opens the file once with
  `openNodeSqliteDatabase(path, { busyTimeoutMs: 5000 })` and hands the handle to
  `SqliteStorage.open(db, { prefix: "pi_" })`. The engine renders every table and index name it owns
  with that prefix, so neither schema names the other's tables and each migrates on its own. The
  prefix is fixed in code; changing it is a migration, not a setting. The handle and the `Storage` go
  to `createCore` as data (§1); the core never opens a file.
- **The core's own writes run in a transaction.** A room-log segment, a surface structure, a change
  record and a published page record are host writes: each runs inside `db.transaction(...)` on the one
  connection, so a failure leaves none of them. Nothing outside the core writes the file.
- **One writer at a time.** A second core is refused before the file is opened, by a lock file beside
  it (`duck.lock`, created exclusively, holding the pid and an instance id and nothing secret). A lock
  whose pid is gone is reported and can be taken over from the config page. The client, a script and a
  duck's tool never open the file at all.
- **Durability comes from the adapter.** It sets WAL with `synchronous = NORMAL`: a commit survives
  process death, and the newest commit may be lost on power loss. The core sets no journal mode and
  never opens a second connection to change a pragma.
- **Startup order is fixed.** Take the lock, open, run the core's migration, let the engine check its
  own schema, `resume()`, and only then accept a client's first snapshot. A failure at any step
  reports and exits; nothing downstream starts half-initialised. The pre-migration `VACUUM INTO`
  snapshot happens at that step, before the first snapshot reaches a client; a backup that fails
  reports and startup continues without one.

| Stored | Shape | Written by | Recovered from |
|---|---|---|---|
| Room log | Segment documents of at most 200 messages or 256 KB, whichever comes first, plus an index document naming them | the core, in the engine commit that appended the message | the engine entries; startup rebuilds a wrong segment |
| Surfaces | One document per version's structure, bodies by hash in a shared body store | the core, in the commit that produced the version | the entries; a missing structure is asked for again, never guessed |
| Duck conversations, memories, spend | Engine entries, and the `duck-memory/<duckId>` and `duck-budget/<duckId>` documents | the engine; the `memory` capability; the budget check | nothing: the entries are the record |
| Watch list, change records, recording state | host tables | the watcher and the core | change records: the last 50 per room, kept for replay |
| Published pages | a folder per version under `rooms/<room>/pub/` | the `html` capability, before its record | nothing; the page copy is written before its record |
| Byte bodies | a content-addressed store shared by surfaces, images and pages | the core, before the record that points at it | nothing; an unreferenced body is pruned at startup |

**Why the log is segmented.** A room log as one document would make every append rewrite the whole
room. A segment holds at most 200 messages and 256 KB, and the index names the segments, so an append
rewrites one segment and the client patch covers that segment. The transcript entry carries the
message's authority for order and content; the segment is the read model the client patches, and
startup rebuilds a segment from the entries if it is ever wrong. Surfaces already store a version's
body once by hash, so a patch writes a structure and reuses an unchanged body.

Data changes between releases:

- A schema version row and a table of document kinds with their versions. On start the core compares
  it with the build's. Before a migration it snapshots the file with `VACUUM INTO` into
  `backups/duck-v<from>-<timestamp>.db` beside it, keeping the three newest; the migration then runs
  inside one transaction, so a throw rolls back and the live file is unchanged.
- A document whose stored version is newer than the build knows is refused with a message, never
  reinterpreted.
- A migration that cannot run leaves the database untouched and the app reports what it needs.
- Deleting a plugin never deletes its data; an uninstall marks rows as orphaned and the page shows
  them.

### 13. Claims, and what settled them

| Claim | State | Evidence, or how it is settled |
|---|---|---|
| pi-durable runs on Bun | **Checked.** 1.8.0 ran unmodified on Bun 1.4.4 with its own shipped `node:sqlite` adapter. A tool turn, `kill -9` and resume, park and signal across a restart, partial output through `watch`, and a compiled single binary all passed; model calls in that spike used a test provider, and the real gateway is the next row. | `.agents/plans/duck-inbox/poc/spike-pi-durable-bun/RESULT.md` |
| A real model provider works over the network | **Checked.** An OpenAI-compatible gateway with `deepseek-v4.1-flash`: one tool round settled in 1.2–1.5 s, and first committed text took 1.0–7.3 s because the model reasons before prose. | `poc/spike-real-provider/RESULT.md` |
| One Zod catalog serves both renderers | **Checked with an adapter.** Same markup after unwrapping OpenUI's two wrapper elements; OpenUI props are positional in Zod key order, so leaves are defined before containers; 109 adapter lines. | `poc/spike-renderers/RESULT.md` |
| json-render validates props | **Checked, and it does not.** With two or more components `catalog.validate()` accepts missing and mistyped props, because its `propsOf` falls back to a record; with one component it validates. The core half validates a body against the catalog's own `ComponentDefs` before it is stored and never relies on `catalog.validate()`. | `poc/spike-renderers/RESULT.md` |
| json-render ships the patch path | **Checked.** `applySpecPatch` and `parseSpecStreamLine` apply a SpecStream op, so no RFC 6902 library is added. | `poc/spike-renderers/RESULT.md` |
| OpenUI merges a re-emitted statement | **Checked.** `mergeStatements` replaces the named statement, keeps the rest, and drops statements unreachable from `root`. | `poc/spike-renderers/RESULT.md` |
| Bun runs a skill's Node build scripts | **Checked with caveats.** A 4.5k-line Node-builtin build ran through a short shim named `node`. Two caveats, both stated in §7 and answered for: `Function.prototype.toString()` returns Bun's transpiled source, so a build that inlines a function's source produces different bytes and its reproduction test fails; and Node-only flags (`--version`, `--test`, `--check`) need the shim's translation, so the shim refuses any leading flag it does not translate or pass through rather than let Bun drop it. | `poc/spike-node-shim/RESULT.md` |
| Partial tool-call arguments reach the host | **Checked: not from a real gateway.** 658 SSE chunks, one carrying the arguments as a single 925-character piece; the harness does expose growing arguments when a server chunks them. Nothing in this design depends on partial arguments: the first element comes from the first committed version. | `poc/spike-real-provider/RESULT.md` |
| A Tauri webview frames a `127.0.0.1` page on macOS | **Open.** Not tested in a Tauri window. | Stage 0: frame a page from the page server and post a message back |
| An outside site's page shows in the HTML frame | **Open.** Depends on the site's own headers and on the webview. | Stage 0: spike in Tauri and in a browser |
| A featured preview can be served before install | **Open.** Depends on the market cache and the page server. | Stage 0: fetch a catalog entry, frame its preview, install nothing |
| Appending 200 messages keeps the mark inside 1 s | **Open.** The 256 KB segment cap is a design number, not yet measured. | Stage 0: append 200 realistic blocks, measure commit time, and set the segment cap from the result |

**One record.** This table is the record. `docs/unverified-claims.md` holds only the raw Stage 0 output —
commands, timings and logs — and a settled result changes a row here first; the doc never contradicts a
row.

## Decisions

Each choice below is one this document made where `PLAN.md` left room, and the section that implements it
is named. `PLAN.md`'s "Decided" list remains the full record of the twenty-five settled points.

1. **File editing:** the interface opens and edits your files itself; a duck explains and never writes
   your code (§10).
2. **Skill scripts without Node:** run with Bun acting as Node, through the shim in
   `poc/spike-node-shim/`; its two caveats are stated in §7 and recorded in §13.
3. **Surface versioning:** whole surface only: v1, v2, v3 (§6).
4. **Blind ducks between turns:** one conversation per duck per room, kept by the durable engine. A
   blind duck remembers its earlier turns (§3).
5. **Spend:** every duck has a budget, and a turned-off switch at the room (§4).
6. **Context:** the engine compacts a long conversation by itself; the duck's memories and its spend
   live outside it (§3).

## Alternatives Considered

Each option below was considered and rejected before this design; the rejections are settled. The
template shape is **What it was / Pros / Cons / Rejected because**.

### SolidJS interface
What it was: the client built on SolidJS instead of React.
Pros: a smaller runtime than React, and fine-grained reactivity with no re-render rules.
Cons: loses Tamagui, the component set §6 depends on for both renderers and for messages.
Rejected because: Tamagui is kept, and Tamagui needs React.

### Node for the core process
What it was: the core process running on Node.
Pros: the runtime the engine package is written against, with no Bun compatibility risk.
Cons: two runtimes to ship and to install, and a slower start for a desktop app.
Rejected because: Bun, with no fallback; the spike showed the engine runs unmodified on Bun (§13).

### A single canvas renderer
What it was: shipping one renderer, json-render or OpenUI.
Pros: one view half, one prompt dialect, one patch path.
Cons: a duck could not pick the dialect that fits its subject, which is the point of two.
Rejected because: both json-render and OpenUI ship, plus HTML.

### A sandbox or container for duck shell commands
What it was: confining duck shell commands, with permission and approval machinery around tools.
Pros: a real boundary against a wrong or hostile command.
Cons: permission prompts and a sandbox runtime inside the product; every tool gains an approval path.
Rejected because: no guardrails. Read-only is held by the ducks' prompts, and the interface can still
open and edit files.

### A fixed, built-in core
What it was: tools, renderers, tab types, triggers and the watcher built into the core.
Pros: fewer moving parts, and no plugin load order to reason about.
Cons: every addition edits the core, and a third party cannot add a capability at all.
Rejected because: the core stays thin and plugin-first. Tools, renderers, tab types, triggers, market
sources, save targets, the watcher and the engine adapter are plugins that attach through hooks; a duck is
not a plugin but a registry document (§3), and installing one writes that document.

### A pure orchestrator for reacting to a save
What it was: only orchestrator ducks decide who reacts.
Pros: one place decides, so the fan-out is easy to reason about.
Cons: a save costs a model call even when a duck's own pattern already matches.
Rejected because: both ways are built. A duck declares `caresAbout` and reacts by itself, and an
orchestrator duck can call others.

### A pure each-duck-decides model for reacting to a save
What it was: only declared interest wakes a duck; no orchestrator.
Pros: no model call to route, so the mark is fast and the cost is bounded.
Cons: no duck can decide that a change concerns a colleague, which is what the roster is for.
Rejected because: both ways are built. Declared reach and orchestration both wake ducks.

### Background running with system notifications
What it was: the app keeps running when the window is closed and posts system notifications.
Pros: a duck could react while you are away, and tell you about it.
Cons: a background process holding the database, a notification permission, and a second lifecycle.
Rejected because: nothing runs while the window is closed. Ducks catch up when the app reopens, and
the mark is inside the app only.

### Per-component canvas versions
What it was: versioning each element of a canvas, as the mock's picker suggests.
Pros: a comment could pin to the element it was made on, and rollback could be per element.
Cons: a version becomes a list of elements, and "which body did the model see" has no single answer.
Rejected because: whole canvas only, v1, v2, v3.

### An Obsidian connector
What it was: a dedicated Obsidian integration with its own sync.
Pros: links, tags and vault structure understood natively.
Cons: a plugin API to track, and a sync story the save model already avoids.
Rejected because: markdown files written into a folder you choose. Pointing that folder at an Obsidian
vault is the integration.

### A bundled Node runtime
What it was: shipping Node so skill scripts and the core have a Node runtime.
Pros: a skill's Node scripts run exactly as their authors tested them.
Cons: a second runtime inside the app, tens of megabytes, with its own update story.
Rejected because: Bun core, no Node fallback. Skill scripts run with Bun acting as Node (§13).

### Vercel AI SDK with our own persistence
What it was: the engine built on the Vercel AI SDK, with conversations and waiting stored by us.
Pros: a familiar model-call API and a large provider list.
Cons: durability, resume and waiting on a person would all be built by hand, and they are the product.
Rejected because: the engine port stays, but there is no fallback branch: the spike showed pi-durable
runs on Bun (§13).

### Mastra, Workflow DevKit, Effect workflow, Claude Agent SDK, Temporal and similar
What it was: a general agent or workflow framework as the engine.
Pros: workflows, retries and observability that this product would otherwise write.
Cons: framework weight, a development-only local mode, unstable APIs, a single provider and a separate
server, each applying to a different one of them.
Rejected because: none of them removes the durability and the parked waits the engine provides, and each
adds a framework, a separate server or a local development mode the product does not need.

## Detailed Implementation Plan

No product code exists yet. `.agents/plans/duck-inbox/poc/` holds render mocks only and is not product code.
The package map, the dependency rule, the contracts and the build order carry decisions. The per-file lists
below are a sketch of where each decision lands: they will drift as code is written and they are not
acceptance criteria.

### Repository layout

One Bun workspace. The root `package.json` declares the workspaces; each package has its own
`package.json` and `tsconfig.json`.

```text
rubber-duck/
├─ package.json      bunfig.toml   tsconfig.json   biome.json   README.md
├─ scripts/          build-core.ts
├─ docs/             architecture.md   plugin-authoring.md   unverified-claims.md   development.md
├─ packages/
│  ├─ contracts/     shared types and Zod schemas
│  ├─ ui/            the one Tamagui component set
│  ├─ app/           the composition root and the process entry
│  ├─ core/          plugins/  hooks/  ducks/  rooms/  engine/  storage/  client/
│  └─ engine-pi/     the only importer of pi-durable
├─ plugins/
│  ├─ driver-model/
│  ├─ watcher/
│  ├─ schedule/
│  ├─ render-json-render/
│  ├─ render-openui/
│  ├─ render-html/
│  ├─ capabilities/   the app's built-in capabilities: one manifest, one module each
│  │  ├─ blocks/  canvas/  html/  website/  markdown/  workspace/
│  │  └─ shell/   files-read/  docs/  ask/  ducks/  memory/  save/  mcp/
│  ├─ market/
│  ├─ save-markdown/
│  ├─ web-host/
│  └─ page-server/
└─ apps/
   ├─ web/           React + Tamagui client
   └─ desktop/       Tauri shell
```

**Dependency rule.** `packages/contracts` imports no workspace package. `packages/ui` imports
contracts and Tamagui. `packages/core` imports contracts. `packages/engine-pi` imports contracts and
`pi-durable`. `packages/app` imports contracts, core and engine-pi, and nothing imports `packages/app`:
it is the composition root, so it is the one place that knows the engine and the core both exist. A
plugin imports contracts, and its view half also imports `packages/ui`. No plugin imports the core or
another plugin. The core passes its services to a plugin through the host interface in contracts.
`apps/web` imports contracts, ui and the bundled view halves, and `import()`s an installed one from the
page server. `apps/desktop` starts the core process and imports no workspace library.

Why `packages/ui` exists: §6 needs one React component set for both renderers and for messages.
Putting it in `apps/web` would make plugin view halves import the app. A shared package keeps the
dependency downward.

### Files by package

What is binding is the package map, the dependency rule and the contracts; the file lists below are a
working sketch of where code goes, not an acceptance list, and they are expected to change as the code
is written. A file that encodes a decision — `core/src/engine/commit.ts`, each renderer's two halves,
the page server's path resolution — is the exception: those stay.

#### Root files
- `package.json` — workspace list, scripts for dev, test, typecheck and build.
- `bunfig.toml` — test preload and workspace install settings.
- `tsconfig.json` — base compiler options and project references.
- `biome.json` — lint and format rules.
- `README.md` — how to run the core, the web app and the desktop app.
- `scripts/build-core.ts` — compiles `packages/app` into the Tauri sidecar binary.
- `docs/architecture.md` — the seven parts and the dependency rule.
- `docs/plugin-authoring.md` — manifest, registrations and hooks for a plugin author.
- `docs/unverified-claims.md` — Stage 0 results, with the date and the evidence of each row.
- `docs/development.md` — ports, test commands, fixture folders and the data folder's paths.

#### `packages/contracts`
- `package.json` — manifest; depends on Zod only.
- `tsconfig.json` — project config; no references.
- `src/index.ts` — barrel for every exported type and schema.
- `src/plugin.ts` — `Plugin`, the manifest type and the registration kinds from §2.
- `src/host.ts` — `CoreServices` and `PageServer`, the services a plugin receives; the only door from a plugin to the core.
- `src/hooks.ts` — hook names, payloads and returns from the hook table.
- `src/duck.ts` — `DuckSpec`, `Trigger`, `ModelRef` and `limits`.
- `src/message.ts` — `Message`, `MessagePart` and the part union.
- `src/surface.ts` — `Surface`, placement, bridge action and comment records.
- `src/tools.ts` — `Tool`, `ToolResult` and `WaitKey`.
- `src/engine.ts` — the `Engine` port from §5.
- `src/catalog.ts` — one Zod definition per catalog component, plus the block schema union.
- `src/documents.ts` — document kinds, the version envelope and the schema version row.
- `src/market.ts` — `MarketEntry`, `Preview` and the `MarketSource` interface, including install and inspect.
- `src/save.ts` — `SaveTarget` from §10.
- `src/settings.ts` — the settings document (model keys, default model, MCP servers, save folders) and `ProjectPaths`, the data folder's layout as plain data.
- `src/wire.ts` — the one connection's contract: the message envelope, the commands a client sends and the events the core sends (§11).
- `src/catalog.test.ts` — every component accepts a valid body and rejects a wrong property.

#### `packages/ui`
- `package.json` — manifest; depends on contracts, React, Tamagui and mermaid.
- `tsconfig.json` — project config; references contracts.
- `src/index.ts` — exports the component set by part name and the Tamagui config.
- `src/theme.ts` — the one Tamagui configuration: fonts, colors, spacing and mark styles.
- `src/catalog.tsx` — maps a message part type to its component; used by messages and both renderer views.
- `src/Text.tsx` — the text part.
- `src/Summary.tsx` — the summary block; it wraps or scrolls whatever count the block carries.
- `src/Table.tsx` — the table block; it scrolls wide content and caps no column count.
- `src/Stats.tsx` — the stats block.
- `src/Grid.tsx` — the two-up and four-up grid.
- `src/Code.tsx` — the code block with line numbers and margin notes.
- `src/Diff.tsx` — the edit card and diff block: file, stat, hunks with add, delete, context and hunk rows.
- `src/Warning.tsx` — the warning block.
- `src/Image.tsx` — the image block, inline SVG or URL.
- `src/Diagram.tsx` — the flow and tree diagram block.
- `src/Mermaid.tsx` — the mermaid block, rendered with its source kept.
- `src/Slides.tsx` — the slide block.
- `src/Deck.tsx` — the deck block with progress and chips.
- `src/Video.tsx` — the video block with poster.
- `src/Source.tsx` — the quoted-source block.
- `src/SurfaceRef.tsx` — the surface reference part.
- `src/FileBlock.tsx` — the file part.
- `src/Hidden.tsx` — the hidden strip that wraps other blocks.
- `src/Diff.test.tsx` — hunk kinds, the `+N −M` stat and the one-line blurb.

#### `packages/core`
- `package.json` — manifest; depends on contracts; SQLite is `node:sqlite`, which Bun provides and pi-durable's shipped adapter uses.
- `tsconfig.json` — project config; references contracts.
- `src/core.ts` — `createCore({ storage, engine, paths, settings })`: assembles the seven parts and the plugin host from the services it is handed; it opens no file, builds no engine and reads no environment. It returns that core, whose `opened(cursor, awayMs)` emits `app.opened` (§2).
- `src/log.ts` — one logger; hook failures and load reports are read from it.
- `src/plugins/host.ts` — loads a manifest and module, holds the registration tables, produces the load report.
- `src/plugins/discover.ts` — finds bundled plugin folders under `plugins/` and installed ones under the data folder's `plugins/` at start.
- `src/plugins/manifest.ts` — reads and validates a plugin manifest and its app-version need.
- `src/plugins/registrations.ts` — one table per registration kind, with lookup helpers.
- `src/plugins/host.test.ts` — load order, a bad manifest, and an unknown hook name reported at load.
- `src/hooks/bus.ts` — `AsyncSeriesWaterfallHook` per hook, the deadline wrapper, error isolation and task handoff.
- `src/hooks/bus.test.ts` — order, draft replacement and a throwing handler skipped.
- `src/ducks/registry.ts` — duck spec documents, one version per save, origin rules.
- `src/ducks/resolve.ts` — spec to running duck: prompt, tools, model, mounts, driver and conversation.
- `src/ducks/prompt.ts` — assembles the prompt: registered sections, instructions, reply style, memories, the skills index, capability sections and `prompt.build`.
- `src/ducks/router.ts` — `caresAbout` and routine matching, `duck.wake`, and the fan-out cap.
- `src/ducks/queue.ts` — one turn per duck per room, one coalescing slot, and the parked slot.
- `src/ducks/tool-pipeline.ts` — validate, commit intent, execute, commit result.
- `src/ducks/limits.ts` — turn count, call depth, call-chain refusal and per-call timeouts.
- `src/ducks/reactions.ts` — the reaction record per change: matched ducks, hook returns, queue state and outcome.
- `src/ducks/replay.ts` — runs a duck against a recorded change in a scratch conversation.
- `src/ducks/registry.test.ts` — versions, rollback as a new version, and origin.
- `src/ducks/resolve.test.ts` — prompt order, tool union, mounts per capability, driver selection.
- `src/ducks/router.test.ts` — declared match, orchestrator wake, fan-out cap and coalescing.
- `src/ducks/tool-pipeline.test.ts` — validation error, intent written before execute, atomic result commit.
- `src/rooms/log.ts` — append-only messages with parts, thread replies and refs.
- `src/rooms/rooms.ts` — rooms, members, tabs, tab order and unread marks.
- `src/rooms/surfaces.ts` — surface versions, whole-surface history, comments, reactions and annotations.
- `src/rooms/watchlist.ts` — the watch list per room.
- `src/rooms/changes.ts` — change records with path, diff, watch state and room digest; the last 50 per room.
- `src/rooms/log.test.ts` — append order, thread root, and unread set in the same commit.
- `src/rooms/surfaces.test.ts` — version N+1, an old version still readable, an element-addressed note.
- `src/engine/session.ts` — one conversation's port handles for the core: which system prompt, tool list and model; it calls the adapter and `commit.ts`.
- `src/engine/waits.ts` — mints and consumes one-time wait keys and checks answer ownership.
- `src/engine/commit.ts` — the one transaction for a tool result, message part, surface version and documents.
- `src/engine/session.test.ts` — park and resume across a restart; a wrong answer is refused.
- `src/engine/commit.test.ts` — a crash leaves intent; the result commits atomically.
- `src/storage/db.ts` — opens the one SQLite file with one writer and WAL.
- `src/storage/paths.ts` — resolves the data folder's layout (`duck.db`, skills, ducks, rooms, pub) from the data folder it is given.
- `src/storage/documents.ts` — the versioned document store for specs, settings, skills and notes.
- `src/storage/migrations.ts` — schema version, copy beside, transactional migration and newer-version refusal.
- `src/storage/migrations.test.ts` — copy, rollback on failure, and a newer document refused.
- `src/storage/sweep.ts` — deletes an unreferenced `pub/` folder at startup.
- `src/storage/sweep.test.ts` — a referenced folder stays; an unreferenced one is deleted.
- `src/client/connection.ts` — the client protocol: what a client receives, in what order, and what a reconnect re-reads.
- `src/client/snapshot.ts` — builds the initial state a client reads.
- `src/client/patches.ts` — computes and applies state patches.
- `src/client/commands.ts` — dispatches a client command into the core.
- `src/client/token.ts` — mints the launch token in memory and hands it to a client once, in the handshake; the lock, not the token, refuses a second process (§11).
- `src/client/socket.ts` — the transport under it: listen on the local socket, check the token, parse and dispatch.
- `src/client/connection.test.ts` — snapshot, patch, reconnect and a bad token.

#### `packages/app`
- `package.json` — manifest; depends on contracts, core and engine-pi. This is the composition root: the only package that knows both the engine and the core exist.
- `tsconfig.json` — project config; references contracts, core and engine-pi.
- `src/main.ts` — process entry: calls the composition root on the folder `resolveDataDir` names, and stops cleanly on a signal.
- `src/compose.ts` — builds once, in the startup order of §12 and nothing else: take the lock, open `duck.db`, run the core's migration, open `SqliteStorage` under the `pi_` prefix, build the engine, call `createCore` with that storage and engine, discover plugin folders, `resume()`, call `core.opened(cursor, awayMs)` so the watcher posts its catch-up digest, then start the socket and the page server.
- `src/config.ts` — the data folder, the port, model keys from the environment, and the settings document it reads.
- `src/lock.ts` — `duck.lock` beside the database: created exclusively, holding the pid and an instance id and nothing secret, with takeover of a lock whose pid is gone.
- `src/compose.test.ts` — a second core on one database is refused before the file is opened; a missing plugin folder is reported and the rest starts.

#### `packages/engine-pi`
- `package.json` — manifest; the only package that depends on `pi-durable`. Not a plugin folder: it is a library `packages/app` calls.
- `tsconfig.json` — project config; references contracts.
- `src/index.ts` — exports `createEngine({ storage })`.
- `src/adapter.ts` — implements the `Engine` port over the engine.
- `src/transactions.ts` — maps a core commit onto the engine's own transaction.
- `src/resume.ts` — startup recovery: safe calls replay, unsafe calls return an interrupted result.
- `src/adapter.test.ts` — a turn with a tool call survives `kill -9` and resumes.

#### `plugins/driver-model`
- `plugin.json` — manifest: id `driver-model`, version and the app version it needs.
- `package.json` — manifest; depends on contracts.
- `tsconfig.json` — project config; references contracts.
- `src/index.ts` — registers the `model` driver and the base prompt section.
- `src/driver.ts` — runs a turn through the engine and the tool loop.
- `src/input.ts` — builds the turn input from the spec, the blind setting, the room digest and watched files.
- `src/parts.ts` — maps engine events to message parts.
- `src/prompt.ts` — the base rules section ("nudge, never answer") and its place in the prompt order.
- `src/driver.test.ts` — blind and full input, a block part, and a tool loop.

#### `plugins/watcher`
- `plugin.json` — manifest: id `watcher`; registers the durable task, the `files.watch` capability, the `files` tab type and the watcher duck.
- `package.json` — manifest; depends on contracts and ui.
- `tsconfig.json` — project config; references contracts and ui.
- `src/index.ts` — registers the task, the capability, the tab type, the system duck and the `files.search` and `files.pick` hooks.
- `src/search.ts` — the `files.search` hook: where a string appears inside what the room watches.
- `src/pick.ts` — the `files.pick` hook: the system dialog, one at a time, spawned with an argument array.
- `src/task.ts` — the durable watch task: file events, the change cursor and reopen catch-up.
- `src/group.ts` — 200 ms of quiet and a 2 s ceiling for one grouped change.
- `src/diff.ts` — `diff`'s `structuredPatch` on a file up to 1 MB, mapped into our hunk model.
- `src/edit-card.ts` — builds the `data-edit` part and its one line of why.
- `src/watch-config.ts` — capability tools to add, remove and read watched patterns.
- `src/files-tab.tsx` — the room files tab view.
- `src/duck.ts` — the code driver that turns a change set into edit cards, with no model call.
- `src/group.test.ts` — quiet window, ceiling and several editor events for one save.
- `src/diff.test.ts` — add, delete and context hunks, stat, and the 1 MB cut.
- `src/pick.test.ts` — the answer, a cancel, a busy refusal, and a platform with no dialog.
- `src/task.test.ts` — cursor, catch-up after a gap, and one card per room.

#### `plugins/schedule`
- `plugin.json` — manifest: id `schedule`; registers the schedule trigger and its durable task.
- `package.json` — manifest; depends on contracts.
- `tsconfig.json` — project config; references contracts.
- `src/index.ts` — registers the trigger kind and the task.
- `src/task.ts` — one durable timer; coalesces a missed run into one wake.
- `src/parse.ts` — `Bun.cron.parse` for a schedule expression, then the next due time.
- `src/task.test.ts` — a due run fires once; a run missed while closed fires once on reopen.

#### `plugins/render-json-render`
- `plugin.json` — manifest: id `render-json-render`; registers renderer `json-render` and tab type `canvas.json-render`.
- `package.json` — manifest; depends on contracts, ui and json-render.
- `tsconfig.json` — project config; references contracts and ui.
- `src/index.ts` — registers the core half, the view half and the tab type.
- `src/core.ts` — `prompt`, `validate`, `applyPatch` and `elementIds` for a spec.
- `src/patch.ts` — maps our part patch onto `applySpecPatch` and `parseSpecStreamLine` from
  `@json-render/core`; it adds no patcher and no `fast-json-patch`.
- `src/view.tsx` — mounts a spec with the shared component set.
- `src/core.test.ts` — prompt text, a valid spec, a bad element and element ids.
- `src/patch.test.ts` — add, replace and remove an element; a bad path is refused.
- `src/view.test.tsx` — a spec renders, a patch updates it, and state survives an unrelated patch.

#### `plugins/render-openui`
- `plugin.json` — manifest: id `render-openui`; registers renderer `openui` and tab type `canvas.openui`.
- `package.json` — manifest; depends on contracts, ui, `@openuidev/lang-core` and the official React renderer.
- `tsconfig.json` — project config; references contracts and ui.
- `src/index.ts` — registers the core half, the view half and the tab type.
- `src/core.ts` — `prompt`, parse through the official parser, `validate`, patch by statement name and `elementIds`.
- `src/library.ts` — the OpenUI library generated from the contracts catalog.
- `src/view.tsx` — mounts OpenUI Lang through the official React renderer.
- `src/core.test.ts` — parse, a validation error and a statement patched by name.
- `src/view.test.tsx` — a statement renders, an edit merges by name, and view state stays.

#### `plugins/render-html`
- `plugin.json` — manifest: id `render-html`; registers renderer `html` and tab type `html`.
- `package.json` — manifest; depends on contracts and ui.
- `tsconfig.json` — project config; references contracts and ui.
- `src/index.ts` — registers the core half, the view half and the tab type.
- `src/core.ts` — validates a published-folder or outside-URL body and lists element ids for comments.
- `src/view.tsx` — the frame, the bridge messages, and the annotation layer outside the page.
- `src/view.test.tsx` — a published page in a message and in a tab; a comment crosses the bridge.

#### `plugins/capabilities`
- `plugin.json` — one manifest, id `capabilities`; registers every built-in capability except `files.watch` (the watcher's, §4), plus the `markdown` tab type and its view half.
- `package.json` — manifest; depends on contracts, ui, the MCP client library and `sanitize-html`.
- `tsconfig.json` — project config; references contracts and ui.
- `src/index.ts` — one registration function; each capability is built by its own module and appears as one entry.
- `src/blocks/` — `post_blocks`, validated against the catalog before a part is made.
- `src/canvas/` — `canvas_create`, `canvas_patch` and `canvas_read`; the renderer comes from the duck's `tabs.types`.
- `src/html/` — `publish_page` (copies a `/work` folder into `pub/<surface>/vN`, writes its CSP and records the hash) and `show_html { source: { folder } | { url } }`.
- `src/website/` — reads a configured site's page list into the duck's memories and binds `show_html` to that site; the config is the address.
- `src/markdown/` — `write_markdown`, `patch_markdown` and the markdown tab view.
- `src/workspace/` — list, read, write, move and delete inside the mounted paths, with `/skills` read-only.
- `src/shell/` — the `bash` tool, which starts in `/work`, and `bin/node`.
- `src/files-read/` — read and search over the room's watch list and the `/skills` mounts.
- `src/docs/` — `fetch_doc`, which returns a quote with its URL and title for citing; it is the one place a page's text is kept rather than framed, which is why it is not `show_html`.
- `src/ask/` — `ask_user` parks on a wait key; an answer resumes the call.
- `src/ducks/` — `list_ducks` and `ask_duck` with an owned conversation, depth and timeout.
- `src/memory/` — `remember`, `list_memories`, `edit_memory` and `forget`, which read and write the duck's memory document.
- `src/save/` — `save_surface` and `save_message` through a chosen target.
- `src/mcp/` — one capability per connected server as `mcp:<server>`, its tools wrapped with their schemas.
- Each module has one test beside it: the tools it registers, the prompt section it adds, and the one behavior it owns.

One package with one manifest is deliberate: every built-in capability is a module in the same shape a
third-party code plugin ships, and the host rule is unchanged — the app's own capabilities load through
the same registration path as anyone else's.

#### `plugins/market`
- `plugin.json` — manifest: id `market`; registers the market source.
- `package.json` — manifest; depends on contracts.
- `tsconfig.json` — project config; references contracts.
- `src/index.ts` — registers the bundled catalog and the source; owns install from a link.
- `catalog.json` — the catalog copy shipped in the app, so the page works on a fresh install.
- `src/source.ts` — refreshes from our repository and caches in the data folder's `market/`.
- `src/install.ts` — installs a skill folder, a duck spec or a plugin at a pinned commit.
- `src/inspect.ts` — reads a source before install and returns its needs.
- `src/link.ts` — recognizes a pasted git URL and picks the entry kind.
- `src/preview.ts` — fetches a featured preview into the market cache.
- `src/link.test.ts` — a skill URL, a duck spec URL and a plugin URL each pick the right kind.
- `src/install.test.ts` — install at a pinned commit, a mismatch refused, and an update reported.

#### `plugins/save-markdown`
- `plugin.json` — manifest: id `save-markdown`; registers save target `markdown`.
- `package.json` — manifest; depends on contracts.
- `tsconfig.json` — project config; references contracts.
- `src/index.ts` — registers the target.
- `src/markdown.ts` — front matter, the text, and blocks as fences and links.
- `src/copy-page.ts` — copies a published page beside the note.
- `src/markdown.test.ts` — front matter, a diff fence, a file link and the copied page.

#### `plugins/web-host`
- `plugin.json` — manifest: id `web-host`; registers the web host and the page route for the app build.
- `package.json` — manifest; depends on contracts.
- `tsconfig.json` — project config; references contracts.
- `src/index.ts` — starts the static server on the local port and registers its address.
- `src/handshake.ts` — hands the launch token to a browser tab and accepts the socket from it.
- `build/` — the built `apps/web` output, copied in at build time.
- `src/index.test.ts` — the build is served, the token is handed over, and a missing build reports.

#### `plugins/page-server`
- `plugin.json` — manifest: id `page-server`; registers the page server.
- `package.json` — manifest; depends on contracts.
- `tsconfig.json` — project config; references contracts.
- `src/index.ts` — starts the server on a local port and registers its address.
- `src/server.ts` — serves `pub/<surface>/vN/`, market previews, and each installed plugin's view module.
- `src/path.ts` — resolves a request path inside the pub tree.
- `src/server.test.ts` — a multi-file page serves, a missing file is 404, and a path outside is refused.

#### `apps/web`
- `package.json` — manifest; depends on contracts, ui and the bundled view halves.
- `tsconfig.json` — project config; references contracts and ui.
- `index.html` — the page shell.
- `vite.config.ts` — dev proxy for the socket and the page server.
- `src/main.tsx` — mounts the app and reads the launch token.
- `src/App.tsx` — routes between rooms, ducks, the market and settings.
- `src/connection/socket.ts` — opens the one socket, carries the token and reconnects.
- `src/connection/store.ts` — snapshot then patches; the only client state.
- `src/connection/commands.ts` — typed senders for every core command.
- `src/connection/store.test.ts` — patch apply, reconnect snapshot, and a rejected stale patch.
- `src/shell/AppShell.tsx` — sidebar, room pane and tab strip.
- `src/shell/Sidebar.tsx` — rooms, ducks, market and settings entries with unread dots.
- `src/shell/UnreadDot.tsx` — the room and tab marks.
- `src/shell/UnreadDot.test.tsx` — a mark shows, clears on read, and never shows on a read room.
- `src/rooms/RoomView.tsx` — header, messages, composer and tabs.
- `src/rooms/MessageList.tsx` — order, thread replies and the hidden strip.
- `src/rooms/MessageRow.tsx` — author, parts, reactions and the thread action.
- `src/rooms/Composer.tsx` — text, mentions and file attach.
- `src/rooms/ThreadPanel.tsx` — replies and the ducks already in the thread.
- `src/rooms/RoomList.tsx` — create, rename and roster.
- `src/surfaces/SurfaceHost.tsx` — places a surface inline in a message or in a tab.
- `src/surfaces/TabStrip.tsx` — tabs by type and order.
- `src/surfaces/VersionPicker.tsx` — whole-surface history and reading an old version.
- `src/surfaces/AnnotationLayer.tsx` — comments and annotations outside the page.
- `src/surfaces/bridge.ts` — one action and comment envelope for all renderers.
- `src/surfaces/bridge.test.ts` — action, comment, and the element id and version carried.
- `src/views/registry.ts` — the bundled view halves (json-render, OpenUI, HTML, markdown, files), plus a dynamic import of each installed plugin's view half from the page server.
- `src/ducks/DuckList.tsx` — installed ducks and adding one to a room.
- `src/ducks/DuckSheet.tsx` — the spec editor: identity, mind, knowledge, powers, reach and bounds.
- `src/ducks/CapabilityPicker.tsx` — capabilities with their own config.
- `src/ducks/ModelPicker.tsx` — provider, model and thinking level.
- `src/ducks/SkillPicker.tsx` — attach installed skills; one skill, many ducks.
- `src/ducks/RoutineEditor.tsx` — instruction plus a schedule, file change, comment or new message.
- `src/ducks/TabSettings.tsx` — tab types and the maximum.
- `src/ducks/CreateDuck.tsx` — a new spec from scratch or from an installed duck.
- `src/ducks/DuckSheet.test.tsx` — a capability grant, a skill warning and a tab limit.
- `src/prompt/PromptWorkshop.tsx` — the four panels in one place.
- `src/prompt/FullPrompt.tsx` — the exact prompt, tool list and next input.
- `src/prompt/ReplayPanel.tsx` — a recorded change, a scratch run and the preview column.
- `src/prompt/HistoryPanel.tsx` — versions, a diff between two, and rollback.
- `src/prompt/ReactionRecord.tsx` — why a duck did or did not react.
- `src/prompt/ReplayPanel.test.tsx` — a replay posts nothing and renders the parts it would have sent.
- `src/market/MarketPage.tsx` — the shelf, trust filter and search.
- `src/market/EntryCard.tsx` — entry, needs, trust and the install action.
- `src/market/PreviewFrame.tsx` — the live preview before install.
- `src/market/InstallDialog.tsx` — source, pinned commit and needs before install.
- `src/settings/SettingsPage.tsx` — the config page.
- `src/settings/ModelKeys.tsx` — keys per provider, environment first and written only when absent.
- `src/settings/PluginReport.tsx` — loaded plugins, their hooks, handler errors and orphaned rows after an uninstall.
- `src/settings/SaveFolders.tsx` — the folders save targets write into.
- `src/files/FileEditor.tsx` — a plain markdown view that saves to disk.

#### `apps/desktop`
- `package.json` — Tauri CLI scripts and the app version.
- `src-tauri/Cargo.toml` — the Rust crate and Tauri v2 dependencies.
- `src-tauri/tauri.conf.json` — window, identifier, bundle and the core sidecar.
- `src-tauri/build.rs` — the Tauri build script.
- `src-tauri/src/main.rs` — binary entry; calls the library.
- `src-tauri/src/lib.rs` — app setup, the window, and starting the core.
- `src-tauri/src/shell.rs` — builds the core command and reads the launch token; unit tests inside.
- `src-tauri/capabilities/default.json` — the window's Tauri command set.
- `src-tauri/icons/icon.png` — the placeholder app icon.

### Build order

Eleven stages. A failed check stops the next stage. §13 is the one record of what a check settled;
`docs/unverified-claims.md` holds the raw output of Stage 0 and nothing else, and a result changes §13
first.

#### Stage 0 — Settle the unverified claims

The claims §13 lists run first, in the order below. Every check is a script under `poc/`, which stays as
the harness.

| Claim | State going in | Check | Passes when |
|---|---|---|---|
| pi-durable runs on Bun | Settled by `poc/spike-pi-durable-bun` | Nothing to run | — |
| A real model provider works | Settled by `poc/spike-real-provider` | Nothing to run | — |
| One Zod catalog serves both renderers | Settled, with a 109-line adapter | Nothing to run | — |
| Edit support in both libraries | Settled: `applySpecPatch` and `mergeStatements` | Nothing to run | — |
| A Node build script runs under Bun | Settled, with two caveats (§7) | Nothing to run | — |
| Partial tool arguments | Exposed by the engine; the provider decides the shape | Nothing to run | — |
| A Tauri webview frames a `127.0.0.1` page | Open | Frame a page from the page server and post a message back | The page shows and the message arrives |
| A page frames in a browser tab too, not only in Tauri | Open | Load the same framed page in Chrome | It shows and its message arrives |
| An outside site's page shows in the HTML frame | Open | Open an embeddable page in Tauri and in a browser | It shows in both, and one that refuses to be framed stays empty |
| A featured preview is served before install | Open | Fetch an entry, frame its preview, install nothing | The preview shows and nothing is written |
| 200 messages keep the mark inside 1 s | Open | Append 200 realistic blocks; measure the commit | The commit stays well inside 1 s and the 256 KB segment cap is confirmed or adjusted |

Checks: the four open rows, run as scripts in `poc/`; each verdict lands in §13, and the measurement's
number lands in the Non-Functional Requirements table.

#### Stage 1 — Workspace and composition root

Built: root config, `packages/contracts` (including the wire contract), `packages/core`'s storage,
migrations, plugin host, hook bus and client connection, `packages/engine-pi`, the composition root in
`packages/app` with its lock and startup order, and `plugins/web-host`.

Checks:
- `bun test packages/contracts/src packages/core/src/plugins packages/core/src/hooks packages/core/src/storage packages/core/src/client packages/engine-pi/src packages/app/src`
  — the migration runs in one transaction, a bad manifest and an unknown hook name are reported, the
  prefix keeps the two schemas apart, a second core is refused before the file is opened, and a
  `kill -9` turn resumes.
- End to end: `bun run dev` with `DUCK_DATA_DIR` naming a scratch folder; the core prints the URL with
  its token, the web shell opens connected and shows no rooms. Observable result: the socket reports one
  client; a second `bun run dev` on the same data folder refuses with the lock's pid.

#### Stage 2 — Rooms, ducks and a model turn

Built: room log, rooms, surfaces, watch list; duck registry, resolve, prompt, router, queue, tool
pipeline, limits, budget and compaction settings; `plugins/driver-model`; the `blocks` capability; the
room list, composer, message design and duck sheet.

Checks:
- `bun test packages/core/src/rooms packages/core/src/ducks packages/core/src/engine plugins/driver-model/src`
  — append order, a version N+1, prompt order, the fan-out cap, a validation error, and a crash that
  leaves intent.
- End to end: create a room, create a model duck with `blocks`, mention it. Observable result: an answer
  with text and one block part lands in order in the room log, and the duck's spend rises by one turn.

#### Stage 3 — Watcher and the done criterion

Built: the watcher task, grouping, diff, the edit card, `files.watch`, the files tab, unread marks and
the watcher duck.

Checks:
- `bun test plugins/watcher/src apps/web/src/shell`
- End to end, the done criterion: save a watched file. Observable result: within about one second the
  room and its tab show the unread mark and the edit card with a diff; a model duck whose `caresAbout`
  matches posts an answer whose first rendered part arrives within about eight seconds; replying to it
  lands in the room.

#### Stage 4 — Renderers, canvases and tabs

Built: the three renderers, the page server, the `canvas` and `markdown` capabilities, the surface host,
the tab strip, the version picker, the annotation layer, the bridge and the view registry.

Checks:
- `bun test packages/ui/src packages/contracts/src plugins/render-json-render/src plugins/render-openui/src plugins/render-html/src plugins/page-server/src`
- End to end: a json-render duck builds a canvas and patches it to v2 while v1 stays readable; an OpenUI
  duck merges an edit by name; a published page runs in the frame and posts a comment unchanged; a duck
  with an installed plugin's tab type renders it in a browser tab. Observable result: four tabs, four
  versions, and the installed plugin's tab drawn by the prebuilt module the plugin folder carries.

#### Stage 5 — Capabilities and triggers

Built: `html`, `website`, `workspace`, `shell`, `files.read`, `docs`, `ask`, `ducks`, `memory`, `save`
and `mcp` in `plugins/capabilities`, and `plugins/schedule`.

Checks:
- `bun test plugins/capabilities/src plugins/schedule/src`
- End to end: a duck with `website` and `html` shows an outside page in a message and in an HTML tab; a
  duck with `workspace` and `shell` builds a page in `/work` and publishes it; `ask_user` parks and
  resumes after a restart; an orchestrator calls another duck and both answers land in order; a routine
  on a schedule fires once, and one missed while closed fires once on reopen.

#### Stage 6 — Prompt workshop

Built: the reaction record, replay, the workshop commands, and its four client panels.

Checks:
- `bun test packages/core/src/rooms apps/web/src/prompt`
- End to end: open a duck's sheet and compare the full prompt with the resolved prompt; run a replay
  against a recorded change. Observable result: the replay posts nothing and draws the parts it would
  have sent; a rollback writes an old version forward as a new one.

#### Stage 7 — Skills and install

Built: install and inspect in `plugins/market`, git fetch at a pinned commit, local folder install, the
needs scan, skill attach, the skills index in the prompt, the `/skills` mounts and the `bin/node` shim.

Checks:
- `bun test plugins/market/src`
- End to end: install a fixture skill from a local git folder and attach it to a duck; ask something the
  skill answers. Observable result: the duck reads `SKILL.md` on demand and a Node build script runs
  through the shim; a flag the shim does not know is refused with a message and a non-zero exit (§7).

#### Stage 8 — Marketplace

Built: the bundled catalog, source refresh and cache, preview fetch, install from a link, the shelf,
entry cards, the preview frame, the install dialog and updates.

Checks:
- `bun test plugins/market/src`
- End to end: on a fresh project, open the market. Observable result: a featured fixture skill shows its
  live preview before install; installing it at the pinned commit creates its starter duck and the duck
  works in a room; a pasted git URL installs a skill, a duck and a plugin; an update shows the new commit
  and waits for a decision.

#### Stage 9 — Save target and file editing

Built: `save-markdown`, `save` wired to the bundled target, the save folder setting, the path on the
message, and the file editor.

Checks:
- `bun test plugins/save-markdown/src apps/web/src/rooms`
- End to end: save a surface and a message. Observable result: a markdown file with front matter and
  fences appears in the chosen folder, a published page is copied beside it, and editing a file in the
  interface and saving it makes the watcher record a change.

#### Stage 10 — Tauri shell

Built: `apps/desktop`, the window, the core sidecar, the token handoff, the icon and the Tauri config.

Checks:
- `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` — the unit tests beside `shell.rs`: the
  core command it builds and the token it reads.
- End to end: `bun run build:desktop` and open the app. Observable result:
  it starts the core and shows the room; a second process is refused; saving a watched file still shows
  the mark; the published page and the outside page both show in the window; the token never appears in
  a file or in `ps`.

### Parallel build map

The stages group into waves that share no code. Within a wave, each unit is one package or one plugin
folder, built and tested alone.

| Wave | What can be built at once | Needs before it |
|---|---|---|
| 0 | The Stage 0 scripts, one per claim | Nothing |
| 1 | `packages/contracts` first and alone; then `packages/core`'s storage and host, `packages/engine-pi`, `packages/app`, `plugins/web-host`, `packages/ui` | Contracts |
| 2 | `packages/core`'s rooms, ducks and engine; `plugins/driver-model`; `plugins/capabilities`; `apps/web`'s shell | Wave 1 |
| 3 | `plugins/watcher`; `plugins/render-json-render`; `plugins/render-openui`; `plugins/render-html`; `plugins/page-server` | Wave 2 |
| 4 | `plugins/capabilities`' remaining modules; `plugins/schedule`; `plugins/market`; `plugins/save-markdown`; `apps/web`'s workshop, market and message panels | Wave 3 |
| 5 | `apps/desktop` | Wave 1, any time after `packages/app` starts a core |

One rule holds across every wave: a worker edits only its own package or plugin folder. It may ask for a
contracts change and may not make one; the change is made once by whoever owns `packages/contracts`,
because every other unit compiles against it.

---
title: duck legion — system architecture
date: 2026-12-06
description: How ducks (agents) are declared, what a duck has and can do, the tool-calling system everything turns on, the three canvas renderers (json-render, OpenUI, HTML), the duck file system with installable skills, the marketplace, and the agent engine choice.
tags: [architecture, agents, tool-calling, generative-ui, pi-durable]
---

# Duck Legion — architecture

> Proposal. Design choices here are open until Yuri settles them. Product requirements, open points
> and spikes live in `PLAN.md`.

Settled so far: the core process runs on Bun; the interface is React with Tamagui in a Tauri shell;
OpenUI uses its official React renderer; ducks are not confined.

**Governing principle, decided 2026-12-06 and not yet worked into the sections below:** the agent is
the smallest unit and need not be AI (it can be programmatic code, such as a file or folder watcher);
the core is thin; the system is plugin-first, with internal interfaces built as hooks that agents and
extensions plug into, in the way pi handles extensions. Where a section below describes a fixed
built-in part, read it as a candidate extension.

Decided after this file was written, and not yet worked into the sections below (the design draft
does that; the full list is in `PLAN.md` under "Decided"): a duck can be code and not AI (the file
watcher duck writes edit cards); blind is a setting on one kind of duck; nothing runs while the window
is closed; a duck has one canvas renderer; there is no permission or approval machinery; a duck can
show an outside website's page in a frame (the unseel duck); tabs have types, the default is one duck
one tab, and a message can be json-render, OpenUI or HTML while staying within the message design.

Companion to `PLAN.md` (product) and `FEATURES.md` (behavior log). This file answers five questions:

1. What is a duck, exactly — what does it have, and what can it do?
2. How does tool calling work, since everything turns on it?
3. How do json-render, OpenUI and HTML live side by side?
4. Where do ducks keep files, and how do installed skills run?
5. Which agent engine runs the loop?

Facts about external libraries come from research done on 2026-12-06. Anything not verified is marked
**unverified** and has a spike in `PLAN.md`.

## 1. The system in one page

```
┌──────────────────────── Tauri shell (Rust) ────────────────────────┐
│  window, menus, updater, starts and stops the core process          │
│                                                                     │
│  ┌──────────── webview: React app ──────────────┐                   │
│  │ chats · threads · tabs · duck editor · market │                  │
│  │ renderer views: json-render │ openui │ html   │                  │
│  └───────────────▲──────────────────┬────────────┘                  │
│        view state│(snapshots+patches)│ user events                  │
│                  │   local WebSocket │ (per-launch token)           │
│  ┌───────────────┴──────────────────▼────────────┐                  │
│  │ core process (TypeScript sidecar)              │                 │
│  │  host ── rooms, router, API, signal auth       │                 │
│  │  duck registry ── specs (data)                 │                 │
│  │  capability registry ── tools + prompts (code) │                 │
│  │  renderer cores ── validate, patch, prompt     │                 │
│  │  engine port ── pi-durable adapter             │                 │
│  │  workspace ── duck folders, path-checked tools │                 │
│  │  page server ── serves published pages only    │                 │
│  └───────────────────────┬────────────────────────┘                 │
│                          │                                          │
│   .rubber-duck/  duck.db (SQLite, one writer) · skills/ · ducks/    │
│                  rooms/<room>/work/ · rooms/<room>/pub/             │
└─────────────────────────────────────────────────────────────────────┘
```

The core is detached from any interface (decided). It holds all state and logic and exposes one
connection; the React interface is a client of it, and a terminal interface could be a second client
later. The one part that lives in a client is drawing: each renderer's view half (§5.2). A terminal
client would bring its own views, or show a simpler form of the same content.

The Tauri shell is optional. The core process also serves the interface itself, so the same app opens
in a browser as a web app. The interface talks to the core only over the local connection, never
through Tauri-only calls, so both ways of running behave the same.

Three rules shape everything below:

- **A duck is data. A capability is code.** Users create and edit ducks in the interface. Ducks can only
  be granted powers that exist as capabilities in the registry.
- **A duck acts only through tool calls.** Posting a rich block, building a canvas, asking you a question,
  asking another duck, reading a file: all are tools. Nothing else changes state.
- **A duck is a full agent harness.** It has files, a shell, skills, memory and other ducks to call,
  like a coding agent. Its file tools work only inside its own workspace.
- **Committed state is the source of truth.** The interface renders what is in the database. A kill at
  any moment loses nothing that was shown.

## 2. The duck

### 2.1 What a duck has

A duck is a spec: one record, editable in the duck sheet, stored as a versioned document.

| Group | Field | Meaning |
|---|---|---|
| Identity | `id`, `name`, `title`, `description`, `color`, `origin` | Who it is in the room. `origin` is `system`, `installed` or `custom`. |
| Mind | `instructions`, `replyStyle` | The duck's own prompt and how it answers. |
| Mind | `model` | Provider, model id, thinking level. Falls back to the app default. |
| Knowledge | `memories[]` | Short facts the duck keeps. The user edits them; the duck may add if granted `memory`. |
| Knowledge | `skills[]` | Installed skill folders, attached by reference (§6.2). One skill can sit on many ducks. |
| Powers | `capabilities[]` | Granted capability ids, each with its own config (for example the docs URLs). |
| Perception | `sees` | What reaches the duck: `brief` (one instruction, blind), `room` (the chat), `files` (the watch list). |
| Triggers | `wakesOn[]` | What starts a turn: `mention`, `dispatch` (another duck asks), `file-edit`, `comment`, `schedule`. |
| Limits | `permissions`, `maxTurns`, `budget` | Per-tool `allow` / `ask` / `deny`, and a cap on turns and spend. |

```ts
// packages/contracts — the only place this shape is defined
const DuckSpec = z.object({
  id: z.string(), name: z.string(), title: z.string(), description: z.string(),
  color: DuckColor, origin: z.enum(["system", "installed", "custom"]),
  instructions: z.string(), replyStyle: z.string().optional(),
  model: ModelRef.optional(),
  memories: z.array(z.string()),
  skills: z.array(SkillId),
  capabilities: z.array(z.object({ id: CapabilityId, config: z.unknown() })),
  sees: z.array(z.enum(["brief", "room", "files"])),
  wakesOn: z.array(Trigger),
  permissions: z.record(ToolName, z.enum(["allow", "ask", "deny"])),
  maxTurns: z.number().optional(), budget: Budget.optional(),
})
```

The marketplace ships the same record, pre-filled. Installing a duck adds the spec only. A duck that
names a capability this build does not have installs with that power greyed out; it never fails.

### 2.2 What a duck can do: capabilities

A capability is the unit of power. It is a package of code registered at startup:

```ts
defineCapability({
  id: "canvas.json-render",
  description: "Build and edit a canvas from the component catalog",
  config: z.object({}),            // shown as a form in the duck sheet
  tools: [canvasCreate, canvasPatch, canvasRead],
  prompt: (config) => "...",       // added to the duck's system prompt only when granted
  surface: { placement: "tab", renderer: "json-render" },   // optional: a tab the duck owns
  permission: "allow",             // default; the duck spec can tighten it
})
```

Granting a capability to a duck does three things: adds its tools to the duck's tool set, adds its
prompt section, and (if it declares a surface) lets the duck own that tab. Removing the grant removes
all three. No duck edits another duck's surface.

The starting set:

| Capability | Tools it grants | Notes |
|---|---|---|
| `blocks` | `post_block` | Rich inline message blocks: figure, code, table, stats, mermaid, hidden note. |
| `canvas.json-render` | `canvas_create`, `canvas_patch`, `canvas_read` | Canvas as a json-render spec. |
| `canvas.openui` | `canvas_create`, `canvas_patch`, `canvas_read` | Canvas as OpenUI Lang. |
| `workspace` | `read`, `write`, `edit`, `list`, `search` | The duck's own files (§6.1). Needed by any skill that produces files. |
| `shell` | `bash` | Runs commands from the duck's working folder (§6.3). Needed by skills that ship build scripts. |
| `page.html` | `publish` | Publishes a file or folder from the workspace as a sandboxed page (§6.4). |
| `markdown` | `explain_write` | The plain explainer tab. |
| `files.read` | `read_file`, `list_files`, `search_files` | Your code, scoped to the room's watch list. Read only. |
| `files.watch` | `watchlist_publish` | The files tab. |
| `docs` | `docs_fetch`, `docs_quote` | Config: documentation URLs. |
| `ask` | `ask_user` | Ask you a question and wait, for hours if needed. |
| `ducks` | `ask_duck`, `list_ducks` | Send one instruction to another duck and get its answer. |
| `memory` | `remember`, `forget` | Write to its own `memories`. |
| `mcp:<server>` | that server's tools | Each connected MCP server appears as one capability. |

"Ducks read your code but never write" is the product's concept, held by the ducks' prompts (§6.6). It
is not a hard rule of the system: the interface can open files and edit them, and consolidated output
such as the explainer's pages can be saved outside the app for future reference (an Obsidian
integration is one target). Neither is designed yet.

### 2.3 How a spec becomes a running duck

When a duck joins a room, the host resolves the spec into an engine configuration:

```
system prompt = base rules ("nudge, never answer")
              + duck.instructions + replyStyle
              + skills: name and one-line description only; the duck opens SKILL.md when it needs it
              + memories
              + prompt section of each granted capability
tools         = union of tools of granted capabilities, filtered by permissions ≠ deny
model         = duck.model ?? app default
```

Editing a duck in the interface re-resolves it; the change applies from that duck's next turn.

## 3. Rooms and orchestration

A chat is a room. Several ducks sit in it, but an agent engine conversation holds one agent, so:

- **The room log** is the shared, ordered list of messages you see. It belongs to the host, not to any
  duck.
- **Each duck has its own private conversation per room.** That is where its model turns and tool calls
  live.
- **The router** connects the two. It decides which duck wakes, and what that duck is shown.

```
event (you post, file edit, comment, schedule, a duck's ask_duck)
   └─► router: which ducks have a matching trigger?
          └─► for each: build its input from `sees`
                 brief → the one instruction only
                 room  → the new room messages since its last turn
                 files → attached file contents within the watch list
                 └─► submit to that duck's conversation (dedup key = event id + duck id)
                        └─► duck runs: model → tool calls → … → final answer
                               └─► tool results and the answer are posted to the room log
```

Orchestration is itself tool calling. The owner duck (`duck`, the pair programmer) holds the `ducks`
capability and dispatches work with `ask_duck(duckId, instruction)`. The tool submits to the target
duck's conversation and parks until it settles, holding no process. A user `@mention` takes the same
path without the owner in between. There is no separate workflow engine.

Driving an external CLI agent is how OpenBot works, and it comes in the same way here: a provider names
the driver that runs a duck, and a source that manages installed agents registers it. The Claude Agent
SDK is that path today (`plugins/driver-claude` registers the `claude` provider and its driver); an ACP
agent registers the same way. The engine port in §8 is still the seam for the bundled loop.

## 4. The tool-calling system

### 4.1 Tool contract

```ts
defineTool({
  name: "canvas_patch",
  description: "...",
  parameters: z.object({ ... }),     // validated before execute; errors go back to the model
  replay: "safe" | "unsafe",         // may it be rerun after a crash?
  risk: "read" | "render" | "ask" | "external",   // feeds the permission default
  execute(args, ctx) → ToolResult,
})

type ToolResult = {
  output: string,          // what the model reads next
  part?: MessagePart,      // what the room shows (a block, a surface reference, a question card)
  park?: { signal, until? } // suspend until an outside answer arrives
}
```

A tool result has two audiences on purpose. `output` is short text for the model ("canvas v4 saved,
2 validation warnings: …"). `part` is the rich payload for you. The model never has to re-read its own
canvas to continue, and you never see raw tool text.

### 4.2 The call pipeline

Every tool call, from any duck, goes through the same five steps:

1. **Validate** the arguments against the schema. A failure returns a readable error to the model, which
   retries.
2. **Gate** by permission. `allow` runs. `deny` returns a refusal. `ask` parks the call and shows you an
   approval card; your answer resumes it.
3. **Commit the intent** before running, so a crash is detectable.
4. **Execute.**
5. **Commit the result** together with its room-log part and any surface version, in one transaction.

### 4.3 Waiting on a person

`ask_user`, approvals, and `ask_duck` all use one mechanism: the tool returns `park`, the call holds no
process, and it survives restarts. The answer arrives as a signal. The host is the only thing allowed to
send signals, and it checks that the answer comes from the interface for that exact pending call.

### 4.4 Crashes

- A `replay: "safe"` tool (reads, renders that write a keyed version) is rerun.
- An `unsafe` tool is not rerun. The model receives an "interrupted" result and decides what to do.
- Tools that create things use an idempotency key (call id), so a rerun cannot create a second canvas
  version.

### 4.5 Message parts

A room message is `{ author, parts[] }`, following the Vercel UI-message part shape already used in the
mock's payload pins: `text`, `tool-<name>` (with state), and `data-*` parts for our own blocks
(`data-surface`, `data-edit`, `data-question`, `data-hidden`). A message can be only parts, with no text.

## 5. Rendering: three renderers, one contract

json-render, OpenUI and HTML are capabilities of the interface. Each is exposed to ducks through a
capability, and each is a different way to fill the same thing: a **surface**.

### 5.1 Surface

```ts
type Surface = {
  id, roomId, ownerDuckId,
  renderer: "json-render" | "openui" | "html" | "markdown",
  placement: "inline" | "tab",     // a block in a message, or a duck-owned tab (the canvas)
  title, version,                  // every write makes version N+1; old versions stay readable
  body: string | object,           // renderer-specific
}
```

A canvas is a surface with `placement: "tab"`. An inline rich block is a surface with
`placement: "inline"`. Same storage, same versioning, same comments.

### 5.2 Renderer contract

Each renderer is one package with two halves, so the model gets validation errors without a browser:

| Half | Runs in | Responsibilities |
|---|---|---|
| core | core process | `prompt()` for the model, `validate(body)`, `applyPatch(body, patch)`, `elementIds(body)` |
| view | webview | `mount(element, body, bridge)` |

| | json-render | OpenUI Lang | HTML |
|---|---|---|---|
| Body | JSON: `root` + flat `elements` map | Lines of `name = Component(args)` | A published folder: an entry HTML file plus its assets |
| Edit an existing surface | RFC 6902 patches by path | Re-emit changed statements, merged by name | Edit files in the workspace, publish again |
| Element id (for comments) | element key | statement name | `data-duck-id` attribute |
| React view | Official `@json-render/react` | Official `@openuidev/react-lang` | `<iframe sandbox>` |
| Token cost | Higher | About half, by the project's own benchmark (not independently checked) | Highest |
| Freedom | Catalog only | Catalog only | Anything |

Why keeping both catalog renderers is cheap: both define components with Zod schemas. We define the
component catalog **once** and generate the json-render catalog and the OpenUI library from it. One set
of React components (built with Tamagui) backs both. **Unverified** that one Zod definition serves both without adapters
(OpenUI arguments are positional, in schema key order).

### 5.3 The bridge: how interaction comes back

All three views report through one bridge, so a duck never needs to know which renderer you touched:

```
action  { surfaceId, version, elementId, name, params }   a button press, a form submit
comment { surfaceId, version, elementId, text }           your note on an element
```

- A **comment** becomes a room message that references the element, as in the mock. It wakes ducks
  with the `comment` trigger.
- An **action** resolves a parked `ask_user` if one is waiting on it. Otherwise it wakes the owning duck
  with the action as input.

Mapping per renderer: json-render action handlers call the bridge; OpenUI's `@ToAssistant` and `@Run`
call the bridge; the HTML frame posts messages to its parent.

### 5.4 HTML is untrusted

HTML pages are files a duck wrote, often with a third-party skill. They are served and framed as
hostile content. The full design is in §6.4.

### 5.5 Streaming

The engine streams by committing partial state about every 100 ms, not by token events. Text streams
smoothly enough. Whether partial tool-call arguments are exposed is **unverified**, so the first version
shows a surface when its tool call completes, with a "building…" placeholder while it runs.

## 6. Duck file system and skills

Skills like [anatomy](https://github.com/wheresryan22/anatomy) are folders: a `SKILL.md`, a drawing
kit, reference notes and Node build scripts. Using one means reading its files, writing a build script,
running it with Node, and getting an HTML page with assets out. So a duck needs real files and a real
shell.

### 6.1 Layout

On disk, everything is under `.rubber-duck/`:

```
.rubber-duck/
  duck.db
  skills/<skill>/                 installed skill folders, exactly as published
  ducks/<duck>/home/              a duck's own long-lived files, shared across rooms
  rooms/<room>/work/<duck>/       a duck's working folder in one room
  rooms/<room>/pub/<surface>/vN/  published pages: frozen copies, one folder per version
```

A duck never sees those paths. It sees four mounts:

| Mount | Access | What it is |
|---|---|---|
| `/work` | read, write | Scratch and builds for this room. The shell starts here. |
| `/home` | read, write | Things the duck keeps between rooms: notes, reusable pieces. |
| `/skills/<name>` | read only | Only the skills attached to this duck. |
| `/watch` | read only | Your files on the room's watch list. Present only with `files.read`. |

Ducks cannot see each other's folders. Sharing happens by publishing, or by passing text through
`ask_duck`.

### 6.2 Skills

- **Format.** The open Agent Skills format: a folder with `SKILL.md` at its root (name and description
  in the header, instructions in the body), plus any scripts, kits and references. The small one-line
  skills in the mock are the same format with nothing but a `SKILL.md`.
- **Install.** From the marketplace, a git URL, or a local folder, into `.rubber-duck/skills/`. The
  layout matches what `npx skills add` produces, so existing skills install unchanged.
- **Attach.** A skill is attached to ducks in the duck sheet, as in the mock. One skill, many ducks.
- **Load on demand.** Only the name and description go into the duck's prompt. The duck reads
  `SKILL.md` and the reference files with its `read` tool when the task calls for it. A 10 MB skill
  costs a few dozen tokens until it is used.
- **Needs.** At install, the host scans the skill for what it will need (shell, Node, a browser, the
  network) and shows it. Attaching a skill with scripts to a duck without `workspace` and `shell` shows
  a warning with a one-click grant.
- **Trust.** A skill's scripts are someone else's code running on your machine. They run with your permissions.

### 6.3 No confinement

Decided: no sandbox, no container, no guardrails. Each duck has its own folders (§6.1) so its files have
a place to live and a page has somewhere to be published from. That is organisation, not enforcement.
What keeps a duck to explaining and rendering is its prompt (§6.6).

### 6.4 From files to a rendered page

```
duck writes /work/figure/build.mjs → bash: node build.mjs → /work/figure/out/index.html + assets
   └─► publish({ path: "figure/out", entry: "index.html", title })
          1. host copies the folder to rooms/<room>/pub/<surface>/vN/   (frozen, never edited again)
          2. host commits surface version N (with a content hash) and the room message part
          3. the interface shows it, inline or as the duck's tab
```

Version N exists before it renders, and old versions stay readable, as everywhere else. The duck keeps
editing `/work` freely; nothing you see changes until it publishes again.

How a published page is shown:

- The core process runs a **page server** on `127.0.0.1` at a random port. It serves only `pub/`
  folders, read only, at an unguessable address per surface version.
- The interface loads it in `<iframe sandbox="allow-scripts">`, without `allow-same-origin`. The page
  runs scripts and WebGL but has no origin: no cookies, no storage shared with the app, no access to
  the app window.
- The page server sends the content policy as a response header: scripts, styles and images from the
  page's own folder only, no outside network. Libraries a page needs (three.js and the like) must be
  in the folder, which is how skill kits already ship them.
- The page cannot reach Tauri commands. No capability in the Tauri config matches the page server's
  address.
- Comments and actions cross by `postMessage` through a small script the page server adds to each page.
  The interface accepts a message only when `event.source` is that frame's window. Commentable
  elements are those with a `data-duck-id` attribute; for pages that have none, comments attach to a
  point on the page.

Serving from a local server rather than inlining the HTML is what makes multi-file pages work, and it
puts the content policy in our hands rather than the webview's. **Unverified**: that the Tauri webview
on macOS frames a `127.0.0.1` page without extra configuration (spike 5).

### 6.5 Marketplace and featured skills

The marketplace lists two kinds of things, ducks and skills, from one catalog. Featured skills are the
front of the skills page: the ones that show what rich output looks like.

**Catalog.** One file, `catalog.json`, lists every entry. A copy ships inside the app, so the
marketplace works offline and on first launch. The app refreshes it from a repository we own and caches
it in `.rubber-duck/market/`. Nothing in the catalog is code; it points at where code lives.

```ts
const MarketEntry = z.object({
  id: z.string(), kind: z.enum(["skill", "duck"]),
  name: z.string(), tagline: z.string(), description: z.string(),
  author: z.string(), license: z.string(), tags: z.array(z.string()),
  source: z.object({ git: z.string(), ref: z.string(), path: z.string().optional() }),  // ref is a pinned commit
  trust: z.enum(["featured", "verified", "community"]),
  featured: z.object({ rank: z.number(), blurb: z.string(), preview: Preview }).optional(),
  needs: z.array(z.enum(["workspace", "shell", "node", "browser", "network"])),
  starterDuck: DuckSpec.optional(),      // skills only: a ready duck that uses it
})
```

**What makes an entry featured.** Three things the rest do not have:

- A place on the featured shelf, ordered by `rank`, picked by us.
- A **live preview**: a page the skill actually produced, shown in the same locked-down frame as any
  published page (§6.4). Skills like anatomy already ship built example pages, so the preview is a
  folder in the skill, not a screenshot we maintain. A still image is the fallback.
- A **starter duck**: a duck spec with the skill attached and the right capabilities granted. "Add"
  on a featured skill offers two paths: attach it to a duck you have, or add its starter duck (for
  anatomy, an "Anatomy Duck" with `workspace`, `shell` and `page.html`).

**The skills page**, top to bottom: featured shelf (large cards with the live preview, blurb, needs,
add), your skills and the ducks they sit on, then everything else grouped by tag, with search. Pasting
a git link into search installs any skill in the Agent Skills format as a `community` entry.

**Trust levels.**

| Level | Meaning | At install |
|---|---|---|
| `featured` | We picked it, read it, and pinned the commit. | Shows its needs; one confirm. |
| `verified` | We read it and pinned the commit. | Shows its needs; one confirm. |
| `community` | Anything from a link. Nobody checked it. | Shows its needs with a plain warning that it runs code. |

The trust level is information for the person installing; it changes nothing about how a skill runs.

**Install and update.**

1. Fetch the source at the pinned commit into `.rubber-duck/skills/<name>/`.
2. Scan what it needs and compare with what the catalog declares. A mismatch is shown.
3. Record it as installed, with the commit.
4. Attach to a duck, or add the starter duck.

An update is a new pinned commit in the catalog. The app shows it as available and never applies it
silently; if the new version needs more than the old one (say, network), it says so before you accept.

### 6.6 Writing and iterating on duck prompts

Prompts hold a duck's behavior, so the system has a place to write a prompt and iterate on it. Not
designed yet.

## 7. Storage

One SQLite file, `.rubber-duck/duck.db`, one writer (the core process). The interface never opens it.

| Stored thing | Shape |
|---|---|
| Duck specs, skills | Versioned documents |
| Room log | Append-only messages with parts |
| Duck conversations | Engine-owned entries (model turns, tool calls, results) |
| Surfaces | Versioned documents with full history |
| Notes, reactions | Documents keyed by `surfaceId:elementId` |
| Pending questions and approvals | Parked tool calls |

Files live on disk as laid out in §6.1. The database holds the record of each published version (path
and content hash); the folder holds the content. The copy is written first and the record second, so a
crash between the two leaves an unreferenced folder, which startup cleans up.

## 8. Agent engine

### 8.1 Recommendation: pi-durable, behind our own port

Read from the installed package (`@earendil-works/pi-durable` 1.8.0, MIT):

| Need | pi-durable |
|---|---|
| Survive a kill mid-turn | Yes. Everything is committed before it is shown; `resume()` recovers unfinished work. |
| Tool waits hours for a person | Yes, and this is its strongest part: a tool parks on a signal and holds no process. |
| Per-duck tools, prompt, model, set at runtime | Yes, per conversation, changeable between turns. Fits one conversation per duck per room. |
| Capability = tools + prompt section + hooks | Maps directly onto its "extension". |
| Permission gate | Yes, a `beforeTool` hook can block, rewrite or park. |
| Full harness: files, shell, compaction | Ships `read`, `write`, `edit`, `bash` tools, a working folder per conversation, and context compaction. We point them at the mounts in §6.1. |
| Skills | Not built in. Ours: the prompt section plus the `/skills` mount (§6.2). |
| Sub-agents | Not built in. A tool creates a child conversation and parks on it. That is our `ask_duck`. |
| Ask-user and approval tools | Not built in. We write them on signals. |
| Several agents in one conversation | No. Hence the room log and router in §3. |
| Providers | Many, plus any OpenAI-compatible gateway (aihub works). |
| Token-level streaming events | No. Committed partials only. |

Risks:

- **It is labelled experimental**, and the API changes between releases. Pin the exact version and upgrade
  on purpose.
- **It targets Node, and the runtime is decided as Bun with no fallback.** The shipped SQLite adapter
  uses `node:sqlite`, so we write and maintain a `bun:sqlite` adapter. The rest of its stack is
  **unverified** on Bun. Consequence: if spike 1 fails, the thing that changes is the engine (to the
  AI SDK fallback below), not the runtime.
- **Small community** (about 24 npm dependents). Its examples and spec are on GitHub, not in the package.

Because of the first risk, nothing outside one package imports pi-durable. The rest of the system talks
to a port:

```ts
interface Engine {
  configure(conversationId, { system, tools, model }): Promise<void>
  submit(conversationId, input, requestId): Promise<Submission>
  signal(callId, value): Promise<void>
  watch(conversationId, onChange): Unsubscribe
  resume(): Promise<void>
}
```

### 8.2 Alternatives considered

| Option | Why not first |
|---|---|
| Vercel AI SDK 6 `ToolLoopAgent` + our own persistence | Best streaming and provider support, mature. But we would build durability, parking and crash recovery ourselves, which is the hard part. **This is the fallback** if the pi-durable spike fails; the port above is shaped so it fits. |
| Mastra | Best built-in suspend and resume, SQLite-backed. A large framework that wants to own the app structure. |
| Vercel Workflow DevKit | Its local mode is documented as for development only; the queue is in memory. |
| Effect workflow | Durable APIs are marked unstable; reported SQLite locking issues. |
| Claude Agent SDK | The most complete harness, with skills built in. But Anthropic models only in practice, it spawns the Claude Code process, and it owns its own sessions and files. Useful later for an "external duck", not as the engine. |
| Temporal, Restate, Inngest, DBOS | Need a separate server process, or (DBOS) have no SQLite support in TypeScript yet. |

## 9. Packages

Dependencies point down only. Peers never import each other; they meet through `contracts`.

```
app (React)          shell (Tauri)
      │                   │
      └──────► host ◄─────┘        rooms, router, API, wiring — the only place things are composed
                 │
   ┌─────────────┼───────────────┬────────────────┐
engine-pi   capabilities/*   renderers/*   workspace  market  store
   └─────────────┴───────────────┴────────────────┘
                 │
             contracts            DuckSpec, Capability, Tool, MessagePart, Surface, bridge events
```

- `renderers/<name>` exports `core` (used by host) and `view` (used by app).
- `capabilities/<name>` holds its tools and prompt together, next to each other.
- Adding a renderer or a power is a new package plus one line of registration in `host`. Nothing
  existing is edited.

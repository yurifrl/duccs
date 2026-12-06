---
title: duck legion — pair-programming with a legion of rubber ducks
description: A chat to interact with a bunch of rubber ducks (agents) that will help you and provide guidence without giving you the answers.
---

# duck — pair-programming buddy

One binary, two surfaces: a terminal inbox and a local web app over the same durable store. This
document is the whole plan — product spec, UI vocabulary, architecture, file layout, build phases,
verification, risks and references. `mock.html` is the visual and behavioral reference: when the plan
and the mock disagree, the mock wins and the plan is updated.

## 0. Bundle

```
.agents/plans/duck-inbox/
  PLAN.md        this file — product + UI spec + architecture + phases + references
  FEATURES.md    the instruction log, refactored (one line per behavior, grouped)
  mock.html      the pixel/behavior reference; every feature below exists in it
  poc/           render mocks in four stacks + compare.html (see §18)
```

## 1. Product

`duck` is a pair-programming buddy: a single Bun-compiled binary that opens a TUI and a local web app.
The web app is an **inbox of chats**, one chat per watched file path. Ducks (agents) post messages into
chats; chats carry tabs owned by ducks (canvas, files, explain, page); pages and their versions live in
`.rubber-duck`. A chat is a durable conversation: every message, note, reaction and page version is
committed before it renders, and survives a kill.

The core loop:

1. The user watches files (`/files`, `/files name.md`).
2. A change produces an edit card (duck: one diff, one line of why) in the chat for that file's path.
3. Blind ducks (syntax helper, data structure, docs, …) are triggered with a direct instruction — never the
   code, never the chat — and answer exactly one message.
4. Duck-owned tabs (canvas, files, explain, page) consolidate what the room learned into versioned outputs.
5. Everything the user writes (messages, replies in Slack-style threads, canvas/page notes, reactions)
   is a first-class durable message or meta annotation.

## 2. Context

`/Users/yuri/Workdir/Yuri/rubber-duck` holds the plan bundle, the reference mock and the four POCs. Target:
one Bun-compiled binary `duck` that opens a pi-based TUI; talks to deepseek-v4.1 through the `aihub`
gateway (`AIHUB_API_KEY`); survives kills without losing a turn; and maintains a versioned library of
generated HTML "pages" in `.rubber-duck`, one per provenance (watched file, skill, URL), browsable from
the React home page served by the same process and embedded in the binary.

Verified facts this plan rests on (checked on this machine, pi 1.8.0 packages, 2026-12-05):

- `@earendil-works/pi-durable@1.8.0` is published; `Harness.open(storage, options, context)`,
  `harness.root(ctx, {agent:{model,cwd}})`, `harness.signal`, `harness.inspect`, `harness.scanDocuments`,
  `harness.submissionByRequest`, `root.submit({type:"input",content,requestId},ctx)`, `root.watch(ctx)`,
  `defineExtension`, `section`, `defineTool`, `defineDocFamily`, `defineTask`, `createRegistry`,
  `createModels`, `CodingTools` (`@earendil-works/pi-durable/tools`) all exist as exported types.
- `@earendil-works/pi-tui@1.8.0`: `TuiMainScreen(new ProcessTerminal())`, `ui.start()`, `ui.addChild`,
  `ui.setFocus`, `ui.showOverlay(component, opts)`, `Editor`, `Markdown`, `SelectList`, `VStack`, `Text`.
- `@earendil-works/pi-ai@1.8.0`: `createModels()`, `createProvider()`, `envApiKeyAuth()` in
  `auth/helpers`, `providers/faux` for tests.
- aihub: base URL `https://aihub-gateway.fbrai.dev/v1`, OpenAI-compatible, `Authorization: Bearer
  $AIHUB_API_KEY`; model id `aihub/deepseek-v4.1-flash-1017` (verified: 200 + assistant content "OK";
  echoes `reasoning_content`/`thinking_blocks`, handled by pi's openai-completions API).
- `chord` SQLite storage uses `node:sqlite`; Bun 1.4.4 installs it, so `openNodeSqliteStorage(path)` is
  the storage backend. `pi-durable`'s root entry does not import native/wasm modules; `pi-tui` is pure JS
  (no native imports in `dist`), so `bun build --compile` is viable — retired in Phase 0.
- Reference implementations to copy shapes from (fetch into `docs/refs/`, do not depend on them at
  runtime): pi-durable `test/examples/25-coding-agent.ts` (models, registry, settings, env, root),
  `24`/`13` (watch, submit), `26-plan-mode.ts` (doc + task + section), `13-chat.ts` (faux provider).

## 3. Architecture

- **Runtime**: Bun 1.4, TypeScript, `@earendil-works/pi-durable@1.8.0` (durable harness),
  `@earendil-works/pi-tui@1.8.0` (TUI), `@earendil-works/pi-ai` (providers), React + Vite for the web home.
- **Durable storage**: `.rubber-duck/duck.db` (SQLite via `node:sqlite`), `Harness.open(storage, options, ctx)`.
  Every UI surface renders from committed state; `watch()` streams structural values.
- **Conversations**: one durable conversation per chat (keyed by the watched path). Messages are entries;
  pages are documents; notes/reactions are documents; tab outputs are documents with history.
- **Model**: deepseek-v4.1 through the aihub gateway (`AIHUB_API_KEY`, OpenAI-completions at
  `https://aihub-gateway.fbrai.dev/v1`, model `aihub/deepseek-v4.1-flash-1017`), configured as a pi provider.
- **Binary**: `bun build --compile` produces `dist/duck`; the Vite build is inlined into one HTML asset
  served by the embedded server (no sibling runtime files).
- **Surfaces**: TUI (pi-tui) and web app (Bun.serve + React) share the same durable store; the web app is
  the inbox; the TUI is the same inbox in the terminal with the palette as the first TUI-only feature.

Decisions, and the reason each one is not the obvious alternative:

1. **Durability lives in pi-durable, not in a hand-rolled journal.** `.rubber-duck/duck.db` (SQLite) is
   the source of truth; every model turn, tool call, and page version is a committed entry/doc before
   it is rendered. Startup reopens the same conversation; a SIGKILL mid-turn loses nothing.
2. **Model calls happen through conversation submissions, not ad-hoc HTTP.** Page work is a chain of
   durable submissions per turn (distill → blind render → review → optional revision) with
   `requestId = <pageKey>:<sourceHash>:<phase>`; `harness.submissionByRequest` makes re-runs after a
   crash return the existing receipt instead of a duplicate turn. Confirmed APIs only.
3. **Pages are a session-scoped document family** `duck.page` keyed by provenance key, with
   `history: "rewindable"`; HTML bodies live in the doc (capped history of 50) and are mirrored to
   `.rubber-duck/pages/<omp-style slug>/` so the web server is a filesystem reader and rebuilds are
   trivial. Doc commit first, mirror write second, reconcile from DB at boot.
4. **Heartbeat is host-side and policy-driven:** recursive `fs.watch` + debounce for `file` provenances,
   a 30-min sweep, URL re-checks with ETag/Last-Modified. It compares a sha256 of the source and only
   submits work when it differs from what was last published.
5. **TUI re-renders committed state on watch notifications** (bounded re-read of the newest entries)
   rather than replaying Chord ops; `watch` is used as the change signal. No token-level streaming
   (pi-durable emits none).
6. **Web app is boring:** Vite + React + TS, no router library (hash route), no UI kit, system fonts,
   poll `/api/pages` every 2s. Build output is inlined into one HTML string by a small script and
   imported as a TS constant — no asset loader assumptions inside `bun build --compile`.
7. **Generated pages are untrusted HTML:** served only from `/p/<slug>/<n>` with a restrictive CSP and
   rendered in the app inside `<iframe sandbox>` (no `allow-same-origin`, no scripts). Markdown/Meta
   strings from the model are escaped in React, never `dangerouslySetInnerHTML`.
8. **The page never names its source.** Generation is two-stage: a *distiller* reads the provenance and
   writes a concept brief — what to teach, which syntax to annotate, which questions to ask, in the
   abstract; a *blind renderer* receives only that brief and writes the HTML, never the path, symbols or
   surrounding code. The page reads like a field note about ideas the code needs ("I think this'll be
   useful — here's `for … range`, explained"), not a report about the code. The interaction budget is one
   CSS-only hidden layer (`<details>`) for the "this might be useful too — what is a hash map?" deep dive.
   A lint rejects output containing the source path/basename, identifiers declared in the source, test
   cases, or the phrase "the file".
9. **Chats are keyed by watched path, not by display name.** Chat names are human (`one-pass`,
   `the-shelf`, `messages-catalog`); storage keys mirror the path so the chat survives a display rename
   and `.rubber-duck` mirrors the watched tree like omp session dirs.
10. **Ducks are blind and tab-scoped.** A duck never receives the file or the chat: duck sends one direct
    instruction, the duck answers exactly one message, and may publish only the tabs it owns. This is the
    product's privacy model, not a limitation — the blind chip states it on every duck message.

## 4. Storage layout (`.rubber-duck`)

```
.rubber-duck/
  duck.db                       durable conversations, tasks, documents
  pages/<slug>/versions/N.html  mirrored page HTML (source of truth = db doc)
  pages/<slug>/meta.json        title, duck, path key, current version
  <mirror-of-watched-path>/…    one directory per watched file path (like omp session dirs)
```

- Keys mirror the watched file's path (`src/main.go` → directory mirroring its location), never the chat's
  display name.
- Every tab output (canvas/files/explain/page) is a versioned document: version N is committed before it is
  rendered; old versions stay readable; the tab always points at the newest.
- Pages are untrusted HTML: served with a restrictive CSP, rendered in `<iframe sandbox>` (no
  `allow-same-origin`, no scripts) in the app and stood behind the page tab's frame.
- Provenance: a page is a concept page. The prompt never includes the source path, basename, declared
  identifiers, or test cases; a lint rejects output that leaks them or says "the file".
- `.rubber-duck/.gitignore` contains `*`; state is local by default.

## 5. Ducks

### 5.1 System ducks (always bundled)

| duck | title | owns | caps |
|---|---|---|---|
| duck | pair programmer | writes edit cards, forwards briefs | — (owner) |
| Syntax Helper Duck | syntax helper | explains one grammar move per message | — |
| Data Structure Duck | data structures | one data-structure idea per message | — |
| Canvas Duck | canvas keeper | `canvas` tab | canvas |
| File Watcher Duck | watcher | `files` tab | files |
| Explainer Duck | markdown explainer | `explain` tab | markdown |
| HTML Duck | html page | `page` tab | html |
| Docs Duck | documentation | quotes configured doc URLs inline | docs |

### 5.2 Installed ducks (marketplace examples, shown installed)

Tracer, Edge, Archivist, Typesetter, Critic, Narrator — each `origin: installed`, installable/removable,
each with a skill or two, visible in library and marketplace with SYS/INST origin tags.

### 5.3 Duck contract

- A duck is a name, a title, a description, one direct instruction, a reply style, memories, skills, and
  the tabs it may publish (capabilities).
- Ducks are **blind**: they never receive the file or the chat. duck (the host) sends one instruction; the
  duck answers exactly one message. The blind chip (ⓘ) on every duck message states this in its tooltip.
- The agent sheet (`duck settings`) edits name/title/description, color, instruction, reply style, memories,
  knows row (instructions · memories · skills by name · words), capabilities (canvas, files, markdown, docs,
  html page), docs sources, and the in-sheet marketplace. Adding a ready-made duck uses the same contract,
  pre-filled.

## 6. Chats and messages

### 6.1 Chats

- Sidebar lists **chats** (rail icon = chats), each with `#name`, a one-line preview of the last
  message, message count and an unread dot. Chat names are never file names.
- Header: `chat · <tagline>` crumbs + `#name`.
- Switching a chat resets tab state, hidden expansion, comment mode and refs.

### 6.2 Message vocabulary (catalog — one chat, `messages-catalog`)

| block | shape |
|---|---|
| summary | three bullets inside a card |
| video | player still, duration chip, caption |
| deck | progress question card ("1 of 4 questions") |
| image | inline SVG "still" |
| table | mini table with header row |
| state | key/value list |
| diagram | rendered inline SVG |
| mermaid | rendered inline SVG flowchart |
| grid | card grid |
| four-up | four compact cells |
| slides | slide strip with one active |
| code | numbered code block |
| diff | tool-diff rows (`hunk/ctx/del/add`) |
| source | doc URL as source line + quoted passage |
| hidden | folded message with an attached-note body |

Excluded on purpose: the Prometheus chart (it is not a message block).

Distribution rule (as shipped): blocks **stand alone** — 6 bare one-block messages, 1 bare two-block
message (grid + four-up), 3 text+one messages (image, mermaid, slides), 1 text+two message (code + warning).
Plus: one diff message, one user message without refs, one user message with `@file` and a duck mention, two
hidden messages, one docs source card. Every catalog message carries an `i` pin showing its Vercel UI-message
JSON part (`{role:"assistant"|"user", parts:[…]}`, `data-*` parts); blocks carry their own pins.

### 6.3 Message anatomy

`avatar · name · role · ⓘ blind · [edit tag · FILE path · stat] · time · JSON pin (catalog only)`
then the content card, then `reply in thread` / `N replies`. Edit cards show the file name in the line
(never print code in the message; the diff is click-to-open). Rich inline elements allowed in any message:
figure+figcap, syntax card, command pill, variants, blocks, footnote, brief.

### 6.4 Hidden messages

The whole message keeps the normal message design (avatar, name, role, blind tag, time, pin). The content is
folded behind a strip inside the card: `HIDDEN · <title> · <duck> · <promise> · OPEN +`. Opening shows the
dashed attached-note card: figure with caption, code with kicker, quote, and `HIDE −`. "don't hide when I
leave" pins it. Canvas hidden components show the sending duck (`<avatar> <name> sent this`). Sender
attribution appears in the strip, the opened card and the canvas component.

### 6.5 Message threads (Slack-style)

Every message offers `reply in thread` (or `N replies`). The side panel shows `THREAD — on #chat · Duck,
role`, the parent message card, the replies, and a composer. Replies are durable messages; counts update on
the chat message. Opening the thread panel closes the duck sheet and vice versa.

## 7. Duck-owned tabs

Tabs: `chat <count>` · `canvas v3` · `files 2` · `explain v2` · `page v2`. There is no green underline on
the active tab; a green dot marks a tab with new (unseen) duck output and clears when opened. Duck-managed
tabs carry the duck's **bubble** (avatar pin) with a tooltip — the bubble replaces the generic `i`.

### 7.1 Meta bar (frontmatter) — first, collapsible, generated

Each duck-owned page begins with a dashed blueprint bar, before any title:

`[duck bubble] <Duck name> · <tab> · blind · META · FOLD −`
then the dynamic key/value grid (type, elements, watching, versions, …), then the generated line:
`GENERATED — everything below this line is written by <Duck> on every pass — hand edits are overwritten`.

Canvas/files/explain/page do not require a title; the meta bar is the first thing. Folding hides the grid
only (`META +`), and the preference persists while switching tabs.

### 7.2 Canvas

The canvas is a consolidated, custom page — an integrated dashboard the Canvas Duck refactors on every
pass, never a summary and never a linear aggregator. No `01/02/03` numbering on components: kickers are
concept labels (`the idea`, `the shape`, `in go`, `hidden`). Composition: principle band, figure and code
side by side, hidden component, comment layer. Canvas notes: select a component, write a note, post → a
message in the chat says `on canvas · <component> · vN` with a button back; the component shows a count
badge. Reactions live beside notes.

### 7.3 Files

The File Watcher Duck's tab: hero "What this room is allowed to read.", rows of watched files with state
and timestamps, prose explaining what the duck reads, version strip. `/files` in the composer edits the list
inline; the tab republishes.

### 7.4 Explain

The Explainer Duck's tab: one plain-markdown page per chat — title, lede, headings, lists, inline code,
asides. No diagrams, no code blocks. Versioned like every duck output.

### 7.5 Page (HTML)

The HTML Duck's tab renders one self-contained HTML page. The page sits inside an **iframe-like frame**
(chrome bar: dots, `html duck · sandboxed frame`, version), with an annotation layer above and around it:

- Above the frame: annotation bar — `META` chip, `✎ comment` (+ count), `open notes | tooltips` toggle,
  reactions `👍 ❤️ 👀`, hint copy, note count.
- Inside the frame: the generated HTML (hero, parameters table, response, rate note, svg meter), each
  element `data-comp`/`data-title`.
- Annotations: dashed blueprint identity — corner traces around annotated elements, a rotated counter-
  rotated pin with the note tooltip, count badge, reaction chips, and an anchored comment box floating over
  the frame (never page chrome, never a bottom button).
- Open notes rail below the frame: `META · ANNOTATIONS · N OPEN NOTE — NOT PART OF THE PAGE` with note cards
  (`<element> · vN · time`, text, `locate`, reactions). In `tooltips` mode the rail hides and notes appear
  on hover/focus only.

## 8. Meta annotations (the user's layer)

Notes and reactions are **for the user**, meta to the product: they do not belong to the file, they are not
part of the duck's page. They must be visually unmistakable: blueprint blue (`--meta #3f5d75`), dashed
borders, mono uppercase labels, corner traces, and placement outside/over the generated frame. Two forms:
open notes (rail/cards) and tooltips (hover/focus). Both exist at once through the mode toggle. Reactions
are additive and stored per chat:component; a later note shows them in its card.

## 9. Composer

- `@` mentions ducks: menu "mention a duck", rows avatar/name/role/owner-or-blind, filter by fragment,
  insert `@Name `; sent messages render duck mentions as pills.
- `/files` opens the watch list inline, attached to the composer (never a popup).
- `/files <fragment>` autocompletes files (watching or not); picking one attaches it (adds to watch if
  needed) as a chip `FILE <path> ×`. `/files` + ⏎ opens the list; `/files name.md` + ⏎ attaches directly.
- Hint: `@ mention a duck · /files pick a file · ⏎ send`. Placeholder: `message #chat — @ to mention a duck,
  /files to pick a file`.

## 10. Library and marketplace

- Rail: duck logo, chats, library, marketplace; footer live dot `local · .rubber-duck`.
- Library (sidebar view 2): system ducks and installed ducks rows — avatar, name, `title · N sk`, origin chip
  `SYS`/`INST`, hover edit/remove/plus. Footer: everything lands in `.rubber-duck`.
- Marketplace (rail view 3): sub-nav `ducks | skills`, hero "Ducks, ready to join." / "Skills teach one
  thing.", search, filters All/Verified/Public, featured cards, grouped rows with counts, add buttons
  (`+ add` / `in room`), skills rows with owners (`on <duck> ×`) and availability, create duck / create skill.
- Duck sheet (right, 432px): fields as §5.3, docs sources editor, skills attach/detach, marketplace inside.

## 11. Web home + server

- Starting `duck` serves the web app; home lists every page in `.rubber-duck` (chat, tabs, versions).
- Vite + React build inlined into the binary; routes `/` (home) and `/p/<slug>/<n>` (page, CSP + sandbox).
- `/api/...` for pages, versions, notes/reactions, answers to parked questions.
- Pages render in sandboxed iframes; the shell never trusts page markup.
- `Bun.serve({ hostname: "127.0.0.1", port })`; routes: `/` (embedded HTML), `/api/pages`,
  `/api/pages/:slug` (meta + version list), `/api/pages/:slug/:n` (meta+html), `/p/:slug/:n` (raw HTML,
  `text/html; charset=utf-8`), `POST /api/pages/:slug/answers` (validate `content-type: application/json` +
  `x-duck: 1` header, body `{answers:[{questionId,text}]}`, then
  `harness.signal(taskId, PageAnswerKey, "answers", value, ctx)`; 409 when no live task).
- Headers on every response: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`; pages
  additionally `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:
  blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Reject requests whose `Host` is not
  `127.0.0.1[:port]`/`localhost[:port]` (DNS-rebind guard). In dev, `bun run dev:web` runs Vite with a
  proxy to the API port.
- Print the URL at boot in the TUI status line; `duck web` runs the server + heartbeat headless and keeps
  running until SIGINT.

## 12. Tooltip inventory (verbatim, must exist in the product)

Tab bubble pins (avatar pins):
- `The canvas tab is owned by the Canvas Duck — a system duck, like every duck here: duck sends it one instruction, it answers one message. It consolidates diagrams, code and hidden deep-dives into versions, never a summary.`
- `The files tab is owned by the File Watcher Duck — same contract as every duck here: one direct instruction in, one message out. It publishes the list duck is reading; /files in the composer edits it.`
- `The explain tab is owned by the Explainer Duck — a system duck. It renders one markdown page per channel: prose and lists only, no diagrams. Rebuilt as versions like every duck output.`
- `The page tab is owned by the HTML Duck — a system duck. It renders one self-contained HTML page: arbitrary markup, inline SVG, its own CSS. Every element on it can be commented on; the note lands in the chat, pointing back at that element.`
- Composer pin: `@ mentions a duck. /files opens the watch list; /files name.md picks a file and attaches it to the message. ⏎ sends, ⇧⏎ starts a new line.`
- Blind chip: `<duck> never reads the code or the thread. duck forwards one direct instruction; it answers one message.`
- JSON pin (catalog, on messages and blocks): the message's Vercel UI-message JSON, pretty-printed 1-space.
- Hidden component pin: `Hidden components close when you leave the room or switch tabs. Pin one open and it stays.`
- Meta annotations: the note text itself in the element pin tooltip (`meta · <element> · <note>`), plus the
  `open notes | tooltips` toggle governs whether notes are always visible or hover-only.
- Duck bubble tooltips on page heads repeat the owning-duck contract (same text as the tab pins).
- `title=` attributes: `diagram — one read per item`, `hero — GET /walk`, `parameters table`,
  `rate-limit note`, `response shape`, `remove from <duck>`, `stop watching <file>`, `local · .rubber-duck`.

Copy (sheet/market, normative in mock.html): `duck settings`, `one instruction · blind to the code · owns its
tabs`, capability descriptions `a versioned page consolidated from the room`, `publishes the list of watched
files`, `a plain explainer tab rendered from markdown`, `reads documentation URLs and quotes them inline`,
`renders a self-contained html page`. Marketplace: `System ducks ship with duck — always bundled, never
installed.` / `Ducks, ready to join.` / `Skills teach one thing.`

## 13. File layout

```
package.json  tsconfig.json  .gitignore  README.md
scripts/build-web.ts        # vite build -> inline into src/generated/web-assets.ts
scripts/build-binary.ts     # bun build --compile
src/main.ts                 # boot: config -> storage -> harness -> heartbeat -> web -> tui|headless
src/cli.ts                  # util.parseArgs: default tui, `web`, `doctor`, `pages`; --cwd --port --no-web
src/config.ts               # paths, MODEL_ID, BASE_URL, port, page policy; env resolution
src/model.ts                # aihub provider + model catalog + faux switch for tests
src/durable/storage.ts      # openNodeSqliteStorage, .rubber-duck init, self-ignoring .gitignore
src/durable/harness.ts      # Harness.open, settings, env (NodeExecutionEnv), recovery, shutdown
src/durable/registry.ts     # createRegistry + install Duck extension + CodingTools
src/durable/extension.ts    # defineExtension Duck: prompt sections, tools, entries, tasks
src/durable/skills.ts       # SKILL.md discovery, skills index section, read_skill tool
src/pages/provenance.ts     # Provenance union, pageKey(), mirrorSlug(), hashSource()
src/pages/docs.ts           # PageDoc family + PageVersion/Question/Answer types
src/pages/mirror.ts         # atomic mirror writes, meta.json, reconcile(), readIndex()
src/pages/heartbeat.ts      # watcher, debounce, sweep, dedupe, task creation, edit cards
src/pages/turn.ts           # PageTurnTask definition (phases over submissions)
src/pages/tools.ts          # propose_page, review_page, publish_page, ask_contributor
src/pages/server.ts         # Bun.serve routes, CSP, Host check, answers POST
src/tui/app.ts              # TuiMainScreen wiring, focus, quit/suspend, resize
src/tui/transcript.ts       # committed entries -> components; tool call/output rendering
src/tui/prompt.ts           # Editor + submit/steer/abort keybindings
src/tui/palette.ts          # Ctrl+P overlay (SelectList) + command dispatch
src/tui/commands.ts         # /model /skills /pages /watch /new /resume /abort /rewind /web /expand
src/tui/status.ts           # model, cwd, usage, pending tasks, web URL
src/generated/web-assets.ts # generated: one inlined index.html string
src/web/                    # index.html, main.tsx, App.tsx, PageView.tsx, api.ts, styles.css
test/unit/*.test.ts
test/e2e/*.test.ts
docs/refs/                  # pinned copies of the pi-durable examples read during Phase 0
```

## 14. Implementation phases

Each phase ends with its gate; a phase is done only when the gate passes.

### Phase 0 — Risk retirement spike (no product code)

1. `bun init -y`; pin deps: `@earendil-works/pi-durable@1.8.0`, `pi-ai@1.8.0`, `pi-tui@1.8.0`,
   `pi-schema@1.8.0`, `@earendil-works/chord@1.8.0`; dev: `typescript`, `@types/bun`, `vite`,
   `@vitejs/plugin-react`, `react`, `react-dom`. `tsconfig` with `module: "preserve"`,
   `moduleResolution: "bundler"`, `strict`, `target: "es2023"`, `types: ["bun-types"]`.
2. Fetch the four reference examples listed in §2 into `docs/refs/`.
3. Spike `spike.ts`: build the aihub provider, `createModels()`, open `MemoryStorage` + `Harness` with
   `CodingTools`, submit one input, print the answer; separately `new TuiMainScreen(new
   ProcessTerminal())` with a `Text` child to prove pi-tui boots.
4. `bun build spike.ts --compile --outfile /tmp/duck-spike` and run it: proves bundling of
   durable + pi-tui + `node:sqlite` (open a real `SqliteStorage` in the spike too).
5. Verify `CreateProviderOptions`/`Model` field names against `pi-ai/dist/providers/deepseek.js` and
   `pi-ai/dist/models.d.ts:222-263`; copy that provider's literal shape rather than guessing.
6. Record findings in `docs/refs/NOTES.md` (exact option names, sqlite path handling, any missing
   exports) — the implementation phases read this first.

**Gate:** `/tmp/duck-spike` prints a real deepseek answer through the harness and an empty TUI screen
mounts; `node:sqlite` file created; single-file binary produced.

### Phase 1 — Skeleton, config, doctor

1. `src/config.ts`: resolve `projectRoot` (cwd or `--cwd`), `stateDir = <root>/.rubber-duck`,
   `dbPath = stateDir/duck.db`, `pagesDir = stateDir/pages`, port (`DUCK_PORT` or ephemeral),
   model id (`DUCK_MODEL`, default `aihub/deepseek-v4.1-flash-1017`), api key chain
   `DUCK_API_KEY ?? AIHUB_API_KEY` (fail fast with the exact missing var name), page policy
   (`DUCK_PAGES=auto|daily|off`, default auto).
2. `src/model.ts`: `createProvider({...})` with base URL `https://aihub-gateway.fbrai.dev/v1`,
   `api: "openai-completions"`, `auth: { apiKey: envApiKeyAuth("aihub", ["AIHUB_API_KEY", "DUCK_API_KEY"]) }`,
   one model entry with `reasoning: true`, `limit: { context: 200000, output: 32000 }`,
   `input: ["text", "image"]`. `createModels()` + `setProvider`. `DUCK_FAUX=1` swaps in
   `registerFauxProvider()` for tests.
3. `src/durable/storage.ts`: `openNodeSqliteStorage(dbPath)`; create `.rubber-duck/` and
   `.rubber-duck/.gitignore` containing `*` on first run.
4. `src/durable/harness.ts`: `Harness.open(storage, options, BACKGROUND_CONTEXT)` with `models`,
   `registry` (Phase 1: empty + `CodingTools`), `settings`, `env` built like
   `examples/25-coding-agent.ts` (cwd-following `NodeExecutionEnv`), `onReport` → in-memory log;
   `harness.resume()`; `harness.root(ctx, { agent: { model: {provider:"aihub", modelId}, cwd },
   init: { } })`; expose `shutdown()` that aborts in-flight work and closes storage cleanly.
5. `src/cli.ts` + `src/main.ts`: `duck` (tui), `duck web`, `duck doctor`, `duck pages`. `doctor`
   checks: state dir writable, sqlite opens, model resolved, `AIHUB_API_KEY` present, gateway answers a
   1-token completion within 10s, pi-tui terminal detected; prints a table of resolved config.
6. `README.md`: install, env vars, quickstart, `.rubber-duck` layout.

**Gate:** `bun run doctor` → all green with a real gateway call; `duck --cwd /tmp/x doctor` creates
`.rubber-duck/duck.db` there; `bunx tsc --noEmit` clean.

### Phase 2 — Durable chat TUI + core chat model

1. `src/durable/extension.ts`: `defineExtension({ name: "duck", sections: [section("preamble", ...),
   section("environment", cwd/os/date), section("skills", ...), section("pages", ...)], tools: [] })`.
   Preamble = pair-programming buddy: inspect before answering, small steps, explain tradeoffs, ask when
   the request is ambiguous, never paste whole files, cite paths.
2. `src/tui/app.ts`: `TuiMainScreen`, root `VStack` = transcript `ScrollView` + status `Text` + prompt
   `Editor`; `ui.start()`; SIGINT twice to quit; on quit print "run in flight — safe to quit; `duck`
   resumes" when `harness.inspect` shows live work; `SIGTERM` clean shutdown.
3. `src/tui/transcript.ts`: on `root.watch(ctx)` value events, re-read the newest 200 entries
   (`root.entries({}, 200, undefined, ctx)`) and map: user → `Text`; assistant → `Markdown`; tool call →
   one line `name(arg-summary)`; tool result → 2 lines truncated with `/expand` toggle; custom entries →
   styled notice. `PageUp` loads 200 older via cursor, prepended.
4. `src/tui/prompt.ts`: `Editor` with Enter submit, Shift+Enter newline, Esc abort
   (`root.abort`), busy policy `whenBusy: "follow-up"` (typing while busy queues). On submit:
   `root.submit({ type: "input", content, requestId: crypto.randomUUID() }, ctx)` — requestId survives
   accidental double-submit.
5. Chats: one durable conversation per watched path; append-only messages; chat rows carry `#name`,
   preview, count and unread. Switching a chat resets tab state, hidden expansion, comment mode and refs.
6. `src/tui/status.ts`: model id, cwd, `harness.usage(ctx)` tokens/cost, live tasks via
   `harness.watchTaskGraph(ctx)`, web URL. Refresh on commit + a 750ms `inspect` poll only while busy.
7. `src/tui/palette.ts` + `src/tui/commands.ts`: Ctrl+P overlay `SelectList`; commands `/model`
   (SelectList of catalog models → `root.configure({ agent: { model } }, ctx)`), `/skills`, `/pages`,
   `/watch <path>`, `/new`, `/resume`, `/abort`, `/rewind <n>`, `/expand`, `/web`, `/doctor`, `/quit`.
   `/` in the editor opens the same palette filtered.

**Gate:** `duck` in a real project: ask a question that forces a `read` tool call, get an answer, then
`kill -9` the process mid-answer, restart: the aborted turn resumes from committed state, transcript
intact, no duplicated user message; two sessions resume the same chat after kill. `/model` switching
changes the model in the next turn's transcript.

### Phase 3 — Ducks, edit cards, message vocabulary

1. `src/durable/registry.ts`: system + installed duck registry (contract §5.3); blind brief dispatch —
   duck sends one instruction per message, the duck answers one message; the model never sees the file or
   the chat unless the instruction says so.
2. `src/pages/heartbeat.ts` (watcher core): recursive `fs.watch(root, {recursive:true})` with 750ms
   per-path debounce, ignore `.git`, `node_modules`, `.rubber-duck`, `dist`, `build`, `.worktrees`, plus
   `.duckignore` globs; sha256 of source ≤128KB; a changed watched file commits an **edit card** message
   (file name, stat, one line of why, click-to-open diff) and marks the chat unread. Page tasks are wired
   in Phase 7 through the same hash gate.
3. Message rendering: every block in §6.2 (summary, video, deck, image, table, state, diagram, mermaid,
   grid, four-up, slides, code, diff, source, hidden), message anatomy §6.3, hidden messages §6.4,
   catalog JSON pins, duck mention pills and file chips.
4. `/files` watch list as a composer-attached inline editor (never a popup); adding/removing a file
   updates the chat's watched paths and (Phase 5) the files tab.

**Gate:** catalog chat renders all blocks; every catalog message has a JSON pin; a hidden message keeps
the normal head; editing a watched file produces exactly one edit card, and an unchanged write produces
none.

### Phase 4 — Composer, threads, duck sheet, library, marketplace

1. Composer per §9: `@` duck menu, `/files` inline list + fragment autocomplete + chips, hint and
   placeholder copy, send/⇧⏎/Esc.
2. Slack-style message threads per §6.5; opening a thread closes the duck sheet and vice versa; reply
   counts update on the parent.
3. Duck sheet (§5.3, 432px): fields, capabilities, docs sources, skills attach/detach, in-sheet
   marketplace.
4. Library and marketplace views per §10: system/installed rows with SYS/INST chips, sub-nav, search,
   filters, featured cards, grouped rows, add/in-room states, create duck/create skill.

**Gate:** mention inserts a pill; `/files catalog` attaches a file chip and starts watching it; thread
replies persist and update the count; installing an installed-duck example shows it in both library and
marketplace.

### Phase 5 — Duck-owned tabs

1. `canvas`/`files`/`explain`/`page` as versioned documents (§4): version N committed before render, old
   versions readable, tab points at newest; tab counts/versions shown in the tab strip.
2. Meta bar per §7.1: first child, fold hides the grid only, `META`/`FOLD` copy, preference persists
   across tab switches; generated line as specified.
3. Duck bubbles + new-output dots on tabs (§7, §12 tooltip text verbatim).
4. Canvas (§7.2) with component comment badges; files (§7.3) with rows and version strip; explain
   (§7.4) plain markdown.
5. Page tab (§7.5): iframe-like frame with chrome bar, annotation bar, `data-comp`/`data-title` elements,
   dashed corner traces, rotated counter-rotated pins, anchored comment box, open-notes rail and
   `open notes | tooltips` mode toggle.
6. CSP + sandbox plumbing shared with §11: the app never trusts page markup; notes are stored in the DB
   and address elements by `data-comp`.

**Gate:** edit → new version; notes reopen anchored to their element; tooltips/open-notes modes both work;
folding the meta bar hides only the grid; the page frame refuses scripts.

### Phase 6 — Meta layer

1. Notes and reactions per §8: blueprint blue, dashed borders, mono uppercase labels, corner traces,
   placed outside/over the frame; two coexisting forms (rail cards, hover/focus tooltips).
2. Note → chat card (`on <tab> · <component> · vN`) with a button back; the component shows a count
   badge; `locate` scrolls and flashes the element.
3. Reaction chips beside notes; stored per chat:component; a later note shows existing reactions.

**Gate:** note from page → chat card → back to page with highlight; reaction chip persists across
reload; tooltip mode hides the rail but not the note pins.

### Phase 7 — Pages pipeline: doc family, mirror, heartbeat, turn

1. `src/pages/provenance.ts`: `Provenance = {kind:"file",path} | {kind:"skill",name,path} |
   {kind:"url",url}`; `pageKey()` (`file:<rel>`, `skill:<name>`, `url:<url>`); `mirrorSlug()` — files use
   the omp path mirror (`--Users-yuri-x-src-a.ts--`), skills `skill--<name>--`, urls
   `url--<host>-<sha8>--`; `hashSource(bytes)` = sha256 hex.
2. `src/pages/docs.ts`: `defineDocFamily<PageState, string>({ kind: "duck.page", version: 1,
   scope: "session", history: "rewindable", fork: "asOf", initial })` with
   `PageState = { provenance, slug, sourceHash, current, versions: PageVersion[] (cap 50), status:
   "idle"|"generating"|"awaiting_contributor"|"failed", questions, answers, conversationId?,
   lastTaskId?, lastError?, updatedAt }`, `PageVersion = { n, createdAt, sourceHash, title, summary,
   html, review: { verdict, notes, rounds }, entryId }`. Unknown `provenance.kind` is rejected by a
   throwing validator so old state never half-loads.
3. `src/pages/mirror.ts`: atomic writes (`tmp` + rename) of `pages/<slug>/versions/<n>.html`,
   `index.html` (copy of current), `meta.json` (everything except `html`); `readIndex()` for the server;
   `reconcile(harness)` at boot scans `duck.page` docs (`scanDocuments({ scope: "session", at: <latest>,
   kind: "duck.page" }, ...)`) and rewrites any missing/stale mirror file.
4. `src/pages/heartbeat.ts` (page half): track = existing pages ∪ `duck.watchlist` session doc; the Phase 3
   watcher, 30-min sweep for URL/skill pages and missed events; each candidate: hash source (file text
   ≤128KB, skill `SKILL.md` ≤64KB, URL fetch ≤512KB + ETag) → if equal to `PageState.sourceHash`, skip →
   else create a `PageTurnTask` **if none live**: one `root.commit` sets `status:"generating"`,
   `pendingHash`, `lastTaskId` and creates the task (`tx.createTask`, ownership conversation = the page's
   dedicated conversation, created lazily via `harness.createConversation`). Superseded input aborts the
   old task via `harness.abortTask`.
5. `src/pages/turn.ts`: `defineTask` `name: "duck.page-turn"`, `version: 1`; phases:
   `collect` (read evidence, persist it trimmed in the checkpoint) → `distill` (a distiller conversation
   turns the evidence into a **concept brief**: 2–3 suggestions in teaching order, the syntax to
   annotate, variants, one hidden deep dive, open questions — no paths, no declared identifiers, no test
   cases) → `render` (the blind renderer conversation receives **only** the brief, the HTML contract and
   the voice rules; its registry has no `read`/`bash`/`grep`) → `review` (rubric: does it teach, is each
   syntax annotation correct, does it feel like a field note, leak lint clean) → `revise` (only when
   verdict `revise`, max 1 round) → `contributor_prompt` (commit `status:"awaiting_contributor"` +
   questions, then `runtime.commit` returning `{status:"sleeping", until: now+7d,
   checkpoint:{phase:"publish"}, signals:[PageAnswer]}`) → `publish` (commit doc version + `sourceHash`,
   then `mirror.write`) → terminal. Every phase enters with `submissionByRequest(conversationId, reqId)`
   so a rerun reuses the committed receipt and never duplicates a turn; `abort()` commits a terminal
   `failed` outcome and clears `status`.
6. `src/pages/tools.ts`: tools installed for the page conversations: `propose_page` (title/summary/html
   draft, committed as a doc draft so the reviewer reads it from state; renderer-only), `review_page`
   (verdict + notes), `ask_contributor` (question list → signal-backed park), `publish_page` (only
   callable in `publish` phase: rejects unless review verdict is `pass`). Tools validate HTML limits
   (≤512KB, no `<script>`, no external URLs) and run the leak lint (source path/basename, declared
   identifiers, "the file", test-case names) before committing.

**Gate:** `duck` + `/watch src/foo.ts` + edit the file: exactly one new version appears under
`.rubber-duck/pages/--…--/versions/1.html`, meta.json current=1, doc history shows 1 incarnation;
edit again with no semantic change → hash equal → no new version; `kill -9` during `render` then
restart → task resumes and publishes exactly one version; a review-rejected draft yields 2 versions and
the notes recorded; the published HTML contains no path, basename or declared identifier, names no test
cases, and reads as a concept page about syntax the code implies.

### Phase 8 — Web home + server

1. `src/web/`: `App.tsx` lists pages from `GET /api/pages` (title, provenance, current version,
   updatedAt, status, "awaiting you" badge), hash route `#/p/<slug>` shows versions and a sandboxed
   iframe to `/p/<slug>/<n>`, form for pending questions posting `POST /api/pages/<slug>/answers`.
   `styles.css` only: system font stack, `color-scheme: light dark`, one accent, no external assets.
2. `src/pages/server.ts`: routes, headers, CSP and Host guard exactly as §11.
3. Print the URL at boot in the TUI status line; `duck web` runs the server + heartbeat headless.

**Gate:** `duck web` in a repo with 2 pages: browser shows both, versions render inside the sandboxed
iframe, answering a parked question resumes the task and produces the next version within one poll;
`curl -H 'Host: evil.example' localhost:PORT/` → 403; `duck` (TUI) also serves the same page.

### Phase 9 — Binary, e2e, polish

1. `scripts/build-web.ts`: `vite build` → read `web/dist/index.html` + its CSS/JS → inline into one
   string → write `src/generated/web-assets.ts`. `scripts/build-binary.ts`:
   `bun build src/main.ts --compile --minify --target=bun --outfile=dist/duck`.
   `package.json`: `build`, `build:web`, `dev`, `test`, `test:e2e`, `typecheck`.
2. `test/unit`: provenance keys + mirror slugs, `hashSource`, HTML validation (script/src rejection),
   leak lint (path, basename, declared identifiers, "the file", test-case names), CSP header builder,
   meta.json shape, `.duckignore` matching, `readIndex` sorting, answer payload validation, JSON parts,
   note anchoring.
3. `test/e2e` (faux provider, tmp dirs, no network, no repo side effects): full run — tmp project file →
   heartbeat → task (distill, render, review revise, publish) → mirror + `/api/pages` shows version 2 →
   edit file → version 3; unchanged edit → still 3. Crash test: spawn the app as a child,
   `DUCK_TEST_CRASH_AT=render` triggers `process.kill(pid, "SIGKILL")`, reopen, assert resume and exactly
   one published version. Parked-answer test: POST answers → publish.
4. README: binary build, env vars, page policy, `.rubber-duck` layout, security note (page content is
   sent to the gateway; `.rubber-duck` is git-ignored by default).

**Gate:** in a clean tmp dir: `./dist/duck doctor` green, `./dist/duck web` serves the home page, one
real deepseek generation produces a page, `bun test` and `bun run typecheck` green, `ls -lh dist/duck`
shows a single file with no sibling runtime files.

## 15. Verification

Per-phase gates above are the checks. Final proof set, run once after the last edit:

- `bunx tsc --noEmit` — clean.
- `bun test` — unit + e2e green, including the SIGKILL resume test and the no-duplicate-version test.
- `bun run build && ./dist/duck doctor` in a fresh tmp project — green with a real gateway call.
- `./dist/duck web` + open `http://127.0.0.1:<port>/` — page list with ≥2 provenance kinds, sandboxed
  rendering, version switch, one answered question producing a new version.
- UI verification mirrors the mock session: drive the real surface (TUI in a PTY, web in a browser),
  assert DOM/terminal state and geometry (meta bar is first child, fold hides grid only, rail hidden in
  tooltip mode, pin tooltip text, tab dots), and screenshot. No success claims without the run.
- TUI evidence: drive `./dist/duck` in a PTY (`tui-testing` skill), capture frames for: normal answer,
  `/pages`, Ctrl+P palette, busy status, quit-with-live-run notice; then `kill -9` and resume.
- Crash recovery: `kill -9` during a duck pass, reopen, assert exactly one version published.
- `duck doctor` output pasted into the final report as the "single binary works standalone" evidence.

## 16. Parity checklist (mock → product)

| mock.html | product |
|---|---|
| `#panel-thread .msg` + `.tact` | message rows + reply-in-thread |
| `.hstrip` / `.hidden-card` | hidden message (folded/full) with sender |
| `.blk-*` + `.blk .pin` | block renderers + Vercel JSON pin |
| `#panel-canvas .comp` + `.ccount` | canvas components + comment badges |
| `#panel-files .wpage-row` | files tab rows |
| `#panel-explain .md` | explain page |
| `#panel-page .hp-frame`, `.annot-bar`, `.meta-notes`, `.apin` | page frame, meta bar, notes rail, traces |
| `.fm` + `.fm-gen` | meta bar (first, foldable, generated line) |
| `.pin.ava-pin` on tabs + `.tdot` | duck bubble tooltips + new-output dot |
| `#side-market`, `.mkt-card`, `.sk-row` | marketplace: ducks, skills, filters |
| `#asheet` | duck settings sheet |
| `#menu` (mention/commands) | composer autocomplete |
| `.ref`, `.mention` | file chips, duck mention pills |
| `#thread-panel` (`.tpanel`) | Slack-style message threads |
| `.src` card | docs duck source quote |
| `.preact`, reactions | reactions in page/canvas and note cards |

## 17. Risks & mitigations

- **`createProvider` / `Model` field drift** (1.8.0 experimental): Phase 0 copies the literal shape from
  a shipped provider and proves a real call before any product code.
- **`bun build --compile` + `node:sqlite`**: proven in Phase 0. Fallback: durable's
  `@earendil-works/pi-durable/storage/store` (blob store) or `jsonl` backend; storage is behind
  `src/durable/storage.ts`, one file to swap.
- **No token streaming in pi-durable**: accepted; UI shows a busy indicator and re-renders on commit.
  If needed later, `harness.inspect`/watch gives progress granularity, not deltas.
- **Cost/regeneration storm**: only tracked pages, hash-gated, debounced, `DUCK_PAGES=off|daily|auto`,
  sweep every 30 min, abort superseded tasks.
- **Generated page quality**: two-step draft→review with explicit rubric in the review prompt, max one
  revision; versions are cheap to inspect and the contributor can force a regeneration via `/watch`
  re-add or a later web "regenerate" endpoint.
- **`.rubber-duck` growth**: version cap 50 per page + SQLite vacuum on request; mirror prunes to the
  current 50.
- **Generated HTML as an attack surface**: CSP + `sandbox` iframe + no script tags allowed at write time
  + loopback-only bind + Host/header checks.
- **Mock-vs-terminal divergence**: `mock.html` wins behavior and content, never terminal layout. A web
  region that exists only because the mock is a browser (hover, pins, card shadows) has no requirement to
  exist in a terminal; the POCs record which decisions they discarded.

## 18. Out of scope (this plan)

Token-level streaming, multi-model routing UI, OAuth/login flows (single gateway key only). Human page
editing in the web UI (answers only), diff view, SSE, semantic search over pages. Multi-user sync, Windows
packaging, notarization beyond the local `bun build --compile` artifact. MCP, sub-agents, LSP tooling,
additional TUI features beyond the listed palette/commands, a TUI palette beyond the first feature.
Auto-watching every file in a repo; watching is opt-in per page and persisted.

## 19. References

Normative, in order of authority:

| Source | Role |
|---|---|
| `mock.html` | pixel/behavior reference; wins every disagreement (see §0) |
| `poc/ink` | first terminal translation (Ink 6 + React 19) — reads as a boxed copy of a browser layout; kept as the negative baseline |
| `poc/open-tui` | reworked OpenTUI translation: tree rail / conversation / context at 25·65·28 columns, single-glyph separators, overlays, footer affordances, glyphs that exist in a stock terminal font; its README lists the 14 terminal-common elements and the mock decisions it discarded |
| `poc/ratatui` | ratatui 0.29 + crossterm on stable Rust: dark ink rail, one heavy rule, one reading column, footers as key hints |
| `poc/gpui-kit` | native GPUI window (gpui-kit 0.12): the same three panes as fixed splits, type from real font shaping; the only surface that can use hover and images literally |
| `poc/compare.html` | the five cases — thread top, thread bottom, canvas, catalog, page — each with a terminal print picker (Ink / OpenTUI / Ratatui) over a GPUI ↔ mock wipe |

`mock.html` is authoritative for behavior and content, not for terminal layout: the POCs reimagine
that content in terminal terms, and a mock region that exists only because the mock is a web page is
not a requirement. The open-tui rework records, in its README, which mock decisions it discarded.

External — shipped terminal chat/notes clients, each read for one thing:

| Project | Stack / stars | What to take |
|---|---|---|
| https://github.com/chojs23/concord | Rust · ratatui · ~1.7k | Chat layout discipline: single-line header, one gutter rail, message flow in one column, inline markdown/code without boxes; `docs/keymap-options.md` + `docs/theme-options.md` as the shape for configurable keys/theme |
| https://github.com/erikjuhani/basalt | Rust · ratatui · ~1.4k | Markdown WYSIWYG in a terminal: headings, tables, callouts, code highlighting rendered as flow (not frames); tabs/panes and a TOML keymap; the closest proof that duck's message vocabulary can render without chrome |
| https://github.com/ayn2op/discordo | Go · Bubble Tea · ~5.9k | The fullest chat TUI feature tree: messages list, guild/channel tree, member tree, composer, autocomplete, attachments, markdown + syntax highlighting; `internal/ui/*` per-widget model/msg/keymap split is the decomposition reference. Its screen shape — tree rail │ conversation flow │ context column, centered overlay pickers with a title in the border, single-line composer, two footer hint bars, no per-message frames — is the layout target for `poc/ratatui` |
| https://github.com/sorokin-vladimir/tele | Go · Bubble Tea · ~270 | One binary that is both TUI and agent-facing CLI (`tele chats --json`, `tele send`), plus a background daemon and many-window attach — the model for `duck` answering on the CLI without opening the TUI; theme and keybinding docs as product surface |
| https://github.com/bercly0b/rtg | Rust · ratatui · TDLib · ~25 | Narrow-window behavior: automatic single-column (chat list *or* conversation), vim-remappable keys, feature specs under `docs/features/` — the small-window case the 120×40 POC must not forget |
| https://github.com/jackMort/brothy | TS · Bun · OpenTUI · ~18 | Same stack as `poc/open-tui`: folder tree panel beside a rendered note, zen mode, ctrl+p switcher overlay with preview — the concrete OpenTUI composition (tree panel, reading column, overlay picker) this POC builds on; its 42-theme palette (opencode-derived, contrast-tuned) is the reference for terminal-safe color |
| https://github.com/bahdotsh/hopchat | Rust · ratatui · ~13 | Chat surface in the terminal: pinned lobby + sidebar, multi-line composer with slash/@ completion, clickable footer hint buttons, stable per-person colors, device picker panels — reference for composer/completion and footer-as-affordance |
| https://github.com/serialexp/superchat | Go · Bubble Tea · ~9 | Threaded discussion as primary navigation (channels → threads → chat), vim keys, self-updating single binary — reference for how deep reply trees read in a terminal |

Other stacks: https://github.com/longbridge/gpui-kit (GPUI component kit, native-window POC) with its docs
at **https://gpui-kit.com/** — component catalogue (`DataTable`, `VirtualList`, `DockArea`/`TabGroup`,
rope-backed code editor, `Theme` semantic tokens), plus the three-layer split `gpui-component`
(styled system) / `gpui-base` (zero-style primitives, presentation owned by the app) / `gpui-shell`
(JS extensions); `ratatui` (widget primitives for `poc/ratatui`). These are reference implementations,
not dependencies of the product; nothing here is vendored or linked.

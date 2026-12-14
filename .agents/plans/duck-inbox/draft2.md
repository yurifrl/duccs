---
title: duck legion — pair-programming with a legion of rubber ducks
description: A chat to interact with a bunch of rubber ducks (agents) that will help you and provide guidence without giving you the answers.
---

# duck — pair-programming with rubber ducks

Companion artifact to the earlier TUI plan (`2026-12-05_17-51-duck-pair-programming-tui.md` in this folder).
This plan takes the interface as **built and verified in `mock.html`** (copied from the `pocket-notes` prototype)
and specifies the product that reproduces it on top of the durable pi harness.

## 0. Bundle

```
.agents/plans/duck-inbox/
  PLAN.md        this file — architecture + UI spec + tooltip inventory + phases
  FEATURES.md    the instruction log, refactored (one line per behavior, grouped)
  mock.html      the pixel/behavior reference; every feature below exists in it
```

`mock.html` is normative for layout, copy and behavior. When the plan and the mock disagree, the mock wins and
the plan is updated.

## 1. Product

`duck` is a pair-programming buddy: an inbox of chats. Each chat is a room named by behavior, with its own
watch list — the files its ducks may read; a file added to the list queues its edits into that room's
thread. Ducks (agents) post messages into chats; chats carry tabs owned by ducks (canvas, files, explain,
page); pages and their versions live in `.rubber-duck`. A chat is durable: every message, note, reaction and
page version survives a kill.

The core loop:

1. The user watches files (`/files`, `/files name.md`).
2. A change to a watched file produces an edit card — one diff, one line of why — in the chat whose watch
   list includes it.
3. Blind ducks (syntax helper, data structure, docs, …) receive a direct instruction — never the code,
   never the chat — and answer exactly one message.
4. Duck-owned tabs (canvas, files, explain, page) consolidate what the room learned into versioned outputs.
5. Everything the user writes (messages, thread replies, canvas/page notes, reactions) is a first-class
   durable message or meta annotation.

Rules that hold everywhere:

- Durable state is the source of truth; reopening after a kill returns to the same conversation, and an
  interrupted answer resumes.
- One conversation per chat. Chats are named by behavior (`one-pass`, `the-shelf`, `messages-catalog`), never
  by file name, and a chat's watch list can hold several files.
- Every duck output is a versioned document: version N exists before it renders, older versions stay
  readable, the tab points at the newest.
- Ducks are blind and tab-scoped: duck sends one direct instruction; the duck answers one message and may
  publish only the tabs it owns. The privacy model, not a limitation.
- A page never names its source: the duck works from a concept brief, never the file's path, symbols or
  tests.
- Notes and reactions never modify a page: they live around it, over it and in the chat.
- Edits to watched files are picked up automatically; `/files` edits the list without leaving the chat.

## 2. Architecture

- **Runtime**: Bun 1.4, TypeScript, `@earendil-works/pi-durable@1.8.0` (durable harness), `@earendil-works/pi-tui@1.8.0`
  (TUI), `@earendil-works/pi-ai` (providers), React + Vite for the web home.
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

## 3. Storage layout (`.rubber-duck`)

```
.rubber-duck/
  duck.db                       durable conversations, tasks, documents
  pages/<slug>/versions/N.html  mirrored page HTML (source of truth = db doc)
  pages/<slug>/meta.json        title, duck, path key, current version
  <mirror-of-watched-path>/…    one directory per watched file path (like omp session dirs)
```

- Keys mirror the watched file's path (`src/main.go` → directory mirroring its location), never the chat's
  display name. Chat names are human names (`one-pass`, `the-shelf`, `messages-catalog`), not file names.
- Every tab output (canvas/files/explain/page) is a versioned document: version N is committed before it is
  rendered; old versions stay readable; the tab always points at the newest.
- Pages are untrusted HTML: served with a restrictive CSP, rendered in `<iframe sandbox>` (no
  `allow-same-origin`, no scripts) in the app and stood behind the page tab's frame.
- Provenance: a page is a concept page. The prompt never includes the source path, basename, declared
  identifiers, or test cases; a lint rejects output that leaks them or says "the file".

## 4. Ducks

### 4.1 Ducks in the room

| duck | title | owns | capability |
|---|---|---|---|
| duck | pair programmer | edit cards for watched files; forwards one instruction to each blind duck | — (owner) |
| Syntax Helper Duck | syntax helper | one grammar move per message, tiny before/after variants, no code dumps | — |
| Data Structure Duck | data structures | one data-structure idea per message, hidden notes name-free | — |
| Canvas Duck | canvas keeper | the `canvas` tab: one consolidated page of components, never a summary | canvas |
| File Watcher Duck | watcher | the `files` tab: the list this room may read; `/files` edits it | files |
| Docs Duck | documentation | quotes the exact passage from its configured documentation URLs, URL kept as the source line | docs |
| Explainer Duck | markdown explainer | the `explain` tab: one markdown page per idea — short prose, a list, no diagrams, no recap | markdown |
| HTML Duck | html page | the `page` tab: one self-contained HTML page, every block a commentable element | html |

Data Structure Duck is present in the room as an installed duck (origin chip `installed`); every other row
above is a system duck (origin chip `system`).

### 4.2 Ready-made ducks

Six algorithm ducks live in the library's not-installed list and in the marketplace, each with a name, a
title, a description, one direct instruction, a reply line, tags, and one or two skills:

| duck | title | what it does | skills |
|---|---|---|---|
| Tracer Duck | execution tracer | walks one value through a loop, one step per line; stops when the value repeats | walk the syntax |
| Edge Duck | edge cases | hunts the empty, the single and the boundary before a loop ships | edge sweep |
| Archivist Duck | versions | keeps old canvas versions readable, knows which one the room is on | one diff at a time |
| Typesetter Duck | layout | fits code to the page without changing meaning; breaks at clauses | rebuild the canvas |
| Critic Duck | review | reads the diff before the story; one concern per message, never a score | one diff at a time, edge sweep |
| Narrator Duck | handoff | writes the one paragraph the next session needs; no recap | readable changelog |

Installing adds the contract only; none of them read your code. Removing returns one to the library.

### 4.3 Duck contract

- A duck is a name, a title, a description, a color, one instruction, a reply line, memories, skills,
  documentation sources (only when it has the docs capability), and the tabs it may publish.
- The duck sheet (`duck settings`) edits: name, title, description, color (green, amber, blue, violet, red,
  olive, brown), instructions, replies, memory (one per line); a knows row (instructions · N memories ·
  N skills by name · N words of instruction); capabilities; documentation sources; and the marketplace,
  where a ready-made duck is added with the same contract, pre-filled.
- Capabilities, verbatim: `canvas` — a versioned page consolidated from the room; `files` — publishes the
  list of watched files; `markdown` — a plain explainer tab rendered from markdown; `docs` — reads
  documentation URLs and quotes them inline; `html page` — renders a self-contained HTML page; every element
  is commentable.
- "A capability is a tab the duck may create and edit. The Canvas Duck keeps the canvas; the Explainer Duck
  keeps a markdown tab; no duck edits another's."
- Ducks are blind: they never receive the file or the chat. duck sends one instruction; the duck answers
  exactly one message. Every non-owner duck message carries the blind tag (ⓘ) whose tooltip says so.
- Sheet actions: save changes / add duck, cancel, remove from room (never for `duck`).

## 5. Chats and messages

### 5.1 Chats

- Sidebar lists chats (rail icon = chats): `#name`, an unread dot, the message count, and a one-line
  preview of the last message. Chat names are never file names.
- Header: crumbs `chat · <tag>` + `#name`. The tag is the room's own line (`walk it once`,
  `keep what you saw`, …).
- Switching a chat marks it read, closes the thread panel, clears attached refs and collapses open hidden
  messages; the tab you were on stays.
- Opening a duck-owned tab clears its unseen dot.

### 5.2 Message vocabulary (catalog — one chat, `messages-catalog`)

| block | shape |
|---|---|
| summary | numbered bullets inside a card |
| video | player still with a play glyph, duration chip, caption |
| deck | progress question card ("1 of 4 questions"), meter, chips |
| image | inline SVG still, caption |
| stats | three numbers in one row, label under each |
| diagram | inline SVG |
| mermaid | rendered inline SVG flowchart |
| grid | card grid; four columns = four compact cells |
| slides | slide strip with `i / n` and a footer line |
| code | numbered code lines |
| warning | one bolded line of caution |
| table | mini table with a header row |
| edit | edit card: file name, `+N −M`, view/hide diff, rows of hunk/ctx/del/add |

An edit card's message line shows the file name and the stat; the diff opens on click; message lines never
print code. Inline elements available to any message: figure with caption, syntax card, command pill, variants,
brief. A docs message is a source line (URL, title) plus the quoted passage.

Distribution (as shipped): blocks stand alone — 6 bare one-block messages (summary, video, deck, table,
stats, diagram), 1 bare two-block message (grid + four-up), 3 text+one messages (image, mermaid, slides),
1 text+two message (code + warning). Plus: two plain agent messages, one edit card, two user messages (one
plain, one with an attached file chip), one docs source card, two hidden messages, one system line. Every
catalog message carries a payload pin showing its full message payload (role + parts); blocks carry their
own pins.

### 5.3 Message anatomy

`avatar · name · role · blind tag · payload pin (catalog only) · [edit tag · file chip] · time`, then the
content card, then `reply in thread` / `N replies`.

### 5.4 Hidden messages

The message keeps the normal design (avatar, name, role, blind tag, time, payload pin). The content folds
behind a strip inside the card: `hidden · <title> · <promise> · open +`. Opening shows the dashed
attached-note card with the sender shown as `<duck> · <promise>`, the payload pin, the body (figure with
caption, code with kicker, quote, HTML), and `hide −`. A hidden message with no body is a question that can
be opened later. Canvas hidden components can be pinned open ("don't hide when I leave").

### 5.5 Message threads (Slack-style)

Every message offers `reply in thread` (or `N replies`). The side panel shows the parent message card, the
replies and a composer. Replies are durable messages; the count on the chat message updates. An empty thread
says `no replies yet — this thread starts with you.` Opening the thread panel closes the duck sheet and vice
versa.

Comments posted on the canvas or the page appear in the thread as their own card: `you · <surface> comment ·
time`, with the kicker `on <surface>`, the component title, a `vN`/`html` chip, the note text, and
`<chat> · <component>` plus `open in <surface>` — a button back to the element.

## 6. Duck-owned tabs

Tabs: `chat <count>` · `canvas v3` · `files <watched>` · `explain v2` · `page v2`. There is no green
underline on the active tab; a green dot marks a tab with new (unseen) duck output and clears when opened.
Duck-managed tabs carry the duck's bubble (avatar pin) with a tooltip — the bubble replaces the generic `i`.

### 6.1 Meta bar (frontmatter) — first, collapsible, generated

Every duck-owned tab page begins with a dashed blueprint bar, before the title:

`[duck bubble] <Duck name>` / `<tab> · blind` / `meta` tag / `fold −`

then the tab's key/value grid — canvas: components, folds, watching, versions as `v1 09:20`-style chips;
files: type, watching, version with time; page: type, elements, watching, versions — then the generated
line:

`generated — everything below this line is written by <Duck> on every pass — hand edits are overwritten`

Then the page's kicker (`<tab> · #<chat>`), title and deck. Folding hides the grid only (`meta +`), and the
fold preference persists while switching tabs.

### 6.2 Canvas

The Canvas Duck's consolidated page: components, never a summary and never a linear aggregator. No
`01/02/03` numbering — kickers are concept labels (`the idea`, `the shape`, `in go`, `hidden`). Composition:
principle band, figure and code side by side, hidden component, comment layer. Version chips select a
version; old versions stay readable. The footer carries the room line, `vN · rebuilt HH:MM · N components`
and `hidden closes on leave · pinned stays open`.

`comment on canvas N` turns on comment mode; every component outlines on hover. Clicking one opens the
floating comment box (`comment on <component title>`, a textarea, `post to chat`, `⏎ posts · shift+⏎ new
line`, cancel). Posting lands a comment card in the thread (see §5.5) and the component shows its note
count. Reactions sit beside notes.

### 6.3 Files

The File Watcher Duck's tab, titled `What this room is allowed to read.` with the deck "The watcher
publishes this list and nothing else. Edits are picked up automatically; `/files` in the composer edits the
list without leaving the chat." Kicker `watching · N`, rows of watched files with directory, state
(watching/idle) and timestamps, then the fine print explaining that every tab in the strip is some duck's
output. The meta bar carries the version; `/files` in the composer edits the list and the tab republishes.

### 6.4 Explain

The Explainer Duck's tab: one plain-markdown page per chat — title, lede, headings, lists, inline code,
asides. No diagrams, no code dumps, no recap; the footer says `markdown only — no diagrams, no recap`.
Versioned like every duck output.

### 6.5 Page (HTML)

The HTML Duck's tab renders one self-contained HTML page inside a frame whose chrome bar shows three dots,
`html duck · sandboxed frame` and the version. Above it, the annotation bar: `meta` chip, `✎ comment N`,
`open notes | tooltips`, reactions `👍 ❤️ 👀`, a hint line, and the note count (`N notes` / `no notes yet`).

The generated page is built of named, commentable blocks (hero — `GET /walk`, parameters table, response
shape, rate-limit note and meter), each carrying a component name and a title.

- Annotations: dashed blueprint identity — corner traces around annotated elements, a rotated
  counter-rotated pin with the note tooltip, a count badge, reaction chips, and an anchored comment box
  floating over the frame (never page chrome, never a bottom button).
- Open notes rail below the frame: `meta` chip + `annotations · N open notes — not part of the page`, with
  note cards (`<component> · vN · time`, text, `locate`, reactions). In `tooltips` mode the rail hides and
  notes appear on hover/focus only.

## 7. Meta annotations (the user's layer)

Notes and reactions are for the user, meta to the product: they do not belong to the file, they are not part
of the duck's page. They must be visually unmistakable: blueprint blue (#3f5d75), dashed borders, mono
uppercase labels, corner traces, and placement outside or over the generated frame. Two forms — open notes
(rail/cards) and tooltips (hover/focus) — both present, switched by the mode toggle. Reactions are additive,
stored per chat:component, and a later note shows them in its card.

## 8. Composer

- `@` opens the mention menu (`mention a duck`, or `ducks matching` while filtering): name · role ·
  `owner`/`blind`, at most seven rows, filtered by name and role; picking inserts `@Name `. Sent messages
  render duck mentions as pills.
- `/` opens the command menu: `/files` — open the watch list (add, pause, remove); `/files name.md` — pick a
  file and attach it (watched shows `watching · attach to this message`, unwatched shows `not watched · add
  and attach`); `/canvas` — open the room's canvas.
- Attachments appear as `FILE <path> ×` chips above the textarea; the sent message carries them.
- The watch list opens attached to the composer, never as a popup: file rows with a `stop watching <file>`
  toggle, an add-a-file search (`add a file`, `search this repo — try limits_test.go`), and the footer
  `<N> watched in #<chat>` + `edits are picked up automatically`.
- Hint: `@ mention a duck · /files watch list · /files name.md pick a file · ⏎ send`.
- Placeholder: `message #<chat> — @ to mention a duck, /files name.md to pick a file`. `send ↵`.

## 9. Library and marketplace

- Rail: duck logo, chats, library, marketplace; footer live dot `local · .rubber-duck`.
- Library (rail view): kicker `ducks`, `+ create`, rows of system and installed ducks — avatar, name,
  title, origin chip `system`/`installed`, row actions (owner label, remove `×`, add `+`) — a not installed
  section, footer `everything lands in .rubber-duck`.
- Marketplace (rail view): kicker `marketplace`, `+ create`, sub-nav `ducks | skills`, `your ducks`, footer
  `installed in this room`.
- Marketplace page, ducks: kicker `marketplace · ducks`, hero `Ducks, ready to join.`, deck "System ducks
  ship with duck — always bundled, never installed. Algorithm ducks install from here: each is a name, a
  title, one direct instruction, and the tabs it may publish. Installing adds the contract only; none of
  them read your code."; filters `all | verified | public`; search `search ducks — or paste a link`;
  `create a duck`; sections `system ducks` (`bundled · always here`), `installed in this room (N)`,
  `featured` (`picked by duck`, cards), and groups `walkthroughs`, `review & writing`, `spaces` with counts;
  rows carry skills/routines counts, a `verified` tag where it applies, and add / in-room actions.
- Marketplace page, skills: hero `Skills teach one thing.`, the deck explaining that a skill is one small
  instruction attached to a duck's instruction; `your skills (N attached)` with owners (`on <duck> ×`),
  `skills not on any duck (N available)` grouped by tag, `select all` / `delete`, the empty state `No duck
  has a skill yet.`, and a create row (name, one-line description, create).

## 10. Web home + server

- Starting `duck` serves the web app; home lists every page in `.rubber-duck` (chat, tabs, versions).
- Vite + React build inlined into the binary; routes `/` (home) and `/p/<slug>/<n>` (page, CSP + sandbox).
- `/api/...` for pages, versions, notes/reactions, answers to parked questions.
- Pages render in sandboxed iframes; the shell never trusts page markup.

## 11. Tooltip inventory (verbatim, must exist in the product)

Tab bubble pins (avatar pins):

- `The canvas tab is owned by the Canvas Duck — a system duck, like every duck here: duck sends it one instruction, it answers one message. It consolidates diagrams, code and hidden deep-dives into versions, never a summary.`
- `The files tab is owned by the File Watcher Duck — same contract as every duck here: one direct instruction in, one message out. It publishes the list duck is reading; /files in the composer edits it.`
- `The explain tab is owned by the Explainer Duck — a system duck. It renders one markdown page per channel: prose and lists only, no diagrams. Rebuilt as versions like every duck output.`
- `The page tab is owned by the HTML Duck — a system duck. It renders one self-contained HTML page: arbitrary markup, inline SVG, its own CSS. Every element on it can be commented on; the note lands in the chat, pointing back at that element.`

Other pins:

- Composer pin: `@ mentions a duck. /files opens the watch list; /files name.md picks a file and attaches it to the message. ⏎ sends, ⇧⏎ starts a new line.`
- Blind chip: `<duck> never reads the code or the thread. duck forwards one direct instruction; it answers one message.`
- Payload pin (catalog, on messages and blocks): the message's payload, pretty-printed 1-space.
- Hidden component pin: `Hidden components close when you leave the room or switch tabs. Pin one open and it stays.`
- Note pins: `N notes — open the note` (the note text itself when open); the `open notes | tooltips` toggle
  governs whether notes are always visible or hover-only.

`title=` attributes: `diagram — one read per item`, `hero — GET /walk`, `parameters table`, `response
shape`, `rate-limit note`, `remove from <duck>`, `stop watching <file>`.

Copy (sheet/market, normative in mock.html): `duck settings`, `one instruction · blind to the code · owns its
tabs`, capability descriptions `a versioned page consolidated from the room`, `publishes the list of watched
files`, `a plain explainer tab rendered from markdown`, `reads documentation URLs and quotes them inline`,
`renders a self-contained HTML page; every element is commentable`. Marketplace: `System ducks ship with
duck — always bundled, never installed.` / `Ducks, ready to join.` / `Skills teach one thing.`

## 12. Implementation phases

1. **Core** — Bun project, pi-durable harness, aihub provider, SQLite `.rubber-duck/duck.db`, chat creation
   keyed by path, append-only messages, watch → web render. Gate: two sessions resume the same chat after kill.
2. **Ducks** — duck registry (system/installed), blind briefs, edit cards from watched files, message
   rendering including catalog blocks, hidden messages, JSON parts. Gate: catalog chat renders all blocks,
   every message has a JSON pin, hidden message keeps the normal head.
3. **Duck tabs** — canvas/files/explain/page documents with versions, meta bar, tab bubble pins + new dots,
   page frame with CSP + sandbox, annotations proxy (notes in db, elements addressed by `data-comp`).
   Gate: edit → new version; notes reopen anchored; tooltips/open-notes modes.
4. **Meta layer** — notes, reactions, traces, rail, anchored comment box, chat cards linking back with flash.
   Gate: note from page → chat card → back to page with highlight; reaction chip persists.
5. **Chats & threads** — chat list w/ preview/unread/counts, Slack-style reply threads, composer mentions and
   `/files` autocomplete, duck sheet, library, marketplace, skills. Gate: mention inserts pill; `/files
   catalog` attaches file; thread replies persist.
6. **Web home + binary** — Vite embed, page routes with CSP, `.rubber-duck` listing, `bun build --compile`,
   clean-dir run. Gate: single binary serves home, lists pages, one real deepseek generation.

## 13. Verification

- Per phase, the gate above, plus `bun test` (unit: slugs/mirror keys, page validation/lint, CSP, JSON parts,
  note anchoring) and `bun run typecheck`.
- UI verification mirrors this session: drive the real surface in a browser, assert DOM state and geometry
  (e.g. meta bar is first child, fold hides grid only, rail hidden in tooltip mode, pin tooltip text), and
  screenshot. No success claims without the run.
- Crash recovery: `kill -9` during a duck pass, reopen, assert exactly one version published.

## 14. References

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

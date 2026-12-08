# DUCC: Ducks Under Central Command

* **Author:** Yuri
* **Date:** 2026-12-06

## Overview

DUCC is an app whose interface is the product. It runs as a Tauri desktop app and as a web app
served by the same core process. Ducks (agents) react to the user's file changes within seconds. They
use tools that render rich elements and canvases (json-render, OpenUI, HTML) into chat rooms. Each duck
is defined in the interface by its prompt, skills and capabilities. A marketplace lists ducks and
skills, with featured skills and install from any source. Prompts are what keep ducks nudging the user
and not giving answers.

Sources: `.agents/plans/duck-inbox/ARCH.md` (system design), `PLAN.md` (requirements, done criterion,
open points), `FEATURES.md` and `mock.html` (the interface).

## Analysis

Seven reviewers read the design, each in a fresh context and through one lens. They were told the
author's fixed requirements and asked to find gaps, not to question those requirements. Findings are
merged below, most important first. The number in brackets is how many reviewers raised it.

### 1. The path from a file change to a notification is not designed (6 of 7)

This is the definition of done, and `ARCH.md` has no component for it.

- Nothing watches files. "File edit" appears only as a trigger value the router consumes.
- Nothing groups rapid saves. One editor save fires several file events.
- Nothing maps a changed file to the rooms whose watch list contains it. The watch list itself has no
  storage entry and two claimed owners (the room, and the File Watcher Duck's published tab).
- Nothing produces the edit card (file name, `+N −M`, diff, one line of why). It is the mock's main
  message. The message part list has no diff part and no tool emits one. In the mock the `duck` owner
  writes these cards.
- Nothing delivers a notification. There is no unread state, no system notification, and no rule for
  what happens when the window is closed.
- No latency budget is stated for "a few seconds". A surface appears only when its tool call
  completes, which may be slower than that.

### 2. Prompt writing and iteration is an empty section (6 of 7)

Requirements say prompts carry the behavior. `ARCH.md` §6.6 says "not designed yet".

- The system prompt is assembled from five sources. Nothing shows the assembled result.
- There is no way to try a prompt against a real or recorded file change.
- There is no prompt version history.
- The base rule ("nudge, never answer") and the system ducks' own prompts are not written anywhere.

### 3. The two canvas capabilities collide (5 of 7)

`canvas.json-render` and `canvas.openui` both grant tools named `canvas_create`, `canvas_patch` and
`canvas_read`. A duck granted both gets duplicate tool names. It is also not stated how two renderers
share a room's single canvas tab. Reviewers suggested either one `canvas` capability with a renderer
setting, or renderer-specific tool names.

### 4. The component catalog is not specified (2 of 7)

Rendered output is the product, yet no list of components exists. The mock's catalog has diff, code,
table, stats, mermaid, svg, image, diagram, grid, slides, deck, warning, video and hidden. `ARCH.md`
lists six, with no properties. `MessagePart` is referenced and never defined.

### 5. A blind duck cannot be built as written (4 of 7)

The mock's duck is blind: one instruction in, one message out. `ARCH.md` says a `brief` duck receives
"the one instruction only", but when a file edit, comment or schedule wakes it, nobody writes that
instruction. Only `ask_duck` supplies one. It is also undefined whether a blind duck keeps a
conversation between turns. One reviewer noted that `sees: brief` plus `maxTurns: 1` already describes
a blind duck, so blind and full-harness ducks can be one spec with different settings.

### 6. Permissions and approval cards contradict "no guardrails" (2 of 7)

The duck spec has per-tool `allow / ask / deny`. Tools have a `risk` class. Capabilities have a default
permission. The pipeline has an approval step. The author excluded guardrails. Reviewers suggest
removing all four and keeping only the mechanism that lets a tool wait for the user (`ask_user`).

### 7. Engine facts the design gets wrong or leaves out (1 of 7, checked against the installed package)

- The engine's transaction can only write its own conversations, tasks and documents. The claim that a
  tool result, its room message and its surface version commit together holds only if the room log and
  surfaces are stored as engine documents. This one choice decides crash recovery.
- The engine's signal call needs a task id and a key that works exactly once. The port in `ARCH.md`
  hides both.
- An approval binds to the arguments it saw. Rewriting arguments afterwards runs a call nobody
  approved.
- Patching a json-render spec with RFC 6902 is not provided by json-render. It is our code.
- OpenUI ships an official parser package (`@openuidev/lang-core`). Use it; do not hand-parse.
- Version constraints are unstated. The "one catalog definition for both renderers" idea needs Zod 4
  and React 19.
- The sub-agent pattern needed for `ask_duck` is documented in the engine's README with examples.

### 8. Turns, loops and cost have no rules (4 of 7)

- A second event that arrives while a duck is mid-turn: queued, dropped or interleaved is not stated.
- A duck waiting on `ask_user` may block its only conversation in that room.
- `ask_duck` has no depth limit, timeout or cancel. Two ducks can call each other forever.
- `maxTurns` and `budget` exist in the spec and are checked nowhere.
- Every save wakes every duck with the file-edit trigger. No fan-out limit, no spend record.

### 9. The canvas cannot learn it has work (3 of 7)

The mock's canvas consolidates what other ducks produced. No trigger fires on "another duck posted",
and ducks cannot read each other's folders. The mock's canvas also has per-component versions and a
version picker; `ARCH.md` versions the whole surface only.

### 10. Mock features with no design (4 of 7)

Message threads, reactions, user annotations as their own layer, room creation and roster, tab order
and labels, uninstall, "routines" on marketplace ducks, the `all | verified | public` filter, skills
created inline in the interface, and the config page for model keys.

### 11. Web app mode is under-specified (4 of 7)

How the interface is served, which address the core listens on, and how a browser obtains the
connection token are not stated.

### 12. Skills and marketplace gaps (4 of 7)

- unseel has no install source, and it is a launch requirement.
- anatomy's build scripts expect Node. The core is Bun only, and Node may not be installed.
- The "scan what a skill needs" step is undefined. One reviewer suggests a declared field.
- The featured live preview must be available before install. Not designed.
- `npx skills add` already installs skills in the layout `ARCH.md` targets.
- A skill's folder and its database record are two sources of truth.

### 13. Documents disagree with each other (2 of 7)

- `PLAN.md` open points 3, 4, 5 and 7 are answered in `ARCH.md` while still listed as open.
- `ARCH.md` says "out of the first version" and "the first version shows", against "full feature".
- Two unverified claims have no spike (partial tool arguments while streaming; engine on Bun beyond
  SQLite). The spike table is out of order.
- There is no plan for database changes between app releases.

### What survived

No reviewer found a contradiction in the central ideas: a duck as data and a capability as code, a
room log with one private conversation per duck, one surface type for inline blocks and tabs, and one
bridge for interaction from all three renderers.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * Interface first: rich rendered elements and canvases.
  * json-render, OpenUI and HTML, all three.
  * Ducks defined in the interface; full agent harness with skills and their own file system.
  * Ducks marketplace, featured skills (unseel, anatomy), install any skill from its source.
  * A way to write duck prompts and iterate on them.
  * The interface can open and edit files. Consolidated output (the explainer's pages) can be saved
    for future reference, for example through an Obsidian integration like OpenBot's.
  * Runs as a Tauri app and as a served web app.
  * Core on Bun; interface in React with Tamagui.
  * Done: change a file, get a notification within seconds that ducks reacted with rendered elements,
    and chat there.
  * Full feature.
* **Out-of-Scope Non-Goals:**
  * Sandboxes, guardrails or enforcement of read-only. Read-only is a concept held by prompts, not a
    hard rule.
  * A reduced first version.

## Alternatives Weighed

* **SolidJS interface.** Rejected by author: Tamagui is kept, and Tamagui needs React.
* **Node for the core process.** Rejected by author: Bun, with no fallback.
* **One canvas renderer only.** Rejected by author: both json-render and OpenUI ship.
* **OS sandbox or container for duck shell commands.** Rejected by author: no guardrails.
* **Vercel AI SDK with our own persistence as the engine.** Not chosen for now: durability and waiting
  on a person would have to be built by hand. Kept as the fallback if pi-durable does not run on Bun.
* **Mastra, Workflow DevKit, Effect workflow, Claude Agent SDK, Temporal and similar.** Not chosen:
  framework weight, development-only local mode, unstable APIs, single-provider, or a separate server.

## Key Decisions & Staging for Next Steps

**The complete and current list of the author's decisions is `.agents/plans/duck-inbox/PLAN.md`, section
"Decided".** It was extended after this brief was written (agent as the smallest unit and plugin-first
thin core with hooks; core detached from any interface; non-AI system ducks; typed tabs and rich
messages; who reacts to a save; skills; routines; code plugins; saving as markdown; install scope).
Where this brief and that section differ, that section wins. All items under "To settle" below are
now settled there.

Decided by the author:

* Bun core; React with Tamagui; Tauri shell plus served web app.
* json-render, OpenUI (official React renderer) and HTML.
* No confinement of ducks; read-only held by prompts.
* Featured skills: unseel and anatomy.

To settle before the design draft (sent to the author):

1. Who produces the edit card, and which ducks react to a save.
2. What happens when the window is closed.
3. How one duck uses the two canvas renderers.
4. What prompt iteration must offer.
5. Where unseel installs from.

Waiting on the OpenBot analysis (`.agents/plans/duck-inbox/OPENBOT.md`) before being asked: what a skill
is, what a capability is, routines, the `public` filter, and per-room versus app-wide install.

To be written into the design draft as proposals for the author to review: the file-watch path, the
component catalog, room log and surfaces as engine documents, removal of the permission machinery,
turn queueing and `ask_duck` limits, web app serving, and the corrected engine port.

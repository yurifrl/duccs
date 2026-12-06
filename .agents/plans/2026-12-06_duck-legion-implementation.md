---
title: Duck Legion — implementation plan
date: 2026-12-06
description: How the approved design in duck-inbox/DESIGN.md is built: the tasks, who builds each, and the check that passes or fails for each.
tags: [implementation, duck-legion, plan]
---

# Duck Legion — implementation plan

The design is `.agents/plans/duck-inbox/DESIGN.md`. Its "Detailed Implementation Plan" holds the
package tree, the per-package file lists, the build order (stages 0 to 10) and the parallel build map.
This file does not repeat them. It says how the work is run and what "done" means for each task.

## How the work is run

- Each task is one package or one plugin folder, built by one omp session in herdr.
- A worker edits only its own folder. It may ask for a change to `packages/contracts`; it may not make
  one.
- A task is accepted only after its check is run by the orchestrator, not on the worker's word.
- A stage's commit is made locally when its checks pass. Nothing is pushed.
- Where the design leaves a small choice open, the simplest reading that fits `PLAN.md` "Decided" is
  taken and written into "Calls made without the author" below.

## Done, for the first run (stages 0 to 3)

The author's done criterion, in the web app, on a scratch project folder:

1. `bun run dev` starts the core; the printed address opens the web app, connected.
2. Create a room. Create a model duck with the `blocks` capability and a file pattern it cares about.
3. Put a file on the room's watch list. Save a change to it.
4. Within about one second the room shows an unread mark and an edit card with the diff.
5. Within a few seconds the duck posts an answer with a rendered block.
6. Reply in the room; the duck answers.

Evidence required: test output for every task, and screenshots of steps 4 to 6.

## Tasks

| # | Task | Folder | Check |
|---|---|---|---|
| 0a | Engine on Bun | `poc/spike-pi-durable-bun` | Done. `bash run-all.sh` passes. |
| 0b | Real model provider | `poc/spike-real-provider` | Done. Its `RESULT.md`. |
| 0c | One catalog, two renderers | `poc/spike-renderers` | Done. `bash run-all.sh` exits 0. |
| 0d | Node scripts under Bun | `poc/spike-node-shim` | Done. 27 pass, 0 fail. |
| 1a | Workspace root and contracts | root, `packages/contracts` | `bun install`; `bun test packages/contracts`; `bunx tsc --noEmit -p packages/contracts` |
| 1b | Core: storage, plugin host, hook bus, client connection | `packages/core` | `bun test packages/core/src/plugins packages/core/src/hooks packages/core/src/storage packages/core/src/client` |
| 1c | Engine adapter | `packages/engine-pi` | `bun test packages/engine-pi/src`, including kill and resume |
| 1d | Composition root and web host | `packages/app`, `plugins/web-host` | `bun run dev` prints the address; a second start on the same folder is refused |
| 1e | Shared components and web shell | `packages/ui`, `apps/web` | `bun test packages/ui/src`; the shell opens connected |
| 2a | Core: rooms, ducks, router, tool pipeline | `packages/core` | `bun test packages/core/src/rooms packages/core/src/ducks packages/core/src/engine` |
| 2b | Model driver and `blocks` capability | `plugins/driver-model`, `plugins/capabilities/blocks` | `bun test plugins/driver-model/src plugins/capabilities/src` |
| 2c | Web: room list, composer, messages, duck sheet | `apps/web` | Mention a duck; an answer with text and a block appears |
| 3a | Watcher: watch list, grouping, baseline, diff, edit card, unread marks | `plugins/watcher` | `bun test plugins/watcher/src` |
| 3b | Web: files tab, edit card, unread marks | `apps/web` | The done criterion above |
| 4+ | Stages 4 to 10 | as in the design | as in the design's build order |

## Calls made without the author

These were made while the author was away. Each can be overturned.

1. One project folder per running app; everything stored in `<project>/.rubber-duck/`, with a
   `.gitignore` inside it. "Installed once for the whole app" means once per project.
2. Model keys: environment first; the config page writes the rest to `.rubber-duck/settings.json`.
3. The core prints a local address with a one-time token and serves the web app there.
4. The engine is handed to the core at startup, not loaded as a plugin.
5. A plugin's interface code is one prebuilt module the core serves and the client loads.
6. MCP uses `@modelcontextprotocol/sdk`; servers start when a duck first needs them.
7. Review stages 6 and 7, and stages 8 and 9, were run side by side to save time. The method asks for
   them in sequence.
8. The two stage 9 reviewers did not write their report files. Their findings were applied from the
   summaries they sent back; the full reports do not exist.

## Progress log

Filled in as tasks are accepted.

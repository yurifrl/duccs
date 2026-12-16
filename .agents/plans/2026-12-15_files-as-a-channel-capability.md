---
title: Files as a channel capability, not a duck
date: 2026-12-15
description: Remove the Watcher duck and the system-duck concept. The channel owns watched files, the files tab and save events.
tags: [refactor, files, watcher, core, contracts]
---

# Files as a channel capability, not a duck

Decided with Yuri on 2026-12-15. This is "action 0" before the testing, CLI and MCP work.

## Why

The watcher plugin registers a duck (`plugins/watcher/src/duck.ts`) that calls no model. It is a
duck only so that it can post the edit card, own the `files` tab, wake other ducks, and be in
every channel. To pass as a duck it carries fields that mean nothing for it (instructions, budget,
turn limits, colour), and the core carries a whole concept, the "system duck", whose only member
it is.

## Target design

1. **No Watcher duck.** Delete `watcherDuck`, `watcherDriver`, `WATCHER_DUCK_ID` and the driver
   registration. The plugin keeps its real work: the watch task, diffing, the edit card, the
   `files.watch` capability and its tools, the `files.search` and `files.pick` hooks, the files tab
   view.
2. **A save is a system event in the channel.** The edit card is still posted into the
   conversation, authored by the system, not by a duck. `"system"` is already used as an author in
   `packages/core/src/ducks/session.ts` without being defined anywhere: give it one definition in
   `packages/contracts/src/message.ts` (a constant and its place in `MessageAuthor`) and use that
   everywhere. `WatchPort.openCard` and `settleCard` lose their `duckId`.
3. **The channel owns the files tab.** `Tab.duckId` is already optional. A tab type can be declared
   as a channel tab: one that every channel has from the moment it exists, owned by no duck. The
   `files` tab type is one. The rule lives in one place in the core (where a room is created, and
   once at start for rooms that already exist). The `files.watch` capability must no longer bring
   a tab to a duck that is granted it.
4. **Who a save wakes.** A save wakes every duck in the channel whose file patterns cover the
   saved path: `caresAbout`, or a routine triggered by a file pattern. A duck that names no file
   pattern is not woken by saves. `wakesOnDucks` and `wakesDucks` no longer take part in this:
   they are only about one duck answering another. Remove `drawsFileCards` and the `fileDuck`
   lookup in `packages/core/src/ducks/router.ts`; fix the "why" texts that say "the file duck".
5. **No system-duck concept.** Delete `packages/core/src/ducks/system.ts`, `isSystem`, the
   `"system"` value of `DuckSpec.origin`, and everything that reads them: `isEnabled`, the checks
   in `core.ts`, the system-duck lists and props in `packages/ui/src/shell` (`Sidebar`,
   `ChannelDucks`, `CreateChannel`, `DuckRow`, `DuckSheet`), `apps/web/src/App.tsx`, and the mock
   and fixture under `apps/web/src/connection`.
6. **Plugins no longer ship ducks.** The watcher was the only user of `PluginRegistrations.ducks`.
   Remove that registration key, its table in `packages/core/src/plugins/registrations.ts`, its
   handling in `plugins/host.ts` and `core.ts`, and the plugin manifest field if there is one.

## Rules

- Read `AGENTS.md` first and follow it. One home per rule. No peer imports between packages.
- No migration or backward-compatibility code. There are no users; change shapes outright.
- No loose ends: no dead exports, no unused fields, no comments or docs that still speak of a
  watcher duck, a file duck, a code duck that draws cards, or a system duck. Update
  `docs/`, `README.md` and code comments that describe the old model.
- `apps/desktop/src-tauri/core/` is ignored build output. Do not edit it.
- Do not commit. Do not touch `idea.md` or `concepts_brief.md`.
- Tests change with the code: delete tests of removed behaviour, rewrite those of changed
  behaviour, add tests for the new rules (channel tab present in a new channel; a save wakes a duck
  by pattern and not by `wakesOnDucks`; the card is authored by the system).

## Done means

Baseline before the change: `bun test` = 992 pass, 0 fail. `bun run --filter '*' typecheck` = every
package exits 0 except `@duck/app`, which had exactly two errors before
(`core/src/ducks/prompt.ts(44,64)` TS2339 and `app/src/child.ts(29,3)` TS2739).

1. `bun test` at the repo root: 0 fail.
2. `bun run --filter '*' typecheck`: no error that was not in the baseline.
3. This prints nothing:
   `grep -rnIiE "isSystem|system ?duck|watcherDuck|watcherDriver|WATCHER_DUCK_ID|drawsFileCards|file duck|watcher duck|openSystemDucks" packages plugins apps/web docs README.md --include='*.ts' --include='*.tsx' --include='*.md' --include='*.json' --include='*.yaml' | grep -v node_modules | grep -v /dist/`
4. `origin: z.enum([...])` in `packages/contracts/src/duck.ts` has no `"system"`.
5. A short report: what changed per package, anything in the design that did not fit and what was
   done about it, and anything left that needs a decision.

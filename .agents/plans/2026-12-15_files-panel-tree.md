---
title: Files as a tab beside chat, drawn as a file tree
date: 2026-12-15
description: Files is the channel's own tab, placed next to chat and apart from the ducks' tabs, and it draws the watch list as a real file tree with surfaces, icons and indent guides.
tags: [ui, files, watcher, refactor]
---

# Files as a tab beside chat, drawn as a file tree

Revised 2026-12-15 after Yuri rejected the right-hand panel. Two things were wrong with it:
files was put in a side panel when he asked for it beside chat in the tab strip, and the tree was
plain text on a white page with no surface, no icons and nothing separating one thing from
another. It builds on the uncommitted work of `2026-12-15_files-as-a-channel-capability.md`.

What stays from the panel work: the `watch.get` tree reply and its classifier in
`watch-paths.ts`, `WatchStore.tree`, the `files.complete` command and hook, the tree builder
(shared root, nesting, single-child chains collapsed, entry rows versus content rows, "+ n more"),
the roles and keyboard handling, and the deletion of `FilesPane`, `FileDock`, `FilesView`,
`files-tab.tsx` and `files.search`.

## 1. Placement: a tab the channel owns, next to chat

- `files` is a tab again, and it belongs to the channel, not to a duck. Bring back what the panel
  work removed: `channel?: boolean` on `TabType` and on `RegisteredTabTypeSchema`, the watcher
  registering `tabTypes: [{ id: "files", title: "files", channel: true }]`, `Tab.duckId` optional,
  and the core opening every channel tab type when a room is created and, at start, for the rooms
  that already exist (idempotent).
- Order has one home. The core returns a room's tabs with the channel's own tabs first and the
  ducks' tabs after, each group in creation order. No client sorts tabs. The mock follows the same
  rule by calling the same function from `@duck/contracts` if the rule can live there as a pure
  function; otherwise it is implemented once in the core and the mock's fixture is simply written
  in that order.
- `TabStrip` draws `chat`, then the channel's tabs, then a divider, then the ducks' tabs:

  ```
  CHAT 15   FILES 3   │   WALKTHROUGH ●cd   NOTES ●ed   SKETCH ●hd
  ```

  The divider is 1px wide, 14px tall, `palette.line2`, with 14px of space on each side, and is
  drawn only when both groups are non-empty. `RoomTab` gains what it needs to say which group a
  tab is in; the strip does not look up ducks.
- A save marks the files tab unread, as any tab is marked. Restore the end-to-end expectation the
  panel work replaced.
- Remove what only the panel needed: `FilesButton`, the `action` slot on `RoomHeader` if nothing
  else uses it, `apps/web/src/state/panel.ts` and its test, the files branch of the right slot,
  and `Panel.tsx` if `ThreadPanel` is then its only user (fold it back into `ThreadPanel`; a shell
  with one user is not an abstraction). The right column goes back to thread or roster.
- `/files` with no argument switches to the files tab. `/files name` still attaches a file to the
  message.

## 2. The files tab page

The tab draws one page, at the chat's width (`maxWidth` 900), with 22px of space under the strip.
No `PageHero`, no help paragraph, no owner line.

### Add row

One row above the tree: the path field growing to fill, then `browse…`, 8px apart.
The field: 32px tall, `palette.paper2` background, 1px `palette.line2` border, radius 7, mono
12px, placeholder `add a file, a folder or a glob — ~/… or /…`. Focus: border `palette.accent`.
Completions open under the field as a floating list on `palette.paper` with a 1px `palette.line2`
border, radius 8 and `0 8px 24px ${palette.dockShadow}`; each choice is a 28px row with the same
icons as the tree, and the highlighted one has `palette.accentSoft` behind it.

### The tree card

12px under the add row, one card holds the whole tree:
`palette.paper2` background, 1px `palette.line` border, radius 8, `overflow: hidden`.

**Root row** (the folder every entry shares): 34px tall, `palette.card` background, 1px
`palette.line` bottom border, 12px horizontal padding. Folder icon, then the path in mono 11.5px,
weight 600, `palette.slate`, case kept as it is on disk. At the right, mono 10px uppercase
`palette.faint`, letter-spacing 0.8: `3 watched`. It is not collapsible.

**Rows**: 30px tall, 12px horizontal padding, no borders between rows. From the left:

1. indent: 18px per level;
2. arrow slot, 16px wide: `▸` closed, `▾` open, `palette.faint`, on rows that open; empty on a leaf;
3. icon slot, 16px wide, then 8px;
4. the name, mono 12.5px, one line, truncated with an ellipsis and the full path in `title`;
5. at the right, in this order: the count or the last-change time (mono 10.5px, `palette.faint`),
   then the remove control in a 22px slot.

**Indent guides**: for every ancestor level, a 1px vertical line in `palette.line2` running the
full height of the row, placed at the horizontal centre of that ancestor's arrow slot, so the
lines of consecutive rows join into one continuous guide.

**Watched versus not**. This is the one distinction the tree has to make at a glance:

| Row | Icon | Name | Right side |
|---|---|---|---|
| Watched file | file, `palette.accent` stroke | weight 600, `palette.ink` | last change if known, remove |
| Watched folder | folder, filled `palette.accent` | weight 600, `palette.ink`, trailing `/` | `4 files`, remove |
| Watched glob | asterisk in a file outline, `palette.accent` | weight 600, `palette.ink` | `2 files`, remove |
| Path folder (on the way to an entry, not watched) | folder outline, `palette.faint` | weight 500, `palette.muted`, trailing `/` | nothing |
| File inside a watched folder or glob | file outline, `palette.faint` | weight 400, `palette.muted` | last change if known |
| `+ n more` | none | mono 11px, `palette.faint` | nothing |

Icons are inline SVG at 16px, drawn in one small file in `packages/ui/src/shell` (the rail in
`Rail.tsx` shows how inline SVG is done here). No icon library is added.

**States**: hover puts `palette.hoverRow` behind the whole row. The focused row (keyboard) has
`palette.accentSoft` behind it and a 2px `palette.accent` bar on its left edge. The remove control
is `×` in `palette.faint` at 0 opacity, 1 on row hover or focus, and `palette.dangerFg` when the
pointer is on it; its `aria-label` is `stop watching <path>`.

**Empty**: the card holds one centred line, 72px tall, mono 11.5px `palette.faint`:
`nothing watched. add a path above.`

Both modes must hold: check light and dark. In light mode the card (`#f2f3f5`) must read as a
surface against the page (`#ffffff`), and the root row (`#ebedef`) as a header against the card.

## Rules

- `AGENTS.md` applies. No migration code. Do not commit. Do not touch `idea.md`,
  `concepts_brief.md` or `apps/desktop/src-tauri/core/`.
- Only colours from `palette` in `theme.ts`. The values above are the spec; do not substitute.
- No loose ends: nothing left from the panel (`WatchPanel` is renamed for what it is now, the
  files tab's tree; no `panel` wording in names, comments, tests or docs), nothing left from the
  dock or the old lists. `docs/plugin-authoring.md` matches what the watcher registers.
- The mock and fixture hold at least: one watched file, one watched folder with files in it, one
  glob under a path folder that is not itself watched, and a file with a last-change time.

## Done means

1. `bun test` at the repo root: 0 fail (ignore `a real provider > streams the answer into the live
   view before the turn ends`, which calls a live model).
2. `bun run --filter '*' typecheck`: only the baseline errors (`core/src/ducks/prompt.ts(44,64)`,
   reported by `@duck/core` and `@duck/app`, and `app/src/child.ts(29,3)`).
3. This prints nothing:
   `grep -rnIE "FilesPane|FileDock|FilesView|files-tab|WatchPanel|FilesButton|rightSlotOf|files\.search" packages plugins apps/web docs --include='*.ts' --include='*.tsx' --include='*.md' --include='*.json' | grep -v node_modules | grep -v /dist/`
4. Tests: the tab order rule (channel tabs before duck tabs); the strip draws the divider only
   between two non-empty groups; a new channel has its files tab and a restart does not duplicate
   it; a save marks the files tab unread; plus the tree tests that already exist.
5. Screenshots from `apps/web` in mock mode at 1440x900, device scale factor 2, saved under
   `.agents/plans/files-tab-shots/` (delete `files-panel-shots/`), each in light and in dark mode:
   `strip` (the tab strip with the divider), `tree` (files tab open, everything expanded),
   `collapsed` (one folder closed), `hover` (pointer on a watched row, remove control showing),
   `completing` (the add field with its list open), `empty`.
6. A short report: what changed per package, where the spec did not fit and what was done.

---
name: gortex-src-lib-9-dirs
description: "Work in the src/lib +9 dirs area — 493 symbols across 18 files (93% cohesion)"
---

# src/lib +9 dirs

493 symbols | 18 files | 93% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `.agents/plans/duck-inbox/poc/ink/scripts/frames.tsx`
- `.agents/plans/duck-inbox/poc/ink/src/App.tsx`
- `.agents/plans/duck-inbox/poc/ink/src/data.ts`
- `.agents/plans/duck-inbox/poc/ink/src/lib/chrome.ts`
- `.agents/plans/duck-inbox/poc/ink/src/lib/code.ts`
- `.agents/plans/duck-inbox/poc/ink/src/lib/figures.ts`
- `.agents/plans/duck-inbox/poc/ink/src/lib/pages.ts`
- `.agents/plans/duck-inbox/poc/ink/src/lib/rows.ts`
- `.agents/plans/duck-inbox/poc/ink/src/lib/thread.ts`
- `.agents/plans/duck-inbox/poc/ink/src/theme.ts`
- `.agents/plans/duck-inbox/poc/open-tui/src/views/shell.ts`
- `.agents/plans/duck-inbox/poc/open-tui/src/views/thread.ts`
- `.agents/plans/duck-inbox/poc/spike-real-provider/dump.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/render-openui/src/index.ts`
- `apps/web/src/state/store.test.ts`
- `packages/contracts/test/message.test.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | padEnd, forEach, repeat |
| `.agents/plans/duck-inbox/poc/ink/scripts/frames.tsx` | Case |
| `.agents/plans/duck-inbox/poc/ink/src/App.tsx` | useTerminalSize, scrollKey, composer, watched, min, ... |
| `.agents/plans/duck-inbox/poc/ink/src/data.ts` | id, lastWhen, firstWhen, Variant, Message, ... |
| `.agents/plans/duck-inbox/poc/ink/src/lib/chrome.ts` | put, rows, chunks, buildComposer, version, ... |
| `.agents/plans/duck-inbox/poc/ink/src/lib/code.ts` | contentWidth, buildCodeCard, comment, line, lines, ... |
| `.agents/plans/duck-inbox/poc/ink/src/lib/figures.ts` | leftWidth, top, connector, contentWidth, drawerLabel, ... |
| `.agents/plans/duck-inbox/poc/ink/src/lib/pages.ts` | bullet, line, buildFilesPage, cellWidth, label, ... |
| `.agents/plans/duck-inbox/poc/ink/src/lib/rows.ts` | title, titledBox, rightWidth, text, line, ... |
| `.agents/plans/duck-inbox/poc/ink/src/lib/thread.ts` | items, body, message, buildThreadRows, card, ... |
| `.agents/plans/duck-inbox/poc/ink/src/theme.ts` | TabName, AgentId |
| `.agents/plans/duck-inbox/poc/open-tui/src/views/shell.ts` | chat |
| `.agents/plans/duck-inbox/poc/open-tui/src/views/thread.ts` | chat |
| `.agents/plans/duck-inbox/poc/spike-real-provider/dump.ts` | blockText, message |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts` | arg, backslashes, char, escapedQuote, quoted, ... |
| `apps/desktop/src-tauri/core/plugins/render-openui/src/index.ts` | key, current, prop, walk, walk, ... |
| `apps/web/src/state/store.test.ts` | author, message, parts, at |
| `packages/contracts/test/message.test.ts` | at, text, author, message |

## Entry Points

- `.agents/plans/duck-inbox/poc/ink/src/App.tsx::App`

## Connected Communities

- **watcher/src +22 dirs** (16 cross-edges)
- **render-json-render/src +17 dirs** (2 cross-edges)
- **. +5 dirs · padStart** (2 cross-edges)
- **. +9 dirs · splice** (1 cross-edges)
- **render-openui/src · get** (1 cross-edges)
- **ink/src** (1 cross-edges)
- **watcher/src +13 dirs** (1 cross-edges)
- **render-openui/src · isTransforming** (1 cross-edges)
- **capabilities/src +18 dirs** (1 cross-edges)
- **ink/scripts +5 dirs** (1 cross-edges)
- **. +1 dirs · DV** (1 cross-edges)
- **render-openui/src · resolveBaseType** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-14")
explore(operation:"context", task:"understand src/lib +9 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:".agents/plans/duck-inbox/poc/ink/src/App.tsx::App"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

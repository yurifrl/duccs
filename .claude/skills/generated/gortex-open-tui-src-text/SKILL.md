---
name: gortex-open-tui-src-text
description: "Work in the open-tui/src · text area — 297 symbols across 8 files (93% cohesion)"
---

# open-tui/src · text

297 symbols | 8 files | 93% cohesion

## When to Use

Use this skill when working on files in:
- `.agents/plans/duck-inbox/poc/open-tui/src/data.ts`
- `.agents/plans/duck-inbox/poc/open-tui/src/theme.ts`
- `.agents/plans/duck-inbox/poc/open-tui/src/ui.ts`
- `.agents/plans/duck-inbox/poc/open-tui/src/views/blocks.ts`
- `.agents/plans/duck-inbox/poc/open-tui/src/views/overlays.ts`
- `.agents/plans/duck-inbox/poc/open-tui/src/views/panels.ts`
- `.agents/plans/duck-inbox/poc/open-tui/src/views/shell.ts`
- `.agents/plans/duck-inbox/poc/open-tui/src/views/thread.ts`

## Key Files

| File | Symbols |
|------|---------|
| `.agents/plans/duck-inbox/poc/open-tui/src/data.ts` | CanvasComp, DiffKind, HiddenBlock, DiffRow, TabId, ... |
| `.agents/plans/duck-inbox/poc/open-tui/src/theme.ts` | s, AgentId, id, Chunk, agent, ... |
| `.agents/plans/duck-inbox/poc/open-tui/src/ui.ts` | ctx, options, scroll, thumb, value, ... |
| `.agents/plans/duck-inbox/poc/open-tui/src/views/blocks.ts` | out, kind, body, r, gline, ... |
| `.agents/plans/duck-inbox/poc/open-tui/src/views/overlays.ts` | cols, ctx, index, buildOverlay, pane, ... |
| `.agents/plans/duck-inbox/poc/open-tui/src/views/panels.ts` | comp, ctx, file, body, meta, ... |
| `.agents/plans/duck-inbox/poc/open-tui/src/views/shell.ts` | pane, ctx, chunks, line, line, ... |
| `.agents/plans/duck-inbox/poc/open-tui/src/views/thread.ts` | source, note, item, buildThread, ctx, ... |

## Connected Communities

- **src/lib +9 dirs** (14 cross-edges)
- **watcher/src +22 dirs** (6 cross-edges)
- **render-json-render/src +17 dirs** (5 cross-edges)
- **contracts/src +8 dirs** (2 cross-edges)
- **poc/spike-real-provider +8 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-17")
explore(operation:"context", task:"understand open-tui/src · text", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

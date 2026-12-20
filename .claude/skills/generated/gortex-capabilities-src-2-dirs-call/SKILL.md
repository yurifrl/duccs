---
name: gortex-capabilities-src-2-dirs-call
description: "Work in the capabilities/src +2 dirs · call area — 328 symbols across 3 files (86% cohesion)"
---

# capabilities/src +2 dirs · call

328 symbols | 3 files | 86% cohesion

## When to Use

Use this skill when working on files in:
- `apps/desktop/src-tauri/core/plugins/capabilities/src/ducks/ask-duck.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts`
- `plugins/capabilities/src/ducks/ask-duck.ts`

## Key Files

| File | Symbols |
|------|---------|
| `apps/desktop/src-tauri/core/plugins/capabilities/src/ducks/ask-duck.ts` | args, outcome, duckId, ctx, question, ... |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts` | _w, schemaRefs, MissingRefError, msg, lines, ... |
| `plugins/capabilities/src/ducks/ask-duck.ts` | args, askDuck.execute, duckId, question, outcome, ... |

## Connected Communities

- **render-json-render/src +17 dirs** (13 cross-edges)
- **capabilities/src · canvasCreate.execute · index** (6 cross-edges)
- **capabilities/src +5 dirs** (6 cross-edges)
- **contracts/src +8 dirs** (3 cross-edges)
- **src/lib +9 dirs** (3 cross-edges)
- **watcher/src +22 dirs** (3 cross-edges)
- **capabilities/src · isTransforming** (2 cross-edges)
- **capabilities/src · if** (2 cross-edges)
- **. +1 dirs · DV** (1 cross-edges)
- **capabilities/src · addMappings** (1 cross-edges)
- **contracts/src +12 dirs · startsWith** (1 cross-edges)
- **capabilities/src · keywordMetaschema** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-214")
explore(operation:"context", task:"understand capabilities/src +2 dirs · call", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

---
name: gortex-10-dirs-defineproperty
description: "Work in the . +10 dirs · defineProperty area — 740 symbols across 11 files (71% cohesion)"
---

# . +10 dirs · defineProperty

740 symbols | 11 files | 71% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/driver-model/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/market/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/render-html/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/render-json-render/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/render-openui/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/schedule/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/web-host/src/index.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | defineProperty |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts` | Parent, zodProto, set, key, table, ... |
| `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts` | get, get, o, r, get, ... |
| `apps/desktop/src-tauri/core/plugins/driver-model/src/index.ts` | value, zodProto, make, computes, proto, ... |
| `apps/desktop/src-tauri/core/plugins/market/src/index.ts` | fn, schema, k, def, defineLazy, ... |
| `apps/desktop/src-tauri/core/plugins/render-html/src/index.ts` | key, _, desc, own, members, ... |
| `apps/desktop/src-tauri/core/plugins/render-json-render/src/index.ts` | payload, _lazyMethod, fallbackRun, set, err, ... |
| `apps/desktop/src-tauri/core/plugins/render-openui/src/index.ts` | def, schema, constructor, make, set, ... |
| `apps/desktop/src-tauri/core/plugins/schedule/src/index.ts` | target, desc, value, value, agg, ... |
| `apps/desktop/src-tauri/core/plugins/watcher/src/index.ts` | key, fn, stripTabAndNewline, value, get, ... |
| `apps/desktop/src-tauri/core/plugins/web-host/src/index.ts` | _ctx, zodProto, key, key, schema, ... |

## Connected Communities

- **market/src +1 dirs · get** (5 cross-edges)
- **render-html/src · get** (4 cross-edges)
- **. +10 dirs · getPrototypeOf** (4 cross-edges)
- **poc/spike-real-provider +8 dirs** (2 cross-edges)
- **capabilities/src +8 dirs** (2 cross-edges)
- **driver-model/src · get** (1 cross-edges)
- **render-html/src · _superRefine** (1 cross-edges)
- **market/src · finalizeParams** (1 cross-edges)
- **schedule/src · isTransforming** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-1865")
explore(operation:"context", task:"understand . +10 dirs · defineProperty", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

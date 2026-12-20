---
name: gortex-watcher-src-get-capability-test-group-test
description: "Work in the watcher/src · get · capability.test · group.test area — 404 symbols across 6 files (84% cohesion)"
---

# watcher/src · get · capability.test · group.test

404 symbols | 6 files | 84% cohesion

## When to Use

Use this skill when working on files in:
- `apps/desktop/src-tauri/core/plugins/watcher/src/capability.test.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/group.test.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/group.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/task.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/testing.ts`

## Key Files

| File | Symbols |
|------|---------|
| `apps/desktop/src-tauri/core/plugins/watcher/src/capability.test.ts` | get, roomId |
| `apps/desktop/src-tauri/core/plugins/watcher/src/group.test.ts` | delayMs, timers.set, id, run |
| `apps/desktop/src-tauri/core/plugins/watcher/src/group.ts` | opened, at, group, close, group, ... |
| `apps/desktop/src-tauri/core/plugins/watcher/src/index.ts` | left, answer, roomId, meta, opened, ... |
| `apps/desktop/src-tauri/core/plugins/watcher/src/task.ts` | roomId, bootstrap, key, existing, base, ... |
| `apps/desktop/src-tauri/core/plugins/watcher/src/testing.ts` | report, saveState, context, state, onListsChanged, ... |

## Connected Communities

- **render-json-render/src +17 dirs** (18 cross-edges)
- **watcher/src · startWatcher · diff-pool · group.test (70)** (8 cross-edges)
- **watcher/src +13 dirs** (6 cross-edges)
- **src/shell +6 dirs** (5 cross-edges)
- **capabilities/src +18 dirs** (5 cross-edges)
- **. +10 dirs · defineProperty** (5 cross-edges)
- **watcher/src · catchUp** (3 cross-edges)
- **contracts/src +8 dirs** (3 cross-edges)
- **watcher/src +22 dirs** (3 cross-edges)
- **watcher/src +2 dirs · settleOne · diff** (3 cross-edges)
- **. +9 dirs · splice** (2 cross-edges)
- **watcher/src · watchTools.execute · capability.test · capability (69)** (2 cross-edges)
- **watcher/src · grouping.open · task · testing (10)** (2 cross-edges)
- **watcher/src · picked** (2 cross-edges)
- **. +10 dirs · getPrototypeOf** (2 cross-edges)
- **ink/scripts +5 dirs** (2 cross-edges)
- **render-openui/src +3 dirs** (2 cross-edges)
- **watcher/src · isRecursive** (1 cross-edges)
- **watcher/src · isBackEdge** (1 cross-edges)
- **market/src +7 dirs** (1 cross-edges)
- **capabilities/src +8 dirs** (1 cross-edges)
- **watcher/src · clone** (1 cross-edges)
- **watcher/src · runChecks** (1 cross-edges)
- **src/rooms +9 dirs** (1 cross-edges)
- **watcher/src · ZodType.apply** (1 cross-edges)
- **watcher/src · ruleFor** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-1610")
explore(operation:"context", task:"understand watcher/src · get · capability.test · group.test", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

---
name: gortex-1-dirs-p
description: "Work in the . +1 dirs · $P area — 639 symbols across 2 files (68% cohesion)"
---

# . +1 dirs · $P

639 symbols | 2 files | 68% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | filter |
| `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts` | ZT.uuidv6, m_, LA, e, bW, ... |

## Entry Points

- `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts::S_L14303`
- `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts::additionalDirectoryConfigRoots@29356`
- `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts::$P`
- `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts::f_L29759`

## Connected Communities

- **poc/spike-real-provider +5 dirs** (118 cross-edges)
- **render-json-render/src +20 dirs** (24 cross-edges)
- **watcher/src +22 dirs** (8 cross-edges)
- **driver-claude/src · drainSync** (4 cross-edges)
- **src/shell +6 dirs** (4 cross-edges)
- **. +1 dirs · test** (4 cross-edges)
- **driver-claude/src · lc** (3 cross-edges)
- **contracts/src +12 dirs · startsWith** (2 cross-edges)
- **src/shell +11 dirs** (2 cross-edges)
- **. +1 dirs · DV** (1 cross-edges)
- **driver-claude/src · TE.read** (1 cross-edges)
- **driver-claude/src · request** (1 cross-edges)
- **. +10 dirs · freeze** (1 cross-edges)
- **. +5 dirs · padStart** (1 cross-edges)
- **driver-claude/src · bk** (1 cross-edges)
- **driver-claude/src · Eg** (1 cross-edges)
- **driver-claude/src · initialize** (1 cross-edges)
- **driver-claude/src · i6e** (1 cross-edges)
- **driver-claude/src · Vj** (1 cross-edges)
- **driver-claude/src · now** (1 cross-edges)
- **. +11 dirs · charCodeAt** (1 cross-edges)
- **driver-claude/src · IF** (1 cross-edges)
- **driver-claude/src · FU** (1 cross-edges)
- **driver-claude/src · emit** (1 cross-edges)
- **. +9 dirs · splice** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-549")
explore(operation:"context", task:"understand . +1 dirs · $P", format:"gcx")
relations(operation:"usages", target:{symbol:"apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts::S_L14303"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

---
name: gortex-capabilities-src-2-dirs-authinternal
description: "Work in the capabilities/src +2 dirs · authInternal area — 260 symbols across 3 files (85% cohesion)"
---

# capabilities/src +2 dirs · authInternal

260 symbols | 3 files | 85% cohesion

## When to Use

Use this skill when working on files in:
- `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts`
- `packages/engine-pi/src/transactions.ts`
- `packages/ui/src/theme.ts`

## Key Files

| File | Symbols |
|------|---------|
| `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts` | _url, messages, redirectTarget, contentType, isHttpsUrl, ... |
| `packages/engine-pi/src/transactions.ts` | value, json |
| `packages/ui/src/theme.ts` | tokens |

## Connected Communities

- **capabilities/src +5 dirs** (15 cross-edges)
- **capabilities/src · canvasCreate.execute · index** (7 cross-edges)
- **. +11 dirs · endsWith** (4 cross-edges)
- **watcher/src +22 dirs** (4 cross-edges)
- **render-json-render/src +17 dirs** (4 cross-edges)
- **contracts/src +8 dirs** (3 cross-edges)
- **capabilities/src · extractWWWAuthenticateParams** (2 cross-edges)
- **capabilities/src · fetchToken** (2 cross-edges)
- **src/shell +6 dirs** (2 cross-edges)
- **engine-pi/src +1 dirs · writeDocuments** (1 cross-edges)
- **capabilities/src · isTransforming** (1 cross-edges)
- **capabilities/src · processStream** (1 cross-edges)
- **contracts/src +11 dirs** (1 cross-edges)
- **capabilities/src · normalizeParams** (1 cross-edges)
- **src/shell +11 dirs** (1 cross-edges)
- **watcher/src +13 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-275")
explore(operation:"context", task:"understand capabilities/src +2 dirs · authInternal", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

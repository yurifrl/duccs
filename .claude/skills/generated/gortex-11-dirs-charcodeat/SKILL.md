---
name: gortex-11-dirs-charcodeat
description: "Work in the . +11 dirs · charCodeAt area — 272 symbols across 12 files (80% cohesion)"
---

# . +11 dirs · charCodeAt

272 symbols | 12 files | 80% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/iso-kit.ts`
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
| `` | fromCharCode, charCodeAt |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/iso-kit.ts` | hashOf, hash, index, text |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts` | searchIndex, input, start, encodeComponent, code, ... |
| `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts` | n, e, $Y, iie, e, ... |
| `apps/desktop/src-tauri/core/plugins/driver-model/src/index.ts` | codePointLength, i, units, str, count |
| `apps/desktop/src-tauri/core/plugins/market/src/index.ts` | units, codePointLength, str, i, count |
| `apps/desktop/src-tauri/core/plugins/render-html/src/index.ts` | count, i, codePointLength, str, units |
| `apps/desktop/src-tauri/core/plugins/render-json-render/src/index.ts` | i, count, codePointLength, units, str |
| `apps/desktop/src-tauri/core/plugins/render-openui/src/index.ts` | count, i, units, str, codePointLength |
| `apps/desktop/src-tauri/core/plugins/schedule/src/index.ts` | codePointLength, units, count, str, i |
| `apps/desktop/src-tauri/core/plugins/watcher/src/index.ts` | units, count, str, i, codePointLength |
| `apps/desktop/src-tauri/core/plugins/web-host/src/index.ts` | codePointLength, count, str, units, i |

## Connected Communities

- **watcher/src +22 dirs** (25 cross-edges)
- **contracts/src +8 dirs** (4 cross-edges)
- **capabilities/src · onError** (3 cross-edges)
- **contracts/src +12 dirs · startsWith** (2 cross-edges)
- **src/shell +11 dirs** (1 cross-edges)
- **poc/spike-real-provider +8 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-1870")
explore(operation:"context", task:"understand . +11 dirs · charCodeAt", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

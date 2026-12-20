---
name: gortex-capabilities-src-4-dirs-request
description: "Work in the capabilities/src +4 dirs · request area — 816 symbols across 6 files (80% cohesion)"
---

# capabilities/src +4 dirs · request

816 symbols | 6 files | 80% cohesion

## When to Use

Use this skill when working on files in:
- `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/mcp/client.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/test-support.ts`
- `apps/web/src/App.tsx`
- `plugins/capabilities/src/mcp/client.ts`
- `plugins/driver-acp/src/fixture-agent.ts`

## Key Files

| File | Symbols |
|------|---------|
| `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts` | request, failAction, resultSchema, _onmessage, message, ... |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/mcp/client.ts` | block, tool, client, text, result, ... |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/test-support.ts` | value, port.set, key |
| `apps/web/src/App.tsx` | query, searchRegistry, replied |
| `plugins/capabilities/src/mcp/client.ts` | call, block, client, names, textOf, ... |
| `plugins/driver-acp/src/fixture-agent.ts` | client, callFirstTool, url, answer, log, ... |

## Connected Communities

- **render-json-render/src +20 dirs** (17 cross-edges)
- **capabilities/src · canvasCreate.execute · index** (7 cross-edges)
- **capabilities/src · if** (5 cross-edges)
- **capabilities/src · isTransforming** (5 cross-edges)
- **watcher/src +22 dirs** (4 cross-edges)
- **src/shell +6 dirs** (4 cross-edges)
- **capabilities/src · getObjectShape** (3 cross-edges)
- **market/src +17 dirs** (3 cross-edges)
- **capabilities/src +2 dirs · call** (3 cross-edges)
- **watcher/src +13 dirs** (2 cross-edges)
- **capabilities/src +2 dirs · authInternal** (2 cross-edges)
- **capabilities/src · read · index** (2 cross-edges)
- **src/lib +3 dirs** (2 cross-edges)
- **contracts/src +11 dirs** (2 cross-edges)
- **capabilities/src · capture · index** (2 cross-edges)
- **capabilities/src +18 dirs** (2 cross-edges)
- **capabilities/src · watched** (2 cross-edges)
- **examples/spot-plate +4 dirs** (1 cross-edges)
- **app/src +2 dirs** (1 cross-edges)
- **contracts/src +12 dirs · startsWith** (1 cross-edges)
- **watcher/src +2 dirs · settleOne · index** (1 cross-edges)
- **. +10 dirs · defineProperty** (1 cross-edges)
- **capabilities/src · get** (1 cross-edges)
- **driver-acp/src · fixtureAgent** (1 cross-edges)
- **capabilities/src · htmlToText** (1 cross-edges)
- **app/src +1 dirs** (1 cross-edges)
- **capabilities/src · flattenRef** (1 cross-edges)
- **capabilities/src · isexe** (1 cross-edges)
- **capabilities/src · searchFiles.execute** (1 cross-edges)
- **capabilities/src · generateFastpass** (1 cross-edges)
- **capabilities/src · list · test-support (8) #1** (1 cross-edges)
- **. +1 dirs · append** (1 cross-edges)
- **capabilities/src · pkceChallenge** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-218")
explore(operation:"context", task:"understand capabilities/src +4 dirs · request", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

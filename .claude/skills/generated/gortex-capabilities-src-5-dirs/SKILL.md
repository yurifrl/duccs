---
name: gortex-capabilities-src-5-dirs
description: "Work in the capabilities/src +5 dirs area — 846 symbols across 10 files (80% cohesion)"
---

# capabilities/src +5 dirs

846 symbols | 10 files | 80% cohesion

## When to Use

Use this skill when working on files in:
- `.agents/plans/duck-inbox/poc/spike-acp/mcp-server.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/mcp/client.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/mcp/fixture-server.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/mcp/tools.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/output.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/test-support.ts`
- `apps/web/src/App.tsx`
- `plugins/capabilities/src/mcp/client.ts`
- `plugins/driver-acp/src/fixture-agent.ts`

## Key Files

| File | Symbols |
|------|---------|
| `.agents/plans/duck-inbox/poc/spike-acp/mcp-server.ts` | buildServer, server |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts` | links, fetcher, clientId, handler, toolName, ... |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/mcp/client.ts` | config, close, tool, client, call, ... |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/mcp/fixture-server.ts` | server, fixtureServer |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/mcp/tools.ts` | _args, callTool.execute, ctx, listed, error, ... |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/output.ts` | cut, text, bytes, maxBytes, bounded |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/test-support.ts` | key, port.set, value |
| `apps/web/src/App.tsx` | searchRegistry, replied, query |
| `plugins/capabilities/src/mcp/client.ts` | call, names, text, tool, listed, ... |
| `plugins/driver-acp/src/fixture-agent.ts` | first, callFirstTool, url, client, log, ... |

## Connected Communities

- **render-json-render/src +17 dirs** (10 cross-edges)
- **contracts/src +8 dirs** (8 cross-edges)
- **capabilities/src · canvasCreate.execute · index** (6 cross-edges)
- **capabilities/src · isTransforming** (5 cross-edges)
- **capabilities/src · if** (5 cross-edges)
- **src/shell +6 dirs** (4 cross-edges)
- **watcher/src +22 dirs** (4 cross-edges)
- **capabilities/src +2 dirs · call** (3 cross-edges)
- **capabilities/src · getObjectShape** (3 cross-edges)
- **contracts/src +11 dirs** (3 cross-edges)
- **market/src +17 dirs** (3 cross-edges)
- **capabilities/src · watched** (2 cross-edges)
- **capabilities/src · capture · index** (2 cross-edges)
- **watcher/src +13 dirs** (2 cross-edges)
- **capabilities/src +18 dirs** (2 cross-edges)
- **src/mcp** (2 cross-edges)
- **capabilities/src · capture · mounts** (2 cross-edges)
- **examples/spot-plate +4 dirs** (2 cross-edges)
- **capabilities/src +2 dirs · authInternal** (2 cross-edges)
- **capabilities/src · read · index** (2 cross-edges)
- **src/lib +3 dirs** (2 cross-edges)
- **app/src +2 dirs** (1 cross-edges)
- **capabilities/src · get** (1 cross-edges)
- **driver-acp/src · fixtureAgent** (1 cross-edges)
- **capabilities/src · generateFastpass** (1 cross-edges)
- **capabilities/src · list · test-support (8) #2** (1 cross-edges)
- **capabilities/src · searchFiles.execute** (1 cross-edges)
- **contracts/src +12 dirs · startsWith** (1 cross-edges)
- **capabilities/src · isexe** (1 cross-edges)
- **app/src +1 dirs** (1 cross-edges)
- **capabilities/src · pkceChallenge** (1 cross-edges)
- **watcher/src +2 dirs · settleOne · index** (1 cross-edges)
- **. +1 dirs · append** (1 cross-edges)
- **. +10 dirs · defineProperty** (1 cross-edges)
- **capabilities/src · htmlToText** (1 cross-edges)
- **capabilities/src · flattenRef** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-212")
explore(operation:"context", task:"understand capabilities/src +5 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

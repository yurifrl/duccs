---
name: gortex-watcher-src-22-dirs
description: "Work in the watcher/src +22 dirs area — 599 symbols across 33 files (60% cohesion)"
---

# watcher/src +22 dirs

599 symbols | 33 files | 60% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `.agents/plans/duck-inbox/poc/spike-acp/spike.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/drops.ts`
- `.agents/plans/duck-inbox/poc/spike-pi-durable-bun/check3.ts`
- `.agents/plans/duck-inbox/poc/spike-real-provider/check4.ts`
- `.agents/plans/duck-inbox/poc/spike-renderers/scripts/06-props-guard.ts`
- `.agents/plans/duck-inbox/poc/tauri/src/lib/actions.ts`
- `.agents/plans/duck-inbox/poc/tauri/src/lib/html.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/render-openui/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/diff.test.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/edit-card.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/index.ts`
- `apps/desktop/src-tauri/core/plugins/watcher/src/testing.ts`
- `apps/web/src/connection/mock.ts`
- `packages/app/src/e2e.test.ts`
- `packages/contracts/src/catalog.ts`
- `packages/contracts/src/engine.ts`
- `packages/contracts/src/watch-paths.ts`
- `packages/contracts/test/pages.test.ts`
- `packages/core/src/ducks/input.ts`
- `packages/core/src/ducks/resolve.ts`
- `packages/core/src/ducks/skills.ts`
- `packages/core/src/storage/migrations.ts`
- `packages/core/src/testing.ts`
- `packages/engine-pi/src/restart.test.ts`
- `packages/ui/src/blocks/types.ts`
- `packages/ui/src/shell/DuckSheet.test.tsx`
- `plugins/render-openui/src/library.ts`
- `plugins/watcher/src/complete.ts`
- `plugins/watcher/src/edit-card.ts`
- `plugins/watcher/src/testing.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | lastIndexOf, toUpperCase, findIndex, charAt, slice |
| `.agents/plans/duck-inbox/poc/spike-acp/spike.ts` | nl, readable.pull, controller, value, line, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/drops.ts` | tolerance, far, point, index, best, ... |
| `.agents/plans/duck-inbox/poc/spike-pi-durable-bun/check3.ts` | args, echo.execute |
| `.agents/plans/duck-inbox/poc/spike-real-provider/check4.ts` | args, render.execute |
| `.agents/plans/duck-inbox/poc/spike-renderers/scripts/06-props-guard.ts` | e, label, r, report, outcome, ... |
| `.agents/plans/duck-inbox/poc/tauri/src/lib/actions.ts` | addMarket, base, openAgentPage, m, id, ... |
| `.agents/plans/duck-inbox/poc/tauri/src/lib/html.ts` | previewOf, msgs, ch, m, i |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/index.ts` | serialize, left, baseMalformed, introducerMatch, scheme, ... |
| `apps/desktop/src-tauri/core/plugins/driver-claude/src/index.ts` | t, e, VJe, t, o, ... |
| `apps/desktop/src-tauri/core/plugins/render-openui/src/index.ts` | n, i, rawString, isClosed, tokens, ... |
| `apps/desktop/src-tauri/core/plugins/watcher/src/diff.test.ts` | tempDir, dir |
| `apps/desktop/src-tauri/core/plugins/watcher/src/edit-card.ts` | inHunk, EditBlock, patch, hunksFromPatch, DiffHunk, ... |
| `apps/desktop/src-tauri/core/plugins/watcher/src/index.ts` | diff, content, join, hunk, curRange, ... |
| `apps/desktop/src-tauri/core/plugins/watcher/src/testing.ts` | lists |
| `apps/web/src/connection/mock.ts` | magic, path, segments, prefixOf |
| `packages/app/src/e2e.test.ts` | ready, ChildApp, dataDir, Ready, error, ... |
| `packages/contracts/src/catalog.ts` | CatalogBlock |
| `packages/contracts/src/engine.ts` | parts, partsOf, options, entries, boundary, ... |
| `packages/contracts/src/watch-paths.ts` | segments, magic, pattern, entry, entryFolder, ... |
| `packages/contracts/test/pages.test.ts` | label, host |
| `packages/core/src/ducks/input.ts` | extension, languageOf, path, known |
| `packages/core/src/ducks/resolve.ts` | parseConversation, conversationId, at |
| `packages/core/src/ducks/skills.ts` | unquote, trimmed, last, first, value |
| `packages/core/src/storage/migrations.ts` | name, pruneBackups, file, dropped, copies, ... |
| `packages/core/src/testing.ts` | list, options, start, reader.entries, slice, ... |
| `packages/engine-pi/src/restart.test.ts` | line, folder, crashAfterParking, seen, parked, ... |
| `packages/ui/src/blocks/types.ts` | DiffProps, MermaidProps, TableProps, SurfaceRefProps, FileProps, ... |
| `packages/ui/src/shell/DuckSheet.test.tsx` | markup, name, listed, name, at, ... |
| `plugins/render-openui/src/library.ts` | catalogName, built, element, name, child, ... |
| `plugins/watcher/src/complete.ts` | absolute, at, typed, askedOf, prefix, ... |
| `plugins/watcher/src/edit-card.ts` | hunks, patch, hunksFromPatch, EditBlock, inHunk, ... |
| `plugins/watcher/src/testing.ts` | lists |

## Connected Communities

- **contracts/src +12 dirs · startsWith** (13 cross-edges)
- **. +11 dirs · charCodeAt** (12 cross-edges)
- **poc/spike-real-provider +8 dirs** (11 cross-edges)
- **src/shell +11 dirs** (10 cross-edges)
- **render-json-render/src +17 dirs** (9 cross-edges)
- **contracts/src +8 dirs** (8 cross-edges)
- **. +11 dirs · endsWith** (7 cross-edges)
- **contracts/src +11 dirs** (6 cross-edges)
- **. +1 dirs · test** (5 cross-edges)
- **src/shell +3 dirs** (4 cross-edges)
- **capabilities/src · canonicalizeHost** (4 cross-edges)
- **src/lib +3 dirs** (4 cross-edges)
- **capabilities/src · if** (3 cross-edges)
- **capabilities/src · canvasCreate.execute · index** (3 cross-edges)
- **driver-claude/src · $9e** (2 cross-edges)
- **. +1 dirs · kJe** (1 cross-edges)
- **src/lib +6 dirs** (1 cross-edges)
- **. +5 dirs · padStart** (1 cross-edges)
- **. +3 dirs · checkSystemPromptAndModel** (1 cross-edges)
- **. +9 dirs · splice** (1 cross-edges)
- **render-openui/src · langProps · library** (1 cross-edges)
- **src/rooms +9 dirs** (1 cross-edges)
- **render-openui/src · fn** (1 cross-edges)
- **market/src +17 dirs** (1 cross-edges)
- **core/src +5 dirs** (1 cross-edges)
- **watcher/src · get · capability.test · group.test** (1 cross-edges)
- **. +1 dirs · append** (1 cross-edges)
- **driver-claude/src · GJe** (1 cross-edges)
- **. +1 dirs · htmlToText** (1 cross-edges)
- **contracts/src +1 dirs · isFolder** (1 cross-edges)
- **app/src · waitFor** (1 cross-edges)
- **capabilities/src +18 dirs** (1 cross-edges)
- **capabilities/src · wsIsSecure** (1 cross-edges)
- **capabilities/src · hasMalformedComponentPercentEnc…** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-1856")
explore(operation:"context", task:"understand watcher/src +22 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

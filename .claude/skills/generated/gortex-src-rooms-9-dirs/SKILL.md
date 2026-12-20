---
name: gortex-src-rooms-9-dirs
description: "Work in the src/rooms +9 dirs area — 348 symbols across 23 files (83% cohesion)"
---

# src/rooms +9 dirs

348 symbols | 23 files | 83% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/desktop/src-tauri/core/plugins/capabilities/src/ducks/ask-duck.test.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/ducks/list-ducks.test.ts`
- `apps/desktop/src-tauri/core/plugins/capabilities/src/html/testing.ts`
- `packages/contracts/src/documents.ts`
- `packages/contracts/src/message.ts`
- `packages/contracts/src/room.ts`
- `packages/contracts/src/services.ts`
- `packages/contracts/src/surface.ts`
- `packages/core/src/core.test.ts`
- `packages/core/src/core.ts`
- `packages/core/src/ducks/parts.ts`
- `packages/core/src/rooms/log.test.ts`
- `packages/core/src/rooms/log.ts`
- `packages/core/src/rooms/reactions.ts`
- `packages/core/src/rooms/rooms.ts`
- `packages/core/src/rooms/surfaces.ts`
- `packages/core/src/rooms/watch.ts`
- `packages/core/src/storage/documents.ts`
- `packages/core/src/storage/migrations.test.ts`
- `plugins/capabilities/src/ducks/ask-duck.test.ts`
- `plugins/capabilities/src/ducks/list-ducks.test.ts`
- `plugins/capabilities/src/html/testing.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | at, reverse |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/ducks/ask-duck.test.ts` | name, id, spec |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/ducks/list-ducks.test.ts` | spec, id, title, description, name |
| `apps/desktop/src-tauri/core/plugins/capabilities/src/html/testing.ts` | surfaces, core, state, newestOf, pages, ... |
| `packages/contracts/src/documents.ts` | DocumentWrite, RoomLogLast, RoomLogSegmentHeader |
| `packages/contracts/src/message.ts` | roomLast, messages, newest, shown |
| `packages/contracts/src/room.ts` | WatchList, WatchTree, Unread |
| `packages/contracts/src/services.ts` | SurfacePort |
| `packages/contracts/src/surface.ts` | SurfaceWriteInput, StoredSurface |
| `packages/core/src/core.test.ts` | texts, file, parsed, version, buildVersion |
| `packages/core/src/core.ts` | specs, messages, conversationId, pipeline.discards, digestFor, ... |
| `packages/core/src/ducks/parts.ts` | messageText, message |
| `packages/core/src/rooms/log.test.ts` | id, indexOf, kind, stored, documents, ... |
| `packages/core/src/rooms/log.ts` | input, from, RoomLogIndex, documents, writes, ... |
| `packages/core/src/rooms/reactions.ts` | list, limit, roomId, rows |
| `packages/core/src/rooms/rooms.ts` | at, document, roomId, get, RoomStoreOptions, ... |
| `packages/core/src/rooms/surfaces.ts` | stored, at, writes, tab, sourceHash, ... |
| `packages/core/src/rooms/watch.ts` | listener, readTree, listed, entries, paths, ... |
| `packages/core/src/storage/documents.ts` | write, keyOf, commit, error, writes, ... |
| `packages/core/src/storage/migrations.test.ts` | tables, host, rows, version, rows, ... |
| `plugins/capabilities/src/ducks/ask-duck.test.ts` | name, spec, id |
| `plugins/capabilities/src/ducks/list-ducks.test.ts` | id, description, name, title, spec |
| `plugins/capabilities/src/html/testing.ts` | surfaces, versions, newestOf, entries, PAGES_ORIGIN, ... |

## Connected Communities

- **watcher/src +22 dirs** (9 cross-edges)
- **market/src +17 dirs** (6 cross-edges)
- **poc/spike-real-provider +8 dirs** (3 cross-edges)
- **contracts/src +12 dirs · startsWith** (3 cross-edges)
- **src/shell +6 dirs** (2 cross-edges)
- **. +5 dirs · start** (2 cross-edges)
- **capabilities/src +11 dirs** (1 cross-edges)
- **. +9 dirs · splice** (1 cross-edges)
- **src/rooms +1 dirs** (1 cross-edges)
- **core/src +3 dirs** (1 cross-edges)
- **watcher/src +13 dirs** (1 cross-edges)
- **capabilities/src +18 dirs** (1 cross-edges)
- **src/rooms · watchingLine** (1 cross-edges)
- **contracts/src +1 dirs · list · engine** (1 cross-edges)
- **src/rooms · tabOf** (1 cross-edges)
- **contracts · roomLine** (1 cross-edges)
- **contracts/src +8 dirs** (1 cross-edges)
- **capabilities/src · fakeCore** (1 cross-edges)
- **core/src +5 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-2027")
explore(operation:"context", task:"understand src/rooms +9 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._

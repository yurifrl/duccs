# Stage 5 — Resolution

Two reports, 36 findings. Decisions: **35 FIX, 0 DECLINE, 1 DEFER.**

Reports are `stage5_zoom_out.md` (Z) and `stage5_inventive.md` (I).

| Report | # | Severity | Decision | What changed, or why not |
|---|---|---|---|---|
| Z | 1 | Blocker | FIX | The `Engine` port grew `commit(CommitUnit)`; `CommitUnit` is plain data in `contracts`, and `engine-pi` writes it inside `conversation.commit((tx) => …)`. `src/engine/commit.ts` moved to `engine-pi`; core never builds a transaction. |
| Z | 2 | Major | FIX | §12 states the ownership contract explicitly: one connection and one `{ prefix: "pi_" }` handed to the engine, one writer with a second launch refused before the file opens, WAL and `synchronous = NORMAL` left to the adapter, and a fixed startup order (open, core migration, engine schema check, `resume()`). |
| Z | 3 | Major | FIX | §4 gained a causality rule: every wake carries the id of what started it, the count, depth and visited set are kept per causality, and a chain past 32 wakes or depth four — or one revisiting a duck — is refused with a readable line. `ask_duck` is no longer the only cycle refusal. |
| Z | 4 | Major | FIX | Mounts are grants, not one grant: `/skills` comes from having a skill attached, so a duck reads `SKILL.md` without `workspace`, and the sheet offers the shell grant for its scripts. |
| Z | 5 | Major | FIX | The manifest has `view` (its client entry). An installed plugin's view half is built at install with React and `packages/ui` external; the web app dynamic-imports the registry instead of bundling plugin code. |
| Z | 6 | Major | FIX | §8 states the replay environment (recorders for side-effecting tools, real reads, answers from the recording), and §3 makes every capability declare `safe`/`recorded`/`refused`, defaulting to `recorded`. |
| Z | 7 | Major | FIX | Memories are the separate versioned document `duck-memory/<duckId>`, written by `memory` and `website`; the spec stays author-only, so duck writes never enter prompt history or rollback. |
| Z | 8 | Major | FIX | One `Surface` type. A block is a surface with `placement: "inline"`; the difference is placement, not kind. |
| Z | 9 | Major | FIX | `tabs.types` is the only home for the renderer: `canvas` has no config, and `Surface.renderer` is derived at resolve time instead of stored and edited twice. |
| Z | 10 | Major | FIX | `Trigger` and `TriggerKind` are defined next to `DuckSpec`; `caresAbout` is stated as the default routine (a file trigger carrying the duck's own instruction). |
| Z | 11 | Major | FIX | The fourteen `cap-*` packages are now one `plugins/capabilities` package: one manifest, one module per capability, one test file each; the layout tree, stages and inventory follow. |
| Z | 12 | Major | FIX | `diff`, `fast-json-patch` and `sanitize-html` are pinned dependencies with a stated reason; `Bun.cron`, `Bun.markdown`, `Bun.Archive` and `Bun.Worker` replace the hand-written parser and pool; the hook bus is `AsyncSeriesWaterfallHook` plus our deadline and isolation. |
| Z | 13 | Nit | FIX | One `show_html { source: { folder } \| { url } }` tool. `fetch_doc` stays, and the document says in one line why: it is the one path that keeps a page's text to quote instead of framing it. |
| Z | 14 | Nit | FIX | §6 states the renderer lives only in the spec's `tabs.types`; the capability's editable copy is gone. |
| Z | 15 | Nit | FIX | The per-step millisecond column is gone. The table names who acts; the two promises (about a second for the mark, about eight seconds for the first rendered part) are the only contract. |
| Z | 16 | Nit | FIX | The Vercel entry now records the rejection with its reason and says there is no fallback branch, citing §13's spike. |
| Z | 17 | Nit | FIX | `MarketEntry.needs` is gone. Needs come from one place — the source scan — so an entry cannot disagree with itself. |
| Z | 18 | Nit | FIX | §12 snapshots with `VACUUM INTO` into `.rubber-duck/backups/` (three kept) before a migration, then runs the migration in one transaction, so a throw leaves the live file untouched. |
| Z | 19 | Nit | FIX | The `files.search` hook names its caller: the composer's file command, answered by the core with matches from that room's watch list. |
| Z | 20 | Nit | FIX | `Message.source` is deleted. Provenance lives in `refs` (the quoted entities) and in `data-source` (the role a block carries, with url and title). |
| Z | 21 | Nit | FIX | `SaveEntry` carries `surface: Surface` and the `body` already resolved from its hash, so a target keeps the renderer and version instead of guessing from bytes. |
| Z | 22 | Nit | FIX | MCP servers are in the settings document (command, arguments, the `mcp:<server>` capability) and listed on the config page. |
| Z | 23 | Nit | FIX | `tier` is one fact: `featured` requires the `featured` block, and `starterDuck` is skills-only, with the type saying so. |
| Z | 24 | Nit | FIX | The web build ships as the `web-host` plugin's asset and that plugin serves it; core `src/client/web.ts` is gone (only `socket.ts` remains), and a TUI-only build omits the plugin. |
| Z | 25 | Nit | DEFER | The per-file lists are now marked non-binding (package map, dependency rule and contracts are the binding parts), and the decision-encoding files are named. Moving the lists into a separate plan doc is deferred: this task may write only the design and this file. |
| I | 1 | Major | FIX | §12 stores the room log as segments plus an index of segment ids, so an append rewrites one segment instead of the room's whole history; surfaces are per-version structure with bodies by hash. |
| I | 2 | Major | FIX | The promise is restated as about a second after the first save of a group (and eight seconds for the first rendered element, matching the stage check), and step 2 commits the `running` mark before grouping settles, so the worst case no longer waits for the group. |
| I | 3 | Major | FIX | A tool that builds a surface writes intermediate versions in a `running` part as it goes, and the view renders them; the part id is stable and the final commit supersedes it. |
| I | 4 | Major | FIX | The bridge gained a third route: a catalog component's registered handler, or a direct tool invocation the core performs with the duck's grant. A model wakes only when nothing claims the action, and the handler table lives in the duck sheet. |
| I | 5 | Major | FIX | Bodies are content-addressed in a per-room store that versions point at, so an unchanged body is stored once; patches within one turn collapse to one visible version. |
| I | 6 | Major | FIX | §11 keeps the loop for routing: reading and diffing a save group and applying an RFC 6902 patch run in a two-worker `Bun.Worker` pool, and a client patch is computed against the changed segment only. |
| I | 7 | Major | FIX | Publish mints a per-frame nonce and a CSP (`script-src 'self'`, `connect-src 'none'` unless declared); the bridge accepts a message only from that frame's origin and nonce, and the document says plainly that an outside site's page is beyond our control. |
| I | 8 | Major | FIX | No catalog component caps a count any more; density is the view's business (it wraps, scrolls or picks a compact variant), and the prompt merely advises a compact default. |
| I | 9 | Major | FIX | The turn timeout is stated as a timeout for active work; a parked question is not active work, so a park is indefinite and is bounded by nothing but the user's answer. |
| I | 10 | Nit | FIX | Catch-up is one coalesced turn that sees the newest event and a count of the missed ones; priority is stated, no save is replayed individually, and nothing runs while the window is closed. |
| I | 11 | Nit | FIX | Each handler has a deadline; an overrun is detached to the task lane, its decision is dropped as no decision, and the overrun is listed on the config page with its duration. |

# Stage 8/9 — Resolution

Round 3. Ten findings from `stage8_zoom_out.md`, then seven more the two Stage 9 reviewers sent by reply:
`review/stage9_readiness.md` and `review/stage9_codebase.md` were never written, so their findings are
recorded below under the report names "stage9_readiness (from reply)" and "stage9_codebase (from reply)".
The twelve decisions are listed at the end of this file.

Decisions: **17 FIX, 0 DECLINE, 0 DEFER** across the ten Stage 8 findings and the seven the two Stage 9 reviewers sent by reply.

| Report | # | Severity | Decision | What changed, or why not |
|---|---|---|---|---|
| 8 | 1 | Major | FIX | The plugin view half is kept on the option the finding allows: a goal bullet says a code plugin can add a client surface, §2/§6 keep one prebuilt browser ES module loaded by `import()` with no install-time bundling, and Stage 4's end-to-end check renders an installed plugin's tab in a browser. |
| 8 | 2 | Major | FIX | One patch path per body format, stated once in §6: json-render `applySpecPatch` + `parseSpecStreamLine`, OpenUI `mergeStatements`, HTML a new version with no patch, markdown `patch_markdown` writing the text whole. The four-way table is gone. |
| 8 | 3 | Major | FIX | §13 row 1 now says its model calls used a test provider and names the real-gateway row that follows; Stage 0's table carries the same split ("settled by the spike" vs "settled by the provider spike"). |
| 8 | 4 | Major | FIX | §12's lock holds the pid and an instance id and nothing secret; §11 says the token never touches disk — it lives in the core's memory and is handed to a client once, in the handshake. Stage 10 checks that it appears in no file and in no `ps`. |
| 8 | 5 | Major | FIX | §7 states both caveats at their true size: `Function.prototype.toString()` returns Bun's transpiled source (functions, not paths), and Node-only flags are translated (`--version`/`-v`, `--test`, `--check`) or passed through (`-e`, `-p`, `--watch`); any other leading flag is refused with a message and a non-zero exit, so a validator cannot become a runner. §13 and Decisions item 2 now give the same two. |
| 8 | 6 | Major | FIX | §2's registration table lists eleven kinds, each with a one-line type in `packages/contracts` and the plugin id that registers one; `engineAdapters` is deleted from `Plugin` (the engine is the composition root's, §12); a tab type has one road — registered by its plugin, chosen in the duck's `tabs.types`, filled by that plugin's view half. |
| 8 | 7 | Nit | FIX | Decisions' intro now says it records only the choices the document made where `PLAN.md` left room, and that `PLAN.md`'s Decided list stays the full record of the twenty-five. |
| 8 | 8 | Nit | FIX | Three NFR cells corrected: mark latency is measured by Stage 3's check, diff work points at §4 and §11 (the Worker pool), and compatibility points at `engines.bun` with Stage 0 running on 1.4.4. |
| 8 | 9 | Nit | FIX | One record: §13 states it is the record, `docs/unverified-claims.md` holds only raw Stage 0 output, and a settled result changes §13 first. |
| 8 | 10 | Nit | FIX | `CoreServices` carries the plugin's resolved registration ids and its unload handle, never the registrations the module just returned; `plugin.unload` is the hook that uses them. |

## The twelve decisions, and where each landed

1. **Project root** — §1 "One project folder", §7's on-disk paragraph, §12 (`<project>/.rubber-duck/duck.db`),
   `packages/app/src/main.ts` (first argument) and `config.ts`; the app-support location is gone.
2. **Contracts use our types, Zod only** — §5's engine port block (`EngineConfig`, `ConversationId`,
   `SubmissionRef`, `EngineEntry`, `CommitUnit`, `WaitRef`) and `z.toJSONSchema` at registration, checked
   on the installed Zod 4.6.7.
3. **Composition root** — `packages/app` added to the layout, the dependency rule and the file list;
   `engineAdapters` removed from plugin registrations; `CoreServices` written in contracts.
4. **Plugin view modules** — §2, §6, §9 and Stage 4, as row 1 above.
5. **Wire protocol** — §11 "The wire": `packages/contracts/src/wire.ts`, eight client commands, snapshot
   plus batches of `document`/`range` patches, one frame per commit; no engine type appears on it.
6. **Patching** — §6, as row 2 above.
7. **Worker** — the global `Worker` with no `Bun.Worker` (§4, §5, §11), checked on Bun 1.4.4.
8. **Evidence** — §13, as row 3 above.
9. **MCP** — §11 names `@modelcontextprotocol/sdk`, stdio and streamable HTTP, `.rubber-duck/settings.json`
   for the servers, and start-on-first-need / stop-with-the-core lifecycle.
10. **A Checks list per stage** — every stage now has runnable `bun test <path>` commands naming real
    packages and plugin folders plus one end-to-end check with its observable result. No stage 9 report
    existed to fix paths from, so the paths were audited against the package tree here: `packages/plugins/…`
    became `plugins/…`, and every test path is prefixed with `/src`.
11. **Parallel build map** — added after the build order: five waves, the units that build at once in
    each, and the rule that a worker edits only its own unit and may request a contracts change but not
    make one.
12. **Stage 0 table** — now a four-column table whose settled rows name the spike that settled them and
    whose open rows are the five still to run (Tauri frame, browser frame, outside page, featured
    preview, 200-message commit).

| Report | # | Severity | Decision | What changed |
|---|---|---|---|---|
| stage9_readiness (from reply) | R1 | — | FIX | The hook deadline is one number in the NFR table (250 ms) and §2 names the handoff: a detached handler's work becomes a durable engine task and wakes the core with `signal`. |
| stage9_readiness (from reply) | R2 | — | FIX | §9 states that `Preview.path` and `source.path` are each relative to the pinned commit's root, never to each other. |
| stage9_readiness (from reply) | R3 | — | FIX | §2 carries a typed `CoreServices` block, with the type in `contracts/src/host.ts`; no `EngineAdapter` remains, and `packages/app` lists `main.ts`, `compose.ts`, `config.ts`, `lock.ts`. |
| stage9_readiness (from reply) | R4 | — | FIX | Stage 3's end-to-end check is the done criterion whole: mark and edit card within ~1 s, a duck's first rendered part within ~8 s, and the reply lands. |
| stage9_codebase (from reply) | C1 | — | FIX | §5 says `output` and `structuredOutput` are the model's and the program's channels; the part rides the room-log segment written in the same commit as the entry. |
| stage9_codebase (from reply) | C2 | — | FIX | §5 and the `schedule` file list now say `Bun.cron.parse(expression, from)` returns the next due `Date` (checked on 1.4.4); the separate parser is gone. |
| stage9_codebase (from reply) | C3 | — | FIX | `fast-json-patch` is gone; `src/patch.ts` maps onto `applySpecPatch` with no patcher of ours. `Bun.cron`, `Bun.markdown`, `Bun.Archive`, `Bun.TOML`, `Bun.JSONC`, `Bun.serve` and the global `Worker` were re-checked on 1.4.4; the sole `Bun.Worker` mention says there is none. |

Appended after the first pass. `.agents/plans/duck-inbox/review/stage8_9_resolution.md` also records the
closing sweep:

- **(a) Units.** Eighteen units (five `packages/`, eleven `plugins/`, two `apps/`) appear in the layout
  tree and each has a file list; no unit is missing from either, and no `packages/…`, `plugins/…` or
  `apps/…` named in the Technical Plan falls outside them.
- **(b) Hooks.** All twelve rows of the hooks table now name an emitter, and every emitter is a file in a
  listed unit: `rooms/changes.ts`, `client/commands.ts`, `rooms/log.ts`, `ducks/router.ts`,
  `engine/session.ts`, `ducks/prompt.ts`, `ducks/tool-pipeline.ts`, `rooms/surfaces.ts`,
  `packages/app/src/compose.ts`.
- **(c) Stage checks.** Twenty-seven `bun test` paths, all under a listed unit. The sweep caught one wrong
  path (`apps/web/src/messages`, now `apps/web/src/rooms`) and one stage with no runnable unit check
  (Stage 10 now runs `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` for `shell.rs`).

Final line count: **1836**.

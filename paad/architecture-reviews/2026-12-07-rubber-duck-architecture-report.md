# Architecture Report — rubber-duck (ducc)

* **Date:** 2026-12-07
* **Model:** claude-fable-5-2 (orchestrator); specialists and verifier ran as omp sessions on aihub/deepseek-v4.1-flash-1017
* **PAAD version:** 2.0.0
* **Commit:** 086f5e42e07ebb92645820063d41800d68d6cde8, plus about 145 uncommitted changes. The review started at f35dafa98d617a1d1cf081d61b46c5fc9cefae35; another session committed and edited files while it ran.
* **Languages:** TypeScript on Bun 1.4, React (UI), Rust (Tauri desktop shell)
* **Key directories:** `packages/` (contracts, core, engine-pi, app, ui), `plugins/` (11 plugins), `apps/` (web, desktop), `scripts/`
* **Scope:** full repo, excluding `.agents/`, `node_modules/`, `.hallmark/`. Requested focus: duplicated logic, code smells, hardcoded values, things that should be dynamic and are not.

Line numbers were taken during verification and will drift: the working tree was being edited throughout. Locate by symbol name where a line no longer matches.

## Repo Overview

DUCC is a plugin-first agent workbench: a thin core hosts "ducks" (agents) in rooms, plugins register capabilities, drivers, renderers, triggers and tabs, and a React shell talks to the core over one validated wire protocol. It is a Bun workspace monorepo of 18 workspaces, about 360 source files and 38,600 lines. `packages/contracts` holds shared schemas, `packages/core` the host, `packages/engine-pi` the agent engine adapter, `packages/app` the composition root, `packages/ui` the shell components, `apps/web` the browser app, and `apps/desktop` a Tauri wrapper. It runs as one process with one SQLite database, so the distributed-system categories do not apply.

## Strengths

### [S-1] Acyclic, down-only package graph
- **Category:** S1 Clear modular boundaries, S4 Dependency direction is stable
- **Impact:** High
- **Explanation:** `packages/contracts` imports nothing internal, and no web or plugin file imports core, app or engine-pi. The only upward edge is the composition root naming the concrete web-host plugin.
- **Evidence:** `packages/app/src/compose.ts:11` (`createCore`), excerpt: "import { type Core, createCore, createLogger, type Logger, resolvePaths } from "@duck/core""; `packages/contracts/src` has zero `@duck/*` imports; 225 import statements of `@duck/contracts` repo-wide.
- **Found by:** Coupling & Dependencies, Structure & Boundaries

### [S-2] Plugin registrations are data, with no per-kind switch in the host
- **Category:** S3 Loose coupling, S6 Consistent API contracts
- **Impact:** High
- **Explanation:** Commit, rollback and id reporting all loop over the kind list through one key-field table. No switch over registration kind exists under `core/plugins`.
- **Evidence:** `packages/core/src/plugins/registrations.ts:144`, excerpt: "for (const kind of PLUGIN_REGISTRATION_KINDS) {"; `packages/core/src/plugins/host.ts:170-182` (`tableIds`)
- **Found by:** Coupling & Dependencies

### [S-3] One wire protocol, validated by the same schemas on both ends
- **Category:** S6 Consistent API contracts
- **Impact:** High
- **Explanation:** Server and client both import the frame, command and event schemas from contracts and validate every frame and payload before use.
- **Evidence:** `packages/core/src/client/connection.ts:227`, excerpt: "if (!COMMAND_PAYLOAD_SCHEMAS[command].safeParse(payload).success) {"; `apps/web/src/connection/socket.ts:134-139`; `packages/contracts/src/wire.ts:491-496` (`WireFrameSchema`)
- **Found by:** Coupling & Dependencies, Integration & Data

### [S-4] One SQLite file, one connection, one transaction across core and engine
- **Category:** S12 Resilience patterns, S13 Domain modeling strength
- **Impact:** High
- **Explanation:** A single connection serialises through a queue and nests depth-counted savepoints, so a core document write and an engine commit land in the same transaction.
- **Evidence:** `packages/engine-pi/src/database.ts:19-26,110-129`, `packages/core/src/storage/documents.ts:108-119`, excerpt: "the engine's tables open on the same connection, so one transaction covers a core table write and an engine commit together."
- **Found by:** Integration & Data

### [S-5] One structured logger with one entry shape
- **Category:** S8 Observability present
- **Impact:** High
- **Explanation:** Level, scope, message, timestamp and optional data, with an injectable sink and clock and a 500-entry ring, used across 9 scopes. The only stray `console.log` is a debug action in `App.tsx`.
- **Evidence:** `packages/core/src/log.ts:10-24,35-40,59-72`, excerpt: "const entry: LogEntry = { level, scope, message, at: now() }"
- **Found by:** Error Handling & Observability

### [S-6] A named error taxonomy whose types carry their data
- **Category:** S7 Robust error handling
- **Impact:** High
- **Explanation:** Typed errors carry what was found and what was expected, and are logged where they are understood.
- **Evidence:** `packages/core/src/storage/migrations.ts:134,178` (`SchemaVersionError`), `packages/core/src/storage/lock.ts:15` (`StorageLockError`), `packages/core/src/client/commands.ts:13,24`, excerpt: "if (from > target) throw new SchemaVersionError(from, target)"
- **Found by:** Error Handling & Observability

### [S-7] Plugin load failures are staged, rolled back and collected
- **Category:** S7 Robust error handling
- **Impact:** High
- **Explanation:** A failure is tagged with its stage (manifest, module, registrations), its partial registrations are released, and the result is reported per plugin instead of thrown.
- **Evidence:** `packages/core/src/plugins/host.ts:82-85,323,330,452-464` (`LoadReport`, `load`), excerpt: "return { failure: { dir, origin, pluginId, stage: "registrations", reason: refusal } }"
- **Found by:** Error Handling & Observability

### [S-8] The capabilities plugin entry as the boundary model
- **Category:** S2 High cohesion
- **Impact:** Medium
- **Explanation:** 76 lines: imports, a built-in list, a builder that adds canvas over the host's renderers, and a `register` that returns registrations as data only.
- **Evidence:** `plugins/capabilities/src/index.ts:24` (`BUILT_IN`), `:45` (`capabilitiesFor`), `:69-76` (`register`), excerpt: "const BUILT_IN: Capability[] = ["
- **Found by:** Structure & Boundaries

### [S-9] `ducks/system.ts` is the single owner of system-duck rules
- **Category:** S13 Domain modeling strength
- **Impact:** Medium
- **Explanation:** 98 lines whose module comment states the rules, with join, joinAll, refuseRemoval and settle as the only core implementation.
- **Evidence:** `packages/core/src/ducks/system.ts:40` (`openSystemDucks`), excerpt: "export function openSystemDucks(options: SystemDucksOptions): SystemDucks {"
- **Found by:** Structure & Boundaries

### [S-10] The turn pipeline is decomposed into named steps
- **Category:** S2 High cohesion
- **Impact:** Medium
- **Explanation:** The 353-line session factory is split into twelve named single-purpose steps and returns only `{ run, open }`.
- **Evidence:** `packages/core/src/ducks/session.ts:117-469` (`createDuckSession`), excerpt: "export function createDuckSession(options: SessionOptions): DuckSession {"
- **Found by:** Structure & Boundaries

### [S-11] Dependencies are pinned exactly across 18 workspaces
- **Category:** S5 Dependency management hygiene
- **Impact:** Medium
- **Explanation:** Every runtime dependency uses an exact version, one lockfile is committed, and zod is the same version in every package that imports it. The single range specifier is the desktop build CLI.
- **Evidence:** `package.json:5-10`, excerpt: ""packageManager": "bun@1.4.4","; `apps/desktop/package.json:13`, excerpt: ""@tauri-apps/cli": "^2.9.0""
- **Found by:** Coupling & Dependencies, Security & Code Quality

### [S-12] Plugin suites run against a fake core with no host, socket or database
- **Category:** S11 Testability & coverage
- **Impact:** Medium
- **Explanation:** Fake engine and services let plugin tests run in isolation, and contracts asserts the renderer-to-tab map.
- **Evidence:** `packages/core/src/testing.ts:100` (`fakeEngine`), `:365` (`fakeServices`); `plugins/capabilities/src/test-support.ts:224`, excerpt: "export function fakeCore(seed: DocumentWrite[] = [], options: FakeCoreOptions = {}): FakeCore {"
- **Found by:** Coupling & Dependencies

### [S-13] One documented limits file, imported by its consumers
- **Category:** S9 Configuration discipline
- **Impact:** Medium
- **Explanation:** `limits.ts` holds 38 constants, each with a rationale; 31 are imported by product code rather than restated. The exceptions are in F12.
- **Evidence:** `plugins/watcher/src/group.ts:1`, excerpt: "import { SAVE_GROUP_CEILING_MS, SAVE_GROUP_QUIET_MS } from "@duck/contracts""; `plugins/web-host/src/server.ts:17-18`
- **Found by:** Error Handling & Observability

### [S-14] File-system-dependent contract code is quarantined behind a subpath export
- **Category:** S9 Configuration discipline
- **Impact:** Medium
- **Explanation:** `watch-paths.ts` is the only contracts module importing `node:fs`; it is absent from the barrel and reached through its own subpath, so the browser bundle never pulls it in.
- **Evidence:** `packages/contracts/package.json:8`, excerpt: ""./watch-paths": "./src/watch-paths.ts""; `packages/contracts/src/index.ts:17`
- **Found by:** Error Handling & Observability

### [S-15] A behavioural test suite, with an end-to-end file that spawns the real app
- **Category:** S11 Testability & coverage
- **Impact:** Medium
- **Explanation:** About 696 tests in 86 files, organized per module; the end-to-end file starts the app in a child process and restarts it to assert persistence.
- **Evidence:** `packages/app/src/e2e.test.ts:53,231,340` (`spawnApp`), excerpt: "async function spawnApp(project: string): Promise<ChildApp> {"
- **Found by:** Security & Code Quality

5 security finding(s) written to paad/security/agentic-architecture-2026-12-07-rubber-duck.md

## Flaws/Risks

The 55 verified flaws that belong in this report are grouped into 25 entries; each entry lists every place it was confirmed.

### [F1] `core.ts` `assemble` is an 817-line function holding the whole core
- **Category:** 2 God object
- **Impact:** High
- **Explanation:** `createCore` is a 24-line shell around `assemble`, which holds 21 collaborators, 14 nested functions and 28 command handlers in one closure.
- **Evidence:** `packages/core/src/core.ts:187-1003` (`assemble`), `:618-918` (`registerCommands`), excerpt: "async function assemble(held: StorageLock): Promise<Core> {"
- **Found by:** Structure & Boundaries, Coupling & Dependencies

### [F2] Two UI files each own several unrelated jobs
- **Category:** 2 God object, 11 Low cohesion
- **Impact:** High
- **Explanation:** `DuckSheet.tsx` (1,276 lines) holds nine form sections, eight local widgets, the draft model and the trigger and glob vocabularies. `App.tsx` (1,136 lines) keeps 25 `useState` cells covering rail, room, tab, composer, dock, search, thread, sheet, market, settings and read cursors.
- **Evidence:** `packages/ui/src/shell/DuckSheet.tsx:552-1276` (`DuckSheet`), excerpt: "export function DuckSheet({"; `apps/web/src/App.tsx:305-1136` (`App`), state at `:311-338`, excerpt: "export function App() {"
- **Found by:** Structure & Boundaries

### [F3] The web mock, the web fixture and the test doubles re-implement the core by hand
- **Category:** 9 Shotgun surgery, 11 Low cohesion
- **Impact:** High
- **Explanation:** `mock.ts` (644 lines) builds system-duck joins, unread marks, document versions, patches and save-origin rules itself; `fixture.ts` (1,247 lines) hand-copies 15 capability rows and the tab types. They have already drifted: the fixture titles the markdown tab "markdown" where the plugin says "Notes", `canvas.html` is absent, and the mock's segment and watch schemas accept an empty `roomId` where the contract requires `min(1)`. Separately, seven independent in-memory implementations of the core ports exist for tests.
- **Evidence:** `apps/web/src/connection/mock.ts:160-181` (`withSystemDucks`), `:59-66` (`SegmentBodySchema`, `WatchBodySchema`), `:371-394`, `:449-488`, excerpt: "const withSystemDucks = (room: Room): { room: Room; writes: Held[] } => {"; `apps/web/src/connection/fixture.ts:1217-1247` (`MOCK_CAPABILITIES`, `MOCK_TAB_TYPES`); `packages/core/src/testing.ts:365` (`fakeServices`), `plugins/capabilities/src/test-support.ts:224` (`fakeCore`), `plugins/capabilities/src/html/testing.ts:73` (`fakePageCore`), `plugins/market/src/testing.ts`, `plugins/watcher/src/testing.ts`, `plugins/driver-model/src/index.test.ts:39`
- **Found by:** Structure & Boundaries, Integration & Data, Security & Code Quality, Coupling & Dependencies

### [F4] Trigger kinds are a hand-written list in three places while the registry for them is never read
- **Category:** 6 Leaky abstractions, 10 Feature envy
- **Impact:** High
- **Explanation:** The contract defines `TriggerKind` with `describe` and `validate`, and the host records registered kinds, but nothing resolves a kind from that table and `describe`/`validate` have no caller outside the schedule plugin's own tests. The sheet, the router and the input builder each branch on the same four literal strings.
- **Evidence:** `packages/ui/src/shell/DuckSheet.tsx:79`, excerpt: "const TRIGGER_KINDS = ["file", "schedule", "comment", "message"] as const", also `:85`, `:160-173`, `:480`; `packages/core/src/ducks/router.ts:88-110,133-145`, excerpt: "switch (event.kind) {"; `packages/core/src/ducks/input.ts:35-51`; `packages/contracts/src/plugin.ts:200-206` (`TriggerKind`), excerpt: "describe(config: unknown): string"; `packages/core/src/plugins/host.ts:176`
- **Found by:** Structure & Boundaries, Coupling & Dependencies

### [F5] Renderer names, drawable components and tab ids are closed lists in contracts
- **Category:** 3 Tight coupling, 6 Leaky abstractions
- **Impact:** High
- **Explanation:** Renderers are plugins, but their identity is a contract enum, so a new renderer or a new drawable component cannot be registered without editing contracts and `packages/ui/src/blocks`. Tab ids are derived from a contract map and declared by the canvas capability rather than by the renderer plugins that own them; `html` is spelled as a literal beside the contract's constant. The client stores `header.renderers` and never reads it.
- **Evidence:** `packages/contracts/src/surface.ts:8`, excerpt: "export const SURFACE_RENDERERS = ["json-render", "openui", "html", "markdown"] as const", also `:240-254` (`TAB_TYPE_OF_RENDERER`, `tabTypeOf`); `packages/contracts/src/plugin.ts:166`, excerpt: "renderer: SurfaceRenderer"; `packages/contracts/src/catalog.ts:240-273` (`CATALOG_COMPONENT_NAMES`); `plugins/capabilities/src/canvas/index.ts:29`, excerpt: "tabTypes: [tabTypeOf("json-render"), tabTypeOf("openui")],"; `plugins/capabilities/src/index.ts:63`; `apps/web/src/state/store.ts:65,92,113`
- **Found by:** Coupling & Dependencies

### [F6] The web app draws its own files page ahead of the plugin-view lookup
- **Category:** 3 Tight coupling, 13 Inconsistent boundaries
- **Impact:** High
- **Explanation:** The watcher plugin registers the `files` tab type and ships `dist/files-tab.js`, but the app's own `files` branch renders before the plugin-view lookup, so the shipped view is unreachable. Two more places in the app test `type === "files"` directly.
- **Evidence:** `apps/web/src/App.tsx:1047`, excerpt: ") : activeTab?.type === "files" ? ("; `:1086`, excerpt: "const pluginView = views.find((v) => v.tabTypes.includes(activeTab.type))"; also `:745`, `:777`; `plugins/watcher/src/index.ts:24`, excerpt: "tabTypes: [{ id: FILES_TAB_TYPE, title: "files" }],"
- **Found by:** Coupling & Dependencies

### [F7] Published service ports and commands that throw or do nothing
- **Category:** 31 Dead code, 10 Feature envy
- **Impact:** High
- **Explanation:** `save.run` is a fixed throw, yet both save buttons in the web app and the capability save tool call it. `skills.installed` returns `[]` although a reader exists in `ducks/skills.ts`. `registerMarketCommands` is exported and has no caller, so `market.list`, `market.inspect`, `duck.export`, `duck.import`, `skill.create` and `skill.list` fall into the placeholder loop that answers "is not ready", and `market.install` throws after listing sources.
- **Evidence:** `packages/core/src/core.ts:320`, excerpt: "throw new CommandUnavailableError("save.run is not implemented")"; `:944`, excerpt: "throw new CommandUnavailableError(`"${name}" is not ready`)"; `plugins/market/src/commands.ts:24` (`registerMarketCommands`, only occurrence in the repo); `apps/web/src/App.tsx:341-344`; `plugins/capabilities/src/save/tool.ts:35`
- **Found by:** Structure & Boundaries, Security & Code Quality, Integration & Data

### [F8] Settings live in two stores, and a broken settings file resets silently
- **Category:** 17 No clear ownership of data, 20 Weak error handling
- **Impact:** High
- **Explanation:** `settings.set` writes a document into SQLite, and `settings.get` reads it back. Startup and the save-markdown plugin read `<dataDir>/settings.json` instead, which no production code writes; the only writers are two test helpers. A truncated or hand-edited file is turned into defaults with no log line.
- **Evidence:** `packages/core/src/core.ts:865-873` (`settings.set`), excerpt: "await documents.write([{ kind: "settings", id: "settings", body: payload.settings }])"; `packages/app/src/compose.ts:120`, excerpt: "const settings = options.settings ?? readSettings(paths.settingsFile)"; `:47-58` (`readSettings`), excerpt: "return emptySettings()"; `plugins/save-markdown/src/paths.ts:15-16` (`saveFolder`)
- **Found by:** Integration & Data, Error Handling & Observability

### [F9] Plugin state is documented as durable and held in a per-load `Map`
- **Category:** 17 No clear ownership of data
- **Impact:** High
- **Explanation:** The contract describes a JSON key-value store that survives a cold restart. The core allocates a fresh `Map` per plugin load and never touches storage, so the schedule plugin's last-fired stamps, the docs cache and the Claude driver's session-resume key are lost on restart.
- **Evidence:** `packages/core/src/core.ts:372-373` (`stateFor`), excerpt: "const store = new Map<string, unknown>()"; `packages/contracts/src/services.ts:115-122` (`StatePort`); `plugins/schedule/src/task.ts:38`, `plugins/capabilities/src/docs/cache.ts:67-68`, `plugins/driver-claude/src/driver.ts:39,64`
- **Found by:** Integration & Data

### [F10] The engine reader returns one page of 200 entries and its callers treat it as the whole transcript
- **Category:** 24 Inconsistent API contracts, 17 No clear ownership of data
- **Impact:** High
- **Explanation:** The adapter defaults to 200 entries. `lastEntryId` and both session reads pass no limit and have no paging loop, and `partsOf` slices from index -1 when the cursor is not in the page, so a conversation past 200 entries yields every returned entry as the turn's parts. Confirmed by reading; not reproduced with a long conversation.
- **Evidence:** `packages/engine-pi/src/adapter.ts:123`, excerpt: "options?.limit ?? 200,"; `packages/core/src/ducks/session.ts:280,306`, excerpt: "const before = await engine.reader.entries(conversationId)"; `packages/core/src/ducks/ports.ts:148` (`lastEntryId`); `packages/contracts/src/engine.ts:73-89` (`partsOf`)
- **Found by:** Integration & Data

### [F11] The model list is empty, and the gateway host and model ids are compiled in
- **Category:** 28 Magic numbers/strings, 22 Configuration sprawl, 17 No clear ownership of data
- **Impact:** High
- **Explanation:** `models.list` answers from the startup settings snapshot with a literal empty model array; the real `availableModels(catalog)` has no product caller, only a probe script. The model catalog is built from a compiled provider list plus a hardcoded gateway URL and model id, never from `settings.providers`, so the settings sheet's editable base URL and key-variable fields are stored and consumed nowhere.
- **Evidence:** `packages/core/src/core.ts:907`, excerpt: "return { providers: options.settings.providers.map((p) => ({ id: p.id, models: [] })) }"; `packages/engine-pi/src/model.ts:54`, excerpt: "baseUrl: "https://aihub-gateway.fbrai.dev/v1","; `:57`, `:78`, excerpt: "model: "deepseek-v4.1-flash-1017","; `:125` (`availableModels`); `packages/ui/src/shell/SettingsPane.tsx:343-382`
- **Found by:** Integration & Data, Security & Code Quality

### [F12] Tunables live outside `limits.ts`, most per-duck limits do nothing, and the default duck is a UI constant
- **Category:** 22 Configuration sprawl, 25 Business logic in the UI, 28 Magic numbers/strings
- **Impact:** High
- **Explanation:** `limits.ts` states "Nothing in another package re-declares one", but `DRIVE_POLL_MS` 50, `PROVIDER_RETRIES` 2, `PROVIDER_RETRY_PAUSE_MS` 400 and the form `MAX_DEPTH` 3 live in their consumers. Seven of its 38 constants have no product consumer (`DUCK_CALL_TIMEOUT_MS`, `FIRST_PART_TARGET_MS`, `MAX_SEARCH_MATCHES`, `SQLITE_BUSY_TIMEOUT_MS`, `SURFACE_PROGRESS_MIN_CALL_MS`, `CHANGE_RECORDS_PER_ROOM`, `MARK_LATENCY_TARGET_MS`); the effective search cap is the separately declared `MAX_TOOL_SEARCH_MATCHES`. Of a duck's five limits, `budgetUsd`, `compaction` and `duckCallDepth` are read only by the sheet, and `turnTimeoutMs` is enforced only by the Claude driver, so model-driver turns have no deadline. The default duck spec and its limits (`60_000`, budget 1, the compaction thresholds, colour, `**/*`) exist only in the web app.
- **Evidence:** `packages/contracts/src/limits.ts:1-118`, excerpt: "Nothing in another package re-declares one."; `packages/core/src/ducks/session.ts:46-49`; `packages/ui/src/shell/SchemaForm.tsx:53`; `packages/contracts/src/duck.ts:61-70` (`DuckLimitsSchema`); `plugins/driver-claude/src/driver.ts:41,55`, excerpt: "const deadline = setTimeout(() => abort.abort(), input.spec.limits.turnTimeoutMs)"; `packages/core/src/ducks/ports.ts:70`; `apps/web/src/App.tsx:70-94,291-294` (`BLANK`), excerpt: "turnTimeoutMs: 60_000,"
- **Found by:** Error Handling & Observability, Integration & Data, Security & Code Quality
- **Status:** Partially fixed
- **Status reason:** The turn-loop and form-depth constants moved into limits.ts. The seven unused constants, the unenforced duck limits and the default duck in the web app remain.
- **Status date:** 2026-12-08 18:00 UTC
- **Status commit:** e08fe48, 9684fa7 (on main)

### [F13] The turn driver polls storage every 50 ms and decides retries by matching error text
- **Category:** 15 Chatty service calls, 19 Lack of idempotency
- **Impact:** High
- **Explanation:** Each pass of the drive loop calls the engine's `live()`, which opens a conversation watch, reads and stops it, about 20 times a second per running turn. Retryability is parsed from a free-text `detail` string with a status-code regex; a retry re-submits under a new ref with a fixed pause, no jitter and no `Retry-After` handling.
- **Evidence:** `packages/core/src/ducks/session.ts:332-355` (`drive`), excerpt: "await Promise.race([settled, pause(DRIVE_POLL_MS)])"; `packages/engine-pi/src/adapter.ts:138-143`; `packages/core/src/ducks/session.ts:290-301,494-498` (`isPassingProviderError`)
- **Found by:** Integration & Data

### [F14] Blocking and unbounded network calls inside handlers
- **Category:** 16 Synchronous-only integration
- **Impact:** High
- **Explanation:** The market plugin runs `git` clone, checkout and rev-parse through `spawnSync` with no timeout, behind command handlers, so the whole core process blocks on a network operation. In the capabilities plugin one fetch helper sets a timeout and redirect policy while its sibling calls bare `fetch` with neither.
- **Evidence:** `plugins/market/src/cache.ts:175-179` (`run`), excerpt: "const result = spawnSync("git", [...args], {"; `plugins/capabilities/src/docs/cache.ts:52-58` (`fetchHtml`); `plugins/capabilities/src/website/site.ts:13-17` (`fetchText`), excerpt: "globalThis.fetch(url, {"
- **Found by:** Integration & Data
- **Status:** Fixed
- **Status reason:** Market's git calls are non-blocking with a time limit that settles the wait; both page fetchers share one helper with a timeout and redirect policy.
- **Status date:** 2026-12-08 18:00 UTC
- **Status commit:** ec622cc, 4b2d89d, cc41558 (on main)

### [F15] The progress event shape is declared three times, with an unreachable compatibility branch
- **Category:** 24 Inconsistent API contracts
- **Impact:** High
- **Explanation:** The contract requires `slot`; two client-side declarations mark it optional, and a `normalize` function re-maps an older shape keyed by conversation id that the only producer no longer emits.
- **Evidence:** `packages/contracts/src/wire.ts:397-404,428-435`; `apps/web/src/state/live.ts:33-42`; `apps/web/src/connection/socket.ts:88-94,103-118` (`LIVE_PART`, `normalize`), excerpt: "slot: z.number().int().nonnegative().optional(),"; `packages/core/src/ducks/tool-pipeline.ts:163-171`
- **Found by:** Integration & Data
- **Status:** Fixed
- **Status reason:** The web app decodes progress through the contract's payload schema; its own copies and the old-shape branch are removed.
- **Status date:** 2026-12-08 18:00 UTC
- **Status commit:** 4bbced4 (on main)

### [F16] Plugin tasks swallow errors or report them as something else
- **Category:** 20 Weak error handling
- **Impact:** High
- **Explanation:** The schedule task has three catches that discard the error (a failed turn, a lost stamp, a failed hydrate), and `TaskDefinition.start` gives it no report channel, unlike the watcher's `port.report`. The watcher's `snapshot` turns every `stat` error, including permission and descriptor-limit errors, into `exists: false`, which is then recorded as a deletion and wakes the room's ducks.
- **Evidence:** `plugins/schedule/src/task.ts:39-41,219-222,237-241`, excerpt: "// The engine records the failed turn; the timer still owes the next"; `packages/contracts/src/plugin.ts:209-217` (`TaskDefinition`); `plugins/watcher/src/file.ts:34-41` (`snapshot`), excerpt: "return { exists: false, hash: "", size: 0 }"; `plugins/watcher/src/task.ts:214-229`
- **Found by:** Error Handling & Observability
- **Status:** Fixed
- **Status reason:** The watcher reports only a missing file as deleted and routes other errors through port.report. Every plugin now receives a logger scoped to its id, and the schedule task logs its failed turns, refused stamps and failed start-up through it.
- **Status date:** 2026-12-08 18:00 UTC
- **Status commit:** a9f3e77, 7d91189 (on main)

### [F17] What the core knows about a failure does not reach the client, and startup is only partly guarded
- **Category:** 21 No observability plan, 34 Inconsistent error/logging conventions, 12 Hidden side effects
- **Impact:** High
- **Explanation:** The log ring's `entries()` has no non-test consumer and no wire command or event carries a log entry, so log lines exist only on stderr. A failed command is logged with its cause but answered as "`<command>` failed" with a fixed code. In `start`, only `createCore` sits inside the try/catch; listening, writing the launch file and loading plugins are unguarded, and the entry point awaits `start` with no catch.
- **Evidence:** `packages/core/src/log.ts:24`, excerpt: "entries(): LogEntry[]"; `packages/core/src/client/connection.ts:151-155` (`dispatch`), excerpt: "return replyError(frame.id, { code: "failed", message: `${name.data} failed` })"; `packages/app/src/compose.ts:117-166` (`start`), excerpt: "host.listen({ attach: (socket) => running.clients.attach(socket) })"; `packages/app/src/index.ts:10`
- **Found by:** Error Handling & Observability

### [F18] The web app loses or hides errors
- **Category:** 20 Weak error handling
- **Impact:** High
- **Explanation:** The `notice` banner renders only inside the room branch, while it is set from the settings pane and the library path. Renderers, forms and the rail sit outside any error boundary, and `main.tsx` installs no global error hook, so one render throw blanks the window. A `request` settles only on a reply or a socket close, with no timeout. Documents that fail validation are dropped from the store without a log.
- **Evidence:** `apps/web/src/App.tsx:323,871-874` (`notice`), excerpt: "{notice === undefined ? null : ("; `apps/web/src/main.tsx:14-20` (`createRoot`); `packages/ui/src/shell/PluginTab.tsx:81-83` (`ViewBoundary`, the only boundary); `apps/web/src/connection/socket.ts:235-246` (`request`), excerpt: "const waiting = Promise.withResolvers<Reply<K>>()"; `apps/web/src/state/store.ts:136-153` (`bodiesOfIn`), excerpt: "if (parsed.success) bodies.push(parsed.data)"
- **Found by:** Error Handling & Observability
- **Status:** Fixed
- **Status reason:** The notice renders on every screen; an error boundary wraps the app and logs; requests time out; invalid documents and refused frames are logged once.
- **Status date:** 2026-12-08 18:00 UTC
- **Status commit:** 0f376e5, aeea1b7, b457338, 3342c96, 6d5bff3 (on main)

### [F19] The core branches on ids that plugins own
- **Category:** 3 Tight coupling
- **Impact:** Medium
- **Explanation:** `"files.watch"`, `"workspace"` and the `"model"` driver are registered by plugins, and the core's router, resolver and session compare against those literals.
- **Evidence:** `packages/core/src/ducks/router.ts:127`, excerpt: "spec.driver !== "model" && spec.capabilities.some((grant) => grant.id === "files.watch")"; `packages/core/src/ducks/resolve.ts:149`, excerpt: "if (spec.driver === "model") return "model"", also `:167-170`; `packages/core/src/ducks/session.ts:213,375,407`; registered at `plugins/watcher/src/capability.ts:85`, `plugins/capabilities/src/workspace/index.ts:27`, `plugins/driver-model/src/driver.ts:10`
- **Found by:** Coupling & Dependencies

### [F20] UI styling is duplicated: local copies of primitives, unused theme tokens, a stale colour table
- **Category:** 11 Low cohesion, 28 Magic numbers/strings, 9 Shotgun surgery
- **Impact:** Medium
- **Explanation:** `Section` is declared four times, `Chip` three times, and `Field`, `Button` and `Verb` twice each, with differing signatures. The theme builds a token set that nothing references, while the shell carries 233 numeric `fontSize` values, 150 numeric `borderRadius` values and 161 hex literals. The web app keeps its own `TINT_HEX` table whose `arc`, `tra`, `edg` and `wat` values differ from `theme.ts`, so those theme colours resolve to the default tint or to the wrong one.
- **Evidence:** `packages/ui/src/shell/DuckSheet.tsx:179`, `Workshop.tsx:138`, `LibraryPane.tsx:121`, `SettingsPane.tsx:116` (`Section`); `DuckSheet.tsx:283`, `MarketPane.tsx:119`, `SchemaForm.tsx:175` (`Chip`); `packages/ui/src/theme.ts:154-194`, excerpt: "export const tokens = createTokens({"; `apps/web/src/App.tsx:145-154` (`TINT_HEX`), excerpt: "tra: "#8d4a3d"," against `packages/ui/src/theme.ts:25`, excerpt: "tra: "#a2483d","
- **Found by:** Structure & Boundaries, Error Handling & Observability

### [F21] The UI re-derives rules the core owns
- **Category:** 10 Feature envy / anemic domain model, 25 Business logic in the UI
- **Impact:** Medium
- **Explanation:** The sheet's file-type field parses only the shape `**/*.<ext>` and rewrites the pattern list on every keystroke, so patterns the core's matcher accepts, such as multi-extension globs, render empty and are replaced. Unread state has three authorities: core `unread` documents, a web-local `readAt` map that alone decides the dot, and the mock; the core's `markRead` accepts a tab id that the handlers never pass. The default room roster policy sits inline in the `room.create` handler rather than beside its sibling rules.
- **Evidence:** `packages/ui/src/shell/DuckSheet.tsx:206-211` (`fileTypesOf`), `:1116-1122`; `packages/core/src/ducks/router.ts:72`, excerpt: "export function matches(pattern: string, path: string): boolean {"; `apps/web/src/App.tsx:338`, excerpt: "const [readAt, setReadAt] = useState<Record<string, number>>({})"; `packages/core/src/core.ts:619-634` (`room.create`, `room.open`, `room.read`); `packages/core/src/rooms/rooms.ts:57,152-158` (`markRead`)
- **Found by:** Structure & Boundaries

### [F22] Module-level mutable state that outlives its owner
- **Category:** 1 Global mutable state, 12 Hidden side effects
- **Impact:** Medium
- **Explanation:** The MCP client keeps every opened server in a module-level set that `close` never removes from; `stopMcp`, the only drain, is called from one test, so changed grants accumulate live sessions and their child processes. The schedule plugin exports a module-level `lastFired` map keyed without a data-folder scope and cleared only in a test. `Mermaid.tsx` keeps a cached import promise and a shared render counter at module scope.
- **Evidence:** `plugins/capabilities/src/mcp/client.ts:116`, excerpt: "const opened = new Set<McpServer>()", also `:119-123,130-134`; `plugins/schedule/src/task.ts:19`, excerpt: "export const lastFired = new Map<string, number>()"; `packages/ui/src/blocks/Mermaid.tsx:37,56`
- **Found by:** Structure & Boundaries, Error Handling & Observability
- **Status:** Partially fixed
- **Status reason:** MCP servers leave the open set when closed; schedule's module-level map is replaced by one claim map per plugin registration. The MCP set is still module-level and Mermaid.tsx is untouched.
- **Status date:** 2026-12-08 18:00 UTC
- **Status commit:** bd84674, 37dc13e, 62f32ec (on main)

### [F23] Adding one registration kind touches eight places, and plugins see some kinds as registries and others as id lists
- **Category:** 9 Shotgun surgery, 24 Inconsistent API contracts
- **Impact:** Medium
- **Explanation:** A new kind must be added to the kind list, `PluginRegistrations`, `RegistrationTables`, `RegistrationIds`, `KEY_FIELD_BY_KIND`, `createTableSet`, `emptyIds`, `dropTables` and two test fixtures. `CoreServices` exposes lookup registries for renderers and tab types but only string arrays for the rest, so a plugin cannot resolve another plugin's trigger kind or capability config schema in-process, although the browser receives that schema on the wire.
- **Evidence:** `packages/contracts/src/plugin.ts:41-54` (`PLUGIN_REGISTRATION_KINDS`), `:251`, excerpt: "ids: PluginRegistrationIds", `:279`, excerpt: "renderers: Registry<Renderer>"; `packages/core/src/plugins/registrations.ts:27-56,64,79,95,219-223`, excerpt: "const KEY_FIELD_BY_KIND: Record<PluginRegistrationKind, "id" | "name" | "renderer"> = {"
- **Found by:** Coupling & Dependencies

### [F24] The UI is nearly untested and nothing runs the suite automatically
- **Category:** 32 Missing or inadequate test coverage for critical paths
- **Impact:** Medium
- **Explanation:** `packages/ui/src` has 57 files and 3 tests; `apps/web/src` has 13 files and 3 tests; no test renders `SurfaceFrame`, `SettingsPane`, `MarketPane` or `App`. There is no CI configuration. During verification the suite was red in the working tree (672 pass, 22 fail, 1 error; then 663 pass, 16 fail), with the failures in files carrying uncommitted edits by another session plus one end-to-end test that hit its 30 s timeout; no failure sat in untouched committed code.
- **Evidence:** `packages/ui/src/shell/useSurface.test.tsx`, `packages/ui/src/blocks/layout.test.tsx`, `packages/ui/src/blocks/blocks.test.tsx` (the three UI tests); `package.json:20-21`, excerpt: ""test": "bun test","; no `.github/` or other CI file at the repo root
- **Found by:** Security & Code Quality

### [F25] Small dependency and layout slips
- **Category:** 4 High/unstable dependencies, 5 Circular dependencies, 6 Leaky abstractions, 31 Dead code / unused dependencies
- **Impact:** Low
- **Explanation:** Core imports zod at runtime but declares it under `devDependencies`; the app package declares zod and never imports it. Five relative imports in two files cross a package boundary into another package's `src`. The app package imports the pi-ai SDK directly in a test harness and a probe script, beside the engine adapter that is meant to be the one place that knows it. The composition root hardcodes the checkout layout (`apps/web/dist`, `plugins/`). Seventeen contracts modules form one type-only import cycle; the value graph is acyclic and a test asserts that.
- **Evidence:** `packages/core/src/core.ts:3`, excerpt: "import { z } from "zod"", `packages/core/package.json:14-15`; `packages/app/package.json:23-25`; `plugins/capabilities/src/canvas/canvas.test.ts:10`, excerpt: "import { jsonRenderCore } from "../../../render-json-render/src/core""; `packages/app/scripts/probe-models.ts:22,34-36`; `packages/app/src/child.ts:1`; `packages/app/src/compose.ts:38,133,149`, excerpt: "appDist: join(repoRoot(), "apps", "web", "dist"),"; `packages/contracts/test/cycles.test.ts`
- **Found by:** Coupling & Dependencies, Security & Code Quality
- **Status:** Partially fixed
- **Status reason:** zod declared where it is imported; the render plugins and capabilities expose subpath exports and a guard test fails on any relative import that leaves its package, with one dev probe script exempted. The composition root's hardcoded layout, the direct pi-ai imports and the type-only cycle are untouched.
- **Status date:** 2026-12-08 18:00 UTC
- **Status commit:** 878c35d, 28f18f8, fe05c08, 83506ce (on main)

9 security finding(s) written to paad/security/agentic-architecture-2026-12-07-rubber-duck.md

## Coverage Checklist

Statuses count this report's findings only; routed findings are in the security file's checklist.

### Flaw/Risk Types 1–34
| # | Type | Status | Finding |
|---|------|--------|---------|
| 1 | Global mutable state | Observed | #F22 |
| 2 | God object | Observed | #F1, #F2 |
| 3 | Tight coupling | Observed | #F5, #F6, #F19 |
| 4 | High/unstable dependencies | Observed | #F25 |
| 5 | Circular dependencies | Observed | #F25 (type-only) |
| 6 | Leaky abstractions | Observed | #F4, #F5, #F25 |
| 7 | Over-abstraction | Not observed | — |
| 8 | Premature optimization | Not observed | — |
| 9 | Shotgun surgery | Observed | #F3, #F23 |
| 10 | Feature envy / anemic domain model | Observed | #F4, #F21 |
| 11 | Low cohesion | Observed | #F2, #F20 |
| 12 | Hidden side effects | Observed | #F17, #F22 |
| 13 | Inconsistent boundaries | Observed | #F6 |
| 14 | Distributed monolith | Not applicable (one process) | — |
| 15 | Chatty service calls | Observed | #F13 |
| 16 | Synchronous-only integration | Observed | #F14 |
| 17 | No clear ownership of data | Observed | #F8, #F9, #F10, #F11 |
| 18 | Shared database across services | Not applicable (one process, one owner) | — |
| 19 | Lack of idempotency | Observed | #F13 |
| 20 | Weak error handling strategy | Observed | #F8, #F16, #F18 |
| 21 | No observability plan | Observed | #F17 |
| 22 | Configuration sprawl | Observed | #F11, #F12 |
| 23 | Dependency injection misuse | Not observed | — |
| 24 | Inconsistent API contracts | Observed | #F10, #F15, #F23 |
| 25 | Business logic in the UI | Observed | #F12, #F21 |
| 26 | Poor transactional boundaries | Not observed | — |
| 27 | Temporal coupling | Not observed | — |
| 28 | Magic numbers/strings everywhere | Observed | #F11, #F12, #F20 |
| 29 | "Utility" dumping ground | Not observed | — |
| 30 | Security as an afterthought | See security file | see paad/security/ |
| 31 | Dead code / unused dependencies | Observed | #F7, #F25 |
| 32 | Missing or inadequate test coverage for critical paths | Observed | #F24 |
| 33 | Hard-coded credentials or secrets in source | See security file | see paad/security/ |
| 34 | Inconsistent error/logging conventions across services | Observed | #F17 |

### Strength Categories S1–S14
| # | Category | Status | Finding |
|---|----------|--------|---------|
| S1 | Clear modular boundaries | Observed | #S-1 |
| S2 | High cohesion | Observed | #S-8, #S-10 |
| S3 | Loose coupling | Observed | #S-2 |
| S4 | Dependency direction is stable | Observed | #S-1 |
| S5 | Dependency management hygiene | Observed | #S-11 |
| S6 | Consistent API contracts | Observed | #S-2, #S-3 |
| S7 | Robust error handling | Observed | #S-6, #S-7 |
| S8 | Observability present | Observed | #S-5 |
| S9 | Configuration discipline | Observed | #S-13, #S-14 |
| S10 | Security built-in | See security file | see paad/security/ |
| S11 | Testability & coverage | Observed | #S-12, #S-15 |
| S12 | Resilience patterns | Observed | #S-4 |
| S13 | Domain modeling strength | Observed | #S-4, #S-9 |
| S14 | Simple, pragmatic abstractions | Not observed | — |

## Hotspots

Top 3 files/directories to review:
1. `apps/web/src/` — `App.tsx` carries F2, F6, F12, F18, F20 and F21, and `connection/mock.ts` plus `connection/fixture.ts` (1,891 lines together) are a second, drifting implementation of the core (F3).
2. `packages/core/src/core.ts` — the `assemble` closure (F1) is where the inert ports (F7), the in-memory plugin state (F9), the settings write (F8) and the empty model list (F11) all sit.
3. `packages/contracts/src/` (`surface.ts`, `plugin.ts`, `catalog.ts`, `limits.ts`) — the closed lists that keep renderers, drawables, tab ids and trigger kinds from being supplied by plugins (F4, F5, F23), and the limits file whose claim no longer holds (F12). Also the strongest part of the design (S-1, S-3).

## Next Questions

1. Which store is meant to own settings: the SQLite document that `settings.set` writes, or the `settings.json` file that startup and save-markdown read?
2. Is plugin `state` meant to survive a restart, as its contract says, and which of its three current users depend on that?
3. Are renderers, drawable components and trigger kinds meant to be open to third-party plugins, or is the closed contract list intentional for now?
4. Are `mock.ts` and `fixture.ts` meant to stay as a hand-kept second implementation, and who is expected to notice when they drift from the core?
5. Do conversations in practice exceed 200 engine entries, and what does a turn return when one does?

## Analysis Metadata

- **Agents dispatched:** Structure & Boundaries (plus duplicated logic), Coupling & Dependencies (plus closed lists that should be plugin-supplied), Integration & Data, Error Handling & Observability (plus the hardcoded-value sweep), Security & Code Quality, and one Verifier. All ran as omp sessions rather than `paad:paad-analyst` subagents, per this repository's standing instruction.
- **Scope:** about 360 source files under `packages/`, `plugins/`, `apps/`, `scripts/`
- **Raw findings:** 101 (before verification)
- **Verified findings:** 97 (after verification), which merge into 84 distinct entries: 20 strengths and 64 flaws. This report groups its 55 flaws into 25 entries.
- **Filtered out:** 4 (two already fixed by a refactor that landed during the review, one whose behaviour matched its declared contract, one duplicate with a false half)
- **By impact:** flaws 18 high, 6 medium, 1 low; strengths 7 high, 8 medium (this report's findings only; routed findings are excluded)
- **Security:** 14 finding(s) written to paad/security/agentic-architecture-2026-12-07-rubber-duck.md
- **Steering files consulted:** `README.md`, `concepts_brief.md`, `STACK-openbot.md`, `docs/plugin-authoring.md`. No `CLAUDE.md` or `AGENTS.md` in the repo.

# Stage 5 — Zoom Out Review: DESIGN.md

Reviewer persona: Skeptical Architect. Scope: the full design against the Zoom-Out Standard, with
PLAN.md "Requirements" and "Decided" treated as binding. I do not argue against both renderers, the
absence of sandbox/permission machinery, the thin plugin-first core, the full feature, Bun, or
React/Tamagui. Findings are about how the design delivers them.

Verdict up front: the root problem is addressed and the product shape is coherent. The document is
not too weak on context or focus; it is heavy where the goals do not need weight, and it has one
unimplementable seam, one shared-resource contract missing, and a set of duplicated concepts that
will cost more than the features they carry.

---

## 1. Blocker — the atomic commit the design depends on has no path through the `Engine` port

**Where:** §5 "Tool calling", pipeline step 4 (lines 363–364), the engine-findings table (line 378),
the `Engine` interface (lines 386–394), `Tool`/`ToolResult` (lines 340–351), and
`packages/core/src/engine/commit.ts` (line 877).

**What is wrong:** Step 4 says the tool result, the room message part, the surface version and document
writes commit "in one engine transaction", and line 378 says storing the room log as engine documents
"is what makes step 4 atomic". But that transaction only exists inside pi-durable
(`conversation.commit((tx) => …)`), and the design forbids anything outside `packages/engine-pi` from
importing pi-durable. The `Engine` port exposes `configure`, `submit`, `signal`, `watch`, `resume` —
there is no commit or transaction entry point. `ToolResult.part` also is not one of the engine's three
result channels (`output`, `structuredOutput`, `details`), so the part cannot ride the engine's own
result commit. Meanwhile `src/engine/commit.ts` sits in `packages/core`, which cannot reach the engine's
transaction. As written, the central correctness claim of the whole pipeline is unimplementable, and
the file list hides it by putting the commit in the wrong package.

**Fix:** Name the seam. Add to `Engine` (and `contracts`) something like
`commit(unit: CommitUnit): Promise<void>`, where `CommitUnit` lists the entry, message part, surface
version and document writes; implement it in `engine-pi` with `conversation.commit((tx) => …)`. Move
`src/engine/commit.ts` into `engine-pi` (or keep it in core only as a builder of `CommitUnit`). If a
part cannot be written in that callback, say so and replace "atomic" with the reconcile-on-start
path: intent and result are keyed by call id, and startup repairs a part whose call settled but whose
message write did not. Do not leave both readings in the document.

## 2. Major — one SQLite file, two owners, no connection or migration contract

**Where:** §1 Storage row (line 119), §5 (line 396), §12 (lines 628–630, 645–649),
`packages/engine-pi/src/sqlite.ts` (lines 899–901), `packages/core/src/storage/db.ts` (line 880).

**What is wrong:** "One SQLite file, one writer" is false as designed: core opens the file
(`storage/db.ts`, WAL) and engine-pi opens pi-durable storage "on the core's database file". That is
two connections, two schemas, and two migration regimes (core's `migrations.ts`, plus the engine's
own schema versions) over one file. The spike explicitly did not test two writers on one file, and
pi-durable documents "one process writes a storage at a time; there is no cross-process locking".
The design never picks the supported sharing shape, and because of that the room-log-as-engine-documents
choice is the only way it can get atomicity at all.

**Fix:** State one owner. The core creates/opens the single database (an adapter implementing pi-durable's
`exec/run/get/all/transaction/close`), opens pi-durable with `SqliteStorage.open(database, { prefix: "pi_" })`,
sets one `busy_timeout`, and fixes the startup order (core schema migration, then engine open, then
engine migration) with the refusal behavior for each. Replace "one writer" with "one connection" and
cite the prefix option, which is the documented way to keep host tables in the same file.

## 3. Major — the wake graph can loop forever; only `ask_duck` has cycle refusal

**Where:** §4 (lines 312–313, 315–327), §5 (line 378), `src/ducks/router.ts` and `queue.ts` (lines 858–859).

**What is wrong:** `room.message.posted` and `duck.turn.settled` exist explicitly "so a duck can react
to a reaction", and both return ducks to wake. Every wake is a new submission/run, so `limits.maxTurns`
(per run) never fires. Two ducks that both react to messages ping-pong without limit, and every hop
costs model tokens. Cycle refusal and depth exist only for `ask_duck` chains, which are a different
path.

**Fix:** Give every wake a causality id (the change, message or call that started the chain) and apply
one bound per causality: maximum wakes, maximum depth, and a revisit refusal, in the same shape as
`duckCallDepth`. Route all hook-returned wakes through the router so the rule lives in one place and
applies to `duck.wake` additions too.

## 4. Major — an attached skill is unreadable without the `workspace` capability

**Where:** §3 resolve step 4 (lines 273–274), §7 (lines 510–518, 532–536), capability table
(lines 252–254), `cap-workspace` tools (line 1021), `cap-files-read` tools (line 1039).

**What is wrong:** `/skills/<name>` is mounted for every duck with an attached skill, but the only tools
that reach a mount are `workspace`'s list/read/write, and `files.read` is confined to the room's watch
list. §7 nevertheless permits attaching a script-less skill to a duck without `workspace` (only skills
with scripts warn) and says the duck reads `SKILL.md` "with its `read` tool" — a tool that duck does
not have. The skill attaches, the prompt carries a name and a description, and nothing can load it.

**Fix:** In resolve step 4, every duck with attached skills gets a read-only `read`/`list` over
`/skills` (supplied by the driver, or by `files.read` extending to mounts). State that load-on-demand
is unconditional, and keep the `workspace` warning only for skills whose scripts need a shell.

## 5. Major — a third-party plugin's view half cannot reach the browser

**Where:** §2 registrations `renderers` and `tabTypes` (lines 160–161), §6 two halves (lines 454–460),
dependency rule (line 777), `apps/web` dependencies (line 1125), `src/views/registry.ts` (line 1151).

**What is wrong:** The manifest invites any plugin to register renderers and tab types whose view half
is client code, and the dependency rule lets a plugin's view half import `packages/ui`. But the client
bundle statically imports only the bundled view halves, and nothing describes serving, bundling or
loading an installed plugin's TSX at runtime. So "a third party adds a capability by shipping a
plugin" (line 263) is true only for core-side tools; the interface extension promise is hollow.

**Fix:** Say which it is. (a) Bundled-only UI: core plugins may not register renderers or tab types;
delete `packages/ui` from the plugin dependency rule and say third-party plugins are headless. Or
(b) plugin-provided views: at install, build the plugin's client entry with `Bun.build` (React and
`packages/ui` external), serve it from the page server, and have `views/registry.ts` `import()` it at
runtime, with the manifest naming the entry. The second keeps the stated promise; the first is
cheaper. Do not leave the middle.

## 6. Major — replay executes a duck's real tools

**Where:** §8 (lines 549, 553–555), `src/ducks/replay.ts` (line 863), capability list (lines 245–260).

**What is wrong:** Replay runs the same duck in a "scratch conversation" against a recorded change, and
the only stated guard is "posts nothing to the room". A duck with `shell`, `workspace`, `html`
(publish), `save`, `docs` or `mcp` will run commands, write `/work` and `/home`, publish page versions,
write into the user's save folder, and change its own memories during a prompt experiment. Nothing in
§8 or the capability table says replay is side-effect free, and users will reasonably assume it is.

**Fix:** Define replay's environment: a throwaway copy of the duck's mounts, and a tool filter that
excludes `publish_page`, `save_*`, `ask_duck`, MCP and network tools, or replaces them with read-only
stubs that return "not available in replay". State it once in §8 and note the filter in the capability
table so a new capability knows it must declare its replay behavior.

## 7. Major — memories live inside the versioned spec, so duck writes pollute prompt history and rollback

**Where:** §3 Knowledge (line 217), `memory` capability (line 258, lines 1072–1073), `website` writing
memories (lines 250, 1003), §8 History and rollback (line 550).

**What is wrong:** `memories[]` is a field of the versioned `DuckSpec`, and two tools write it: the
duck's own `memory` capability and `website` reading a site's page list. Every memory change therefore
writes a spec version. §8 then promises "every saved version of the spec, with a diff between any two"
and rollback — so the prompt-iteration history fills with memory churn, a memory-only diff is
indistinguishable from an author edit, and rolling back a prompt also rolls back what the duck learned.
Two different concerns (author intent, duck working state) share one document and one history.

**Fix:** Store memories as a separate versioned document keyed by duck id (same store, different kind),
and keep the spec author-only. If they must stay in the spec, record a version author and let the
workshop history filter to author edits, with rollback refusing across duck-written versions.

## 8. Major — blocks and surfaces are described as one thing and modelled as two

**Where:** §6 "An inline block is a surface placed in a message" (lines 425–426) versus the part union
(lines 413–419), `data-surface` (line 418) and the catalog (lines 465–485); §12 room log and surfaces
stored as engine documents (line 635).

**What is wrong:** Blocks (`data-table`, `data-diff`, …) are plain parts with no renderer, version or
owner. Surfaces are versioned engine documents with a renderer, placement and owner, referenced by the
`surface` part. The sentence says a block *is* a surface, which would make every `post_blocks` call
write a surface version and make every block element commentable; nothing else in the design does
that, and the catalog lists `surface` as a component alongside blocks. A reader cannot tell which
model they are building, and the answer changes whether annotations and version history work on
message content.

**Fix:** State the two models plainly: blocks are unversioned inline parts; an inline surface is how a
versioned canvas is shown in a message; comments and annotations address surfaces only. Delete or
rewrite lines 425–426.

## 9. Major — renderer, tab type and the canvas choice are one fact in four places

**Where:** §2 `renderers`/`tabTypes` (lines 160–161), §3 `tabs` (lines 222, 236), §6 `Surface`
(lines 429–437), tab-type table (lines 443–449), `cap-canvas` config (line 248), §6 "renderer is
fixed in the spec" (lines 451–452).

**What is wrong:** A surface carries `renderer`, `placement` and `tabType?`. Renderer plugins register
a renderer and, separately, a tab type with the same name (`canvas.json-render`, `html`). Capability
plugins also register tab types (`markdown`, `files`). The canvas renderer is chosen in the capability
config, and §6 says it is fixed in the spec. Four places encode overlapping facts; `tabType` is
derivable from `renderer` today, and the `files` tab proves a tab is not always a surface at all.

**Fix:** One rule: a tab is either a surface tab (renderer implied — drop `Surface.tabType`) or a
plain plugin view, which is the only thing `tabTypes` registers. Keep the canvas choice in one field
(`tabs.types`), and derive the capability config during resolve.

## 10. Major — `caresAbout` duplicates a file routine, and the trigger contract every plugin needs is undefined

**Where:** §3 spec (lines 220–221, 234–236), §4 (lines 307–308), §2 `triggers` (line 162),
`contracts/src/duck.ts` (line 802).

**What is wrong:** "A file pattern in `caresAbout` matches, or a routine with a save trigger names the
pattern" is the same matching written in two fields. Meanwhile `Trigger` and `TriggerKind` — the shape
routines use, the thing `plugins/schedule` registers, and the contract that lets the core claim it is
trigger-agnostic — are never defined, in a document that defines nine other types. A third party
cannot add a trigger, and a reader cannot tell what the core's router is given.

**Fix:** Make `caresAbout` a routine whose `when` is a file pattern and whose instruction is the duck's
default; one field, same product behavior. Define `Trigger`/`TriggerKind`, or delete the `triggers`
registration and let a plugin wake through `CoreServices`/`duck.wake`, which already exist.

## 11. Major — fourteen separate packages for the app's own built-in capabilities

**Where:** Detailed Implementation plugin list (lines 748–771), capability packages (lines 973–1090).

**What is wrong:** Each bundled capability is its own workspace package with `plugin.json`,
`package.json`, `tsconfig.json`, `index.ts`, `tools.ts` and a test — roughly seven files each, fourteen
times, all loaded by the same host. Nothing about plugin-first requires the app's own built-ins to be
separate packages; a third-party plugin still loads through the host either way. This is the largest
block of mechanical weight in the plan, and every new capability repeats the same three manifests. It
also spreads a single contract (capability tools + prompt section + optional tab) across fourteen
places where it can drift.

**Fix:** One `plugins/capabilities` package with one manifest registering the app's built-ins (or
three, grouped: render, files, meta), each capability in its own module and test file. Keep the
manifest and host rule; drop the package boundary.

## 12. Major — standard algorithms are being written by hand

**Where:** §5 `applyPatch` (lines 381, 947), `plugins/watcher/src/diff.ts` (line 923),
`plugins/schedule/src/parse.ts` (line 938), `src/hooks/bus.ts` (line 853).

**What is wrong:** RFC 6902 application, a hunk differ for files up to 1 MB, a schedule-expression
parser, and a waterfall hook bus are solved and tested problems. `fast-json-patch`, `diff` (jsdiff,
`structuredPatch`), `croner`/`cron-parser` (parsing only — the durable coalescing stays ours), and
`tapable`'s `SyncWaterfallHook` (literally "each receives the draft the previous returned") cover them.
Writing them adds exactly the four places most likely to carry subtle bugs, plus their tests, and
"ours, not the library's" is true only of json-render, not of the ecosystem.

**Fix:** Depend on those libraries and keep only the adapters (spec↔body, engine lines→hunk model).
Name each dependency in the owning plugin's `package.json` and remove the "ours" framing in §5.

## 13. Nit — URL-and-page tools are split across three capabilities

**Where:** §3 capability table (lines 249–255), `cap-html` tools (line 995), `cap-website` tool
(line 1004), `cap-docs` tool (line 1048), `render-html` core half (line 969).

**What is wrong:** `show_page` (a published folder), `show_site_page` (an outside URL) and `fetch_doc`
(a configured address) are three tools, three prompt sections and three configs, while the HTML
renderer's core half already validates "a published-folder or outside-URL body" as one type. The
unseel case needs only "show this page in a frame", wherever the page lives.

**Fix:** One `show_html { source: { folder } | { url } }` tool that the `website` capability configures
with its address. Keep `fetch_doc` only if quoting is a genuinely different output, and say so in one
line.

## 14. Nit — the canvas renderer has two homes

**Where:** §3 capability table (line 248) and `tabs` (lines 222, 236); §6 (lines 451–452).

**What is wrong:** The capability's `config` "picks the renderer", and §6 says the renderer is "fixed
in the spec". Which one resolve reads is unstated, so the same choice can be edited in two places and
disagree silently.

**Fix:** Keep one field and derive the other at resolve time.

## 15. Nit — the per-step millisecond budget table is an unmeasured contract

**Where:** §4 (lines 288–300).

**What is wrong:** Ten invented budgets (250 ms, 300 ms, 100 ms, 50 ms, 20 ms) sit beside the only
numbers that matter, step 10 ("3 s typical, 8 s at the tail") and the end-to-end done criterion. Nobody
will measure the inner steps, they change with the machine, and the table invites arguments about
milliseconds instead of the product promise.

**Fix:** Keep the two end-to-end numbers (mark ≈1 s, first rendered part within a few seconds) and drop
the per-step column, or move it into the watcher plugin's own doc as guidance rather than a contract.

## 16. Nit — the fallback engine is still a live branch

**Where:** §5 (lines 396–397), Alternatives (lines 722–724), Build order (line 1190).

**What is wrong:** The port is justified twice: once on its own (one importer), once as "what the
fallback would also implement". The spike removed the fallback's reason (pi-durable runs on Bun), yet
the build order still says a failed engine check "switches the adapter to the fallback".

**Fix:** Keep the port (it earns its place), delete the fallback branch from the build order, and leave
the Vercel AI SDK in Alternatives as history with no operational meaning.

## 17. Nit — `needs` has two sources of truth

**Where:** §9 `MarketEntry.needs` (line 572), the install scan (lines 534–536),
`market/src/inspect.ts` (line 1100), `market/src/install.ts` (line 1099).

**What is wrong:** The entry declares `needs`, and the installer also scans the source at install. When
they disagree, nothing says which the page shows, which install trusts, or whether install refuses.

**Fix:** The scan is authoritative; the entry's list is an offline display cache. Say install warns on
a mismatch and never blocks (no guardrails).

## 18. Nit — migration copies the database "beside itself"

**Where:** §12 (lines 645–649).

**What is wrong:** With WAL on and the engine sharing the file, copying only `duck.db` can lose
committed WAL content or capture a torn state. And "a migration runs on start" is two migration
systems (core's and the engine's) over one file with no stated order.

**Fix:** Checkpoint and copy the file plus `-wal`/`-shm`, or use `VACUUM INTO` / the SQLite backup API;
state that the copy happens before the engine opens and that core migrations run before the engine's.

## 19. Nit — `files.search` has no stated caller

**Where:** §2 hook table (line 183), §1 "the core does not contain … file watching" (lines 122–124).

**What is wrong:** The hook fires "when the core needs file matches", but the core never reads files;
the only plausible caller is the composer's `/files name` autocomplete, which the design never
connects to this hook. As written, the one hook PLAN names as the example is dead code.

**Fix:** Name the caller — a client command from the composer that the core answers by emitting
`files.search` — or drop the hook and let the composer's autocomplete go through whatever owns the
watch list.

## 20. Nit — provenance is recorded three ways

**Where:** §6 `Message.source` (line 410), `refs` (line 409), the `source` block (line 481).

**What is wrong:** `Message.source` and the `source` block both carry URL and title, and `refs` carries
addresses. A duck choosing how to cite has three doors and the UI has to render two of them.

**Fix:** `data-source` is the rendered citation, `refs` is addressing; delete `Message.source` or
define it as the compact source line under a message that wraps a `source` block.

## 21. Nit — `SaveTarget.save` erases the surface's type

**Where:** §10 (lines 597–606), `save-markdown` (lines 1111–1112).

**What is wrong:** The target receives `body: unknown` and no renderer, placement or version, so the one
bundled target has to guess whether it was handed a json-render spec, OpenUI lines, a folder path or a
part list, and a third-party target has no contract to write against.

**Fix:** Pass `{ surface: Surface } | { message: Message }` from contracts and let the target switch on
`renderer` and `kind`.

## 22. Nit — MCP servers are not in the settings document

**Where:** §11 config page (lines 622–624), `contracts/src/settings.ts` (line 811), `cap-mcp`
(lines 1084–1088).

**What is wrong:** `mcp:<server>` capabilities exist per connected server, but nothing says where the
server list, transport or credentials live; the settings document lists only model keys, default model
and save folders. A capability cannot be configured that has no configuration source.

**Fix:** Add the MCP server list to the settings document and state when connections open and what a
failed server shows on the config page.

## 23. Nit — "featured" means three things, but only one kind can have all three

**Where:** §9 (lines 571–573, 579–581).

**What is wrong:** A featured entry gets rank, a live preview and a starter duck, while `starterDuck` is
marked "skills only", and FEATURES asks for featured ducks too. The meaning of featured changes by
kind without being said.

**Fix:** Define featured per kind (duck: rank + a preview of the duck's tab; skill: all three; plugin:
rank only), making the optional fields explicitly per-kind.

## 24. Nit — the "detached" core hosts one client's build

**Where:** §1 (lines 108–110, 89–90), §11 (lines 614–616), `core/src/client/web.ts` (line 892).

**What is wrong:** The core is the one component that must not know about an interface, yet it owns
serving `apps/web` and its browser handshake. A TUI-only deployment still ships the React bundle in
the core package, which is exactly the coupling the goal rejects.

**Fix:** Keep the socket in core and move static hosting and the browser handshake into a small
bundled plugin (`web-host`), so the web app is another client and "detached" is literally true.

## 25. Nit — the per-file inventory is implementation altitude and will drift

**Where:** Detailed Implementation (lines 730–1186).

**What is wrong:** The lists name helper modules (`src/group.ts`, `src/path.ts`, `bin/node`) at a
level the design cannot keep true, and they restate what the stage checklist already says. They will
be stale before the code exists, and they obscure the eight contracts that do carry decisions.

**Fix:** Keep the package map, the dependency rule and the contracts; move per-file lists to a plan
doc, keeping only files that encode a decision (`engine/commit.ts`, each renderer's two halves, the
page server's path resolution).

---

## Areas with nothing to report

- **Context sufficiency and root-problem focus:** the objective, the motivation and the product position
  are clear, the design attacks the stated root problem (understanding, not answers), and it aligns
  with PLAN.md.
- **Speculative features beyond the fallback (finding 16):** I found none. Routines, replay, the
  reaction record, marketplace sources and save targets are all required by PLAN and each has a
  concrete consumer.
- **Architectural dead-ends:** apart from the client view-half gap (finding 5) and the missing commit
  seam (finding 1), the package graph and the contracts leave room to extend without a rewrite.
- **Pattern consistency and anti-patterns:** no bypass of the host, no hardcoded deployment config, no
  second convention beside an existing one that I could detect.

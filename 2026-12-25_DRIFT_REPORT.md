## docs/designs/agent-coding.md

*   **[High] Missing implementation**: Two simultaneous Files saves can both succeed against the same base.
    *   Design: [docs/designs/agent-coding.md:1074-1093](docs/designs/agent-coding.md#L1074-L1093), [1134-1136](docs/designs/agent-coding.md#L1134-L1136) — Serialize updates by canonical path and file identity, then recheck the original authorization and contents before committing. Exactly one competing update should succeed.
    *   Code: [packages/core/src/operations/workspace.ts:56-63](packages/core/src/operations/workspace.ts#L56-L63) takes a scope snapshot. [packages/core/src/files.ts:55-66](packages/core/src/files.ts#L55-L66) reads, compares and writes in separate awaits without a shared lock or final read. With an unwatched file containing `before`, simultaneous `writeWatchedFile` calls for `first` and `other` with that same expectation both succeeded in 10 of 10 trials. [packages/core/src/files.test.ts:24-40](packages/core/src/files.test.ts#L24-L40) checks sequential edits.
    *   Priority: One window can silently overwrite the other’s edit.
    *   Proposed action: Code change

*   **[High] Unexplained deviation**: Two grant edits can both claim the same saved version.
    *   Design: [docs/designs/agent-coding.md:1065-1072](docs/designs/agent-coding.md#L1065-L1072), [1136-1137](docs/designs/agent-coding.md#L1136-L1137) — Compare the expected document version inside a keyed mutation on save, import and rollback. Preserve the losing draft on conflict.
    *   Code: [packages/contracts/src/operation.ts:290-315](packages/contracts/src/operation.ts#L290-L315) and [packages/contracts/src/market.ts:99-103](packages/contracts/src/market.ts#L99-L103) have no base version for an edit. [packages/core/src/ducks/registry.ts:68-76](packages/core/src/ducks/registry.ts#L68-L76), [101-104](packages/core/src/ducks/registry.ts#L101-L104) calculates the next number before writing. Concurrent Canvas grant edits `red` and `green` from version 1 both returned 2 on the SQLite adapter. After reopening the database only `green` remained at `tutor@2`.
    *   Priority: The first edit can disappear from both the active grant and its version history.
    *   Proposed action: Code change

*   **[High] Unexplained deviation**: Competing room updates can lose a roster change.
    *   Design: [docs/designs/agent-coding.md:1065-1072](docs/designs/agent-coding.md#L1065-L1072), [1097-1098](docs/designs/agent-coding.md#L1097-L1098), [1136](docs/designs/agent-coding.md#L1136) — Perform the latest read, comparison and commit together per room so independent roster and layout edits merge.
    *   Code: [packages/core/src/rooms/rooms.ts:68-77](packages/core/src/rooms/rooms.ts#L68-L77), [115-124](packages/core/src/rooms/rooms.ts#L115-L124) reads and rewrites the whole room. [packages/core/src/storage/documents.ts:52-59](packages/core/src/storage/documents.ts#L52-L59), [109-124](packages/core/src/storage/documents.ts#L109-L124) separates the read from the commit. In a SQLite fixture, concurrent `addDuck` calls for `red` and `green` both succeeded. After restart only `green` was a member.
    *   Priority: A successful change can disappear before another window reads it.
    *   Proposed action: Code change

*   **[High] Unexplained deviation**: Legacy watch rules can remain active on a linked file or pause on a disjoint folder.
    *   Design: [docs/designs/agent-coding.md:156-168](docs/designs/agent-coding.md#L156-L168) — Pause an overlapping `room-watch` rule while its item is linked and leave independent rules active. Saved-file tools must honor the link grant.
    *   Code: [packages/contracts/src/watch-paths.ts:117-144](packages/contracts/src/watch-paths.ts#L117-L144), [247-252](packages/contracts/src/watch-paths.ts#L247-L252) checks the literal entry or a recursive scan’s base. In a direct `overlapsWorkspace` test, `/demo/*.zig` stayed active for linked `/demo/main.zig`, while `/demo/lib-*/**/*.zig` paused for `/demo/app`. [packages/core/src/rooms/watch.ts:230-240](packages/core/src/rooms/watch.ts#L230-L240) filters by that decision. [plugins/capabilities/src/files-read/tools.ts:21-35](plugins/capabilities/src/files-read/tools.ts#L21-L35), [43-52](plugins/capabilities/src/files-read/tools.ts#L43-L52) retains active legacy paths independently of granted roots.
    *   Priority: A matching old rule can still supply a path when the new workspace grant is off, and a disjoint watch can stop delivering changes.
    *   Proposed action: Code change

*   **[High] Unexplained deviation**: A blind duck can receive another duck’s words as its wake instruction.
    *   Design: [docs/designs/agent-coding.md:288-294](docs/designs/agent-coding.md#L288-L294), [957-961](docs/designs/agent-coding.md#L957-L961) — Keep the generic blind wake text, including during fan-out.
    *   Code: [packages/core/src/ducks/router.ts:154-168](packages/core/src/ducks/router.ts#L154-L168) puts the speaker’s words in `input` when both inter-duck wake flags are on. [packages/contracts/src/duck.ts:298-302](packages/contracts/src/duck.ts#L298-L302) does not test blindness. [packages/core/src/core.ts:561-566](packages/core/src/core.ts#L561-L566), [807-810](packages/core/src/core.ts#L807-L810) uses that input ahead of the generic text at [packages/core/src/ducks/input.ts:33-43](packages/core/src/ducks/input.ts#L33-L43). A blind-listener fixture returned a public quote in `input`.
    *   Priority: Blind mode can deliver the speaker’s words on a route where the design promises only a generic notification.
    *   Proposed action: Code change

*   **[High] Unexplained deviation**: The composer clears a draft before the server accepts it.
    *   Design: [docs/designs/agent-coding.md:270-276](docs/designs/agent-coding.md#L270-L276), [927-940](docs/designs/agent-coding.md#L927-L940) — Keep a stable send ID and the submitted draft until acknowledgement, then clear only that version.
    *   Code: [apps/web/src/App.tsx:715-732](apps/web/src/App.tsx#L715-L732) clears text and references before awaiting `message.post`. The failure branch sets a notice without restoring the submitted draft or its retry identity.
    *   Priority: A failed send can cost the user their question and selection.
    *   Proposed action: Code change

*   **[High] Missing implementation**: Manual questions have no separate first-in, first-out queue.
    *   Design: [docs/designs/agent-coding.md:492](docs/designs/agent-coding.md#L492), [951-955](docs/designs/agent-coding.md#L951-L955), [1007-1009](docs/designs/agent-coding.md#L1007-L1009) — Queue up to 16 manual turns per conversation in order, keep routine work separate, and allow one pending suggestion with explicit admission and settlement.
    *   Code: [packages/core/src/ducks/queue.ts:45-52](packages/core/src/ducks/queue.ts#L45-L52), [129-139](packages/core/src/ducks/queue.ts#L129-L139) replaces the pending callback. [packages/core/src/ducks/session.ts:177-195](packages/core/src/ducks/session.ts#L177-L195) reports the displaced turn as interrupted. The slot was designed to combine bursts of file saves at [packages/core/src/ducks/queue.ts:1-5](packages/core/src/ducks/queue.ts#L1-L5). [packages/core/src/ducks/router.test.ts:217-241](packages/core/src/ducks/router.test.ts#L217-L241) expects the middle offer to disappear. With one active turn, offering A then B for the same conversation dropped A and ran B.
    *   Priority: A later question can displace an earlier one without either exceeding the proposed manual limit.
    *   Proposed action: Code change

*   **[High] Missing implementation**: Posting has no durable receipt, log epoch or per-duck outcome.
    *   Design: [docs/designs/agent-coding.md:912](docs/designs/agent-coding.md#L912), [927-949](docs/designs/agent-coding.md#L927-L949), [990-991](docs/designs/agent-coding.md#L990-L991) — Commit the send ID, digest, message, recipients and pending states together, acknowledge independently of turns and reject stale retries after clear.
    *   Code: [packages/contracts/src/operation.ts:186-196](packages/contracts/src/operation.ts#L186-L196) stripped `sendId`, `logEpoch`, `contextId` and `ticket` in a schema check and rejected a receipt result. [packages/core/src/operations/rooms.ts:69-81](packages/core/src/operations/rooms.ts#L69-L81) appends, awaits wakes and returns `null`. [packages/core/src/rooms/log.ts:163-208](packages/core/src/rooms/log.ts#L163-L208), [263-272](packages/core/src/rooms/log.ts#L263-L272) creates a new ID on every append and clears the index without an epoch. [packages/contracts/src/documents.ts:74-79](packages/contracts/src/documents.ts#L74-L79) has no receipt or delivery fields.
    *   Priority: A lost acknowledgement can lead to a second message and wake, with no reliable way to tell whether the first one completed.
    *   Proposed action: Code change

*   **[High] Unexplained deviation**: A duck’s follow-up can leave the thread that woke it.
    *   Design: [docs/designs/agent-coding.md:303-306](docs/designs/agent-coding.md#L303-L306), [1213-1219](docs/designs/agent-coding.md#L1213-L1219) — Validate the root in the current room and epoch and pass the same root through dispatch for every reply.
    *   Code: [packages/core/src/operations/rooms.ts:69-80](packages/core/src/operations/rooms.ts#L69-L80) and [packages/core/src/rooms/log.ts:163-174](packages/core/src/rooms/log.ts#L163-L174) copy an optional string without a root lookup. [packages/core/src/core.ts:589-595](packages/core/src/core.ts#L589-L595) supplies no `threadRoot` to the session. [packages/core/src/ducks/session.ts:479-486](packages/core/src/ducks/session.ts#L479-L486) writes it only when supplied.
    *   Priority: The developer can reply inside a thread and get the duck’s answer on the main timeline.
    *   Proposed action: Code change

*   **[High] Unexplained deviation**: Saving a duck skips unpinned pages and can rename legacy pages of unknown origin.
    *   Design: [docs/designs/agent-coding.md:822-834](docs/designs/agent-coding.md#L822-L834), [843](docs/designs/agent-coding.md#L843), [874-879](docs/designs/agent-coding.md#L874-L879) — Track `producerId` and `titleOrigin` on tabs and surface versions. Retitle only automatic pages on save or rollback, checking the latest version and skipping `pinned === true`.
    *   Code: [packages/contracts/src/room.ts:20-39](packages/contracts/src/room.ts#L20-L39) and [packages/contracts/src/surface.ts:52-71](packages/contracts/src/surface.ts#L52-L71) lack both fields. [packages/core/src/rooms/surfaces.ts:64-74](packages/core/src/rooms/surfaces.ts#L64-L74) sets `pinned: false`. [packages/core/src/operations/ducks.ts:9-20](packages/core/src/operations/ducks.ts#L9-L20), [26-42](packages/core/src/operations/ducks.ts#L26-L42) skips any defined `pinned` and omits retitling on rollback. A three-tab fixture renamed only the legacy tab with no pin field on save and none on rollback.
    *   Priority: The current rule can overwrite a title the user meant to keep while ignoring a new default.
    *   Proposed action: Code change

*   **[High] Unexplained deviation**: Queued work and provider retries can reuse an instruction after access changes.
    *   Design: [docs/designs/agent-coding.md:277-286](docs/designs/agent-coding.md#L277-L286), [957-967](docs/designs/agent-coding.md#L957-L967), [995-1010](docs/designs/agent-coding.md#L995-L1010) — Recheck live membership, winning grants, consent, source identity, link, target and expiry at dequeue, retry, tool use and delivery. Release reads on all exits.
    *   Code: [packages/core/src/core.ts:549-566](packages/core/src/core.ts#L549-L566) builds the instruction with saved context before queueing. [packages/core/src/ducks/session.ts:162-180](packages/core/src/ducks/session.ts#L162-L180), [311-333](packages/core/src/ducks/session.ts#L311-L333), [420-436](packages/core/src/ducks/session.ts#L420-L436) captures the resolved spec and reuses the instruction. [packages/core/src/ducks/tool-pipeline.ts:139-157](packages/core/src/ducks/tool-pipeline.ts#L139-L157), [188-210](packages/core/src/ducks/tool-pipeline.ts#L188-L210) checks tool ownership before execution but has no matching check against a captured grant before delivery.
    *   Priority: A grant or watch changed while a question waits cannot reliably withdraw text already placed in its instruction.
    *   Proposed action: Code change

*   **[High] Unexplained deviation**: The build replaces files in place without a verified release to roll back to.
    *   Design: [docs/designs/agent-coding.md:688-707](docs/designs/agent-coding.md#L688-L707), [717-722](docs/designs/agent-coding.md#L717-L722) — Stage and verify a complete web and desktop release, switch a single pointer atomically and retain the prior release and active generations.
    *   Code: [apps/web/vite.config.ts:28](apps/web/vite.config.ts#L28) empties `dist` and [apps/web/scripts/build-shared.ts:12-14](apps/web/scripts/build-shared.ts#L12-L14), [21-33](apps/web/scripts/build-shared.ts#L21-L33) writes there directly. [scripts/build-core.ts:33-44](scripts/build-core.ts#L33-L44), [63-68](scripts/build-core.ts#L63-L68) clears `DUCK_CORE_OUT` before compilation and before checking the web entry. [plugins/web-host/src/server.ts:236-247](plugins/web-host/src/server.ts#L236-L247) resolves live directories without a release index.
    *   Priority: A failed build or a window still using older asset URLs can be left without a complete app.
    *   Proposed action: Code change

*   **[High] Missing implementation**: Ask in chat copies text without identifying the selected occurrence.
    *   Design: [docs/designs/agent-coding.md:263-276](docs/designs/agent-coding.md#L263-L276), [288-295](docs/designs/agent-coding.md#L288-L295), [1108-1114](docs/designs/agent-coding.md#L1108-L1114) — Pin the input at invocation and preview a removable chip with the revision, range, unsaved state, stop, recipients and independent access. Keep the draft on capture failure.
    *   Code: [apps/web/src/files/FileEditor.tsx:75-82](apps/web/src/files/FileEditor.tsx#L75-L82) passes only `sliceDoc(from, to)`. [apps/web/src/App.tsx:1622-1638](apps/web/src/App.tsx#L1622-L1638) turns that into a path reference and quoted text. [apps/web/src/files/use-files.ts:6-16](apps/web/src/files/use-files.ts#L6-L16) holds no workspace ID, file identity or revision on `BufferState`. [packages/ui/src/shell/Composer.tsx:50-66](packages/ui/src/shell/Composer.tsx#L50-L66), [225-232](packages/ui/src/shell/Composer.tsx#L225-L232) renders ordinary references without a capture or retry state.
    *   Priority: Two identical `len` selections produce indistinguishable questions and the answer can refer to the wrong edit.
    *   Proposed action: Code change

*   **[High] Missing implementation**: The proposed browser IDE has no coding plugin, grant set or panel bundle.
    *   Design: [docs/designs/agent-coding.md:5](docs/designs/agent-coding.md#L5), [120-123](docs/designs/agent-coding.md#L120-L123), [1141-1162](docs/designs/agent-coding.md#L1141-L1162), [1184-1199](docs/designs/agent-coding.md#L1184-L1199) — Ship one plugin with independently assignable `coding.context`, `coding.language`, `coding.build`, `coding.review`, `coding.debug`, `coding.memory` and `coding.heap` grants. Report availability and reasons per action.
    *   Code: The tracked tree has no `plugins/coding/`, including `package.json`, `plugin.json`, `tsconfig.json`, `src/index.ts`, `src/view.tsx`, `src/context.ts`, the context and view tests and `src/views/{Problems,Debug,Memory,Heap}.tsx`. The isolated macOS arm64 build packed 12 plugins without coding. [packages/app/src/manifests.test.ts:176-183](packages/app/src/manifests.test.ts#L176-L183) enumerates only manifests already present.
    *   Priority: No user can select these grants or open Problems, Output, Debug, Memory or Heap through the proposed interface.
    *   Proposed action: Code change

*   **[High] Missing implementation**: Files has no temporary coding attachment to a single linked item.
    *   Design: [docs/designs/agent-coding.md:174-184](docs/designs/agent-coding.md#L174-L184), [768](docs/designs/agent-coding.md#L768), [901-906](docs/designs/agent-coding.md#L901-L906), [1106-1108](docs/designs/agent-coding.md#L1106-L1108) — Choose one workspace and target for a window and room. Check canonical identity, invalidate on unlink or detach, and require a new attachment on relink.
    *   Code: `packages/contracts/src/coding.ts` is absent from the tree and the public exports at [packages/contracts/src/index.ts:11-24](packages/contracts/src/index.ts#L11-L24). [apps/web/src/files/FileExplorer.tsx:125-159](apps/web/src/files/FileExplorer.tsx#L125-L159) offers link and file management without target selection. [packages/contracts/src/plugin.ts:305-307](packages/contracts/src/plugin.ts#L305-L307) exposes only `forDuck` for workspace access. [packages/core/src/workspaces.ts:53-61](packages/core/src/workspaces.ts#L53-L61), [160-169](packages/core/src/workspaces.ts#L160-L169) filters links by grant and unlinks without an attachment lifetime.
    *   Priority: A selected excerpt cannot be scoped independently of general disk access or reliably invalidated when the same folder is relinked.
    *   Proposed action: Code change

*   **[High] Missing implementation**: No immutable project capture ties results to unsaved edits and dependencies.
    *   Design: [docs/designs/agent-coding.md:181-197](docs/designs/agent-coding.md#L181-L197), [263-267](docs/designs/agent-coding.md#L263-L267), [911](docs/designs/agent-coding.md#L911), [1325](docs/designs/agent-coding.md#L1325), [1333](docs/designs/agent-coding.md#L1333) — Combine selected files and inactive unsaved buffers in one bounded read. Hash ordered paths, contents, flags, target, sysroot and provider versions, revalidate disk and revisions, then retry a changed capture once.
    *   Code: [apps/web/src/files/use-files.ts:6-16](apps/web/src/files/use-files.ts#L6-L16), [150-182](apps/web/src/files/use-files.ts#L150-L182) stores a path and editor state and polls only the current visible file. Neither `plugins/coding/src/browser/project.ts` nor its `project.test.ts` exists. No `coding.capture` handler was found.
    *   Priority: An unchanged source tab alone cannot establish whether a result still corresponds to the current header or module.
    *   Proposed action: Code change

*   **[High] Missing implementation**: Authentication supplies no distinct identity for an eligible coding window.
    *   Design: [docs/designs/agent-coding.md:883-899](docs/designs/agent-coding.md#L883-L899), [994](docs/designs/agent-coding.md#L994), [999](docs/designs/agent-coding.md#L999) — Require the exact app Origin, session token and host-issued transport and connection identity for coding. A client-supplied surface cannot qualify.
    *   Code: [plugins/web-host/src/server.ts:327-346](plugins/web-host/src/server.ts#L327-L346) upgrades the socket with empty data and attaches it without an Origin decision. [packages/app/src/pipe.ts:36-44](packages/app/src/pipe.ts#L36-L44) uses the same client attachment API. [packages/core/src/client/connection.ts:194-205](packages/core/src/client/connection.ts#L194-L205) derives `surface` from the auth frame and defaults it to `web`.
    *   Priority: A future operation checking only the existing web surface would have no proof that it came from an eligible window.
    *   Proposed action: Code change

*   **[High] Missing implementation**: The host and client have no versioned protocol for private requests to one window.
    *   Design: [docs/designs/agent-coding.md:319-336](docs/designs/agent-coding.md#L319-L336), [893-899](docs/designs/agent-coding.md#L893-L899), [910-925](docs/designs/agent-coding.md#L910-L925), [1011-1015](docs/designs/agent-coding.md#L1011-L1015) — Carry host identity and scoped `send` through `InvocationContext`. Expose `invoke`, match each read to its owner, evidence, deadline and grants, validate per-action answers and cancel on expiry or disconnect.
    *   Code: A search of apps, packages, plugins and build scripts found no `coding.connect`, `coding.capture`, `coding.answer`, `coding.cancel`, `coding.changed` or `plugin.request`. [packages/contracts/src/operation.ts:91-95](packages/contracts/src/operation.ts#L91-L95) and [packages/core/src/client/commands.ts:170-175](packages/core/src/client/commands.ts#L170-L175) pass only `surface`, `id` and `signal` to plugins. [packages/contracts/src/wire.ts:74](packages/contracts/src/wire.ts#L74) has no private event. [apps/web/src/connection/use-core.ts:176-187](apps/web/src/connection/use-core.ts#L176-L187) omits `invoke`, and abort in [packages/client/src/socket.ts:269-294](packages/client/src/socket.ts#L269-L294) only settles the local wait.
    *   Priority: A duck cannot ask the originating window for evidence or invalidate that read through this interface.
    *   Proposed action: Code change

*   **[High] Missing implementation**: Protected turns have no disposable engine or driver lifetime.
    *   Design: [docs/designs/agent-coding.md:294-299](docs/designs/agent-coding.md#L294-L299), [969-979](docs/designs/agent-coding.md#L969-L979), [992-993](docs/designs/agent-coding.md#L992-L993) — Run authorized input, reads, calls, signals and retries on a temporary in-memory handle. Publish only sanitized summaries or explicit content, omit persistent spans and refuse incompatible drivers.
    *   Code: [packages/app/src/compose.ts:193-221](packages/app/src/compose.ts#L193-L221) injects one database-backed engine. [packages/contracts/src/engine.ts:240-255](packages/contracts/src/engine.ts#L240-L255) has no transient turn contract. [packages/engine-pi/src/adapter.ts:193-196](packages/engine-pi/src/adapter.ts#L193-L196), [250-265](packages/engine-pi/src/adapter.ts#L250-L265) submits input and signals to the conversation. [packages/core/src/ducks/session.ts:479-486](packages/core/src/ducks/session.ts#L479-L486) saves a span that [packages/core/src/operations/rooms.ts:84-95](packages/core/src/operations/rooms.ts#L84-L95) reads for inspection.
    *   Priority: Connecting private evidence to this path would make its lifetime extend beyond the selected turn.
    *   Proposed action: Code change

*   **[High] Missing implementation**: Raw tool results have no boundary separating private evidence from public output.
    *   Design: [docs/designs/agent-coding.md:290-299](docs/designs/agent-coding.md#L290-L299), [981-986](docs/designs/agent-coding.md#L981-L986), [1010](docs/designs/agent-coding.md#L1010), [1020](docs/designs/agent-coding.md#L1020) — Block persistent side effects and redact private arguments, values and errors before hooks, progress, logs, traces and commits. Disclose the model destination before consent and test with a unique marker.
    *   Code: [packages/core/src/ducks/tool-pipeline.ts:188-210](packages/core/src/ducks/tool-pipeline.ts#L188-L210), [320-339](packages/core/src/ducks/tool-pipeline.ts#L320-L339) passes arguments and results to hooks, logs thrown details and commits tool output with writes. [packages/core/src/client/connection.ts:84-87](packages/core/src/client/connection.ts#L84-L87), [265-271](packages/core/src/client/connection.ts#L265-L271) broadcasts progress to every event subscriber. There is no protected mode on [packages/contracts/src/tools.ts:60-82](packages/contracts/src/tools.ts#L60-L82).
    *   Priority: Temporary engine storage by itself would still leave disclosure paths to other windows and logs.
    *   Proposed action: Code change

*   **[High] Missing implementation**: A comment cannot track an exact source range across edits.
    *   Design: [docs/designs/agent-coding.md:301-317](docs/designs/agent-coding.md#L301-L317), [1221-1240](docs/designs/agent-coding.md#L1221-L1240), [1260-1263](docs/designs/agent-coding.md#L1260-L1263) — Store file and input identities, revision, LF-normalized UTF-16 offsets and selection and neighbor fingerprints. Map safe edits and require a unique match or manual reattachment after changes.
    *   Code: [packages/contracts/src/message.ts:22-37](packages/contracts/src/message.ts#L22-L37) has no anchor fields. [apps/web/src/files/code.ts:56-84](apps/web/src/files/code.ts#L56-L84) installs no review decorations. No `plugins/coding/src/anchors.ts`, `anchors.test.ts` or `mapPos` call was found in the editor.
    *   Priority: A path or quoted word cannot locate the second identical occurrence reliably after an edit or rename.
    *   Proposed action: Code change

*   **[High] Missing implementation**: The browser toolchain cannot be reproduced or verified offline.
    *   Design: [docs/designs/agent-coding.md:650-686](docs/designs/agent-coding.md#L650-L686), [711-718](docs/designs/agent-coding.md#L711-L718), [726-730](docs/designs/agent-coding.md#L726-L730) — Pin `@wasm-idle/{core,llvm-core,lsp}` 1.8.0, `@codemirror/lsp-client` 6.3.2 and the `dockview-core` 8.11.1 and `@codemirror/lint` 6.9.8 candidates. Provide list, update, sync and verify with bounded downloads, content-addressed caching, provenance, licenses and checks on stored and expanded files.
    *   Code: [package.json:16-28](package.json#L16-L28) defines no `toolchains` command. Both `bun run toolchains list` and `bun run toolchains verify` returned `Script not found`. [bun.lock:38-51](bun.lock#L38-L51) and a full lockfile search showed none of the new packages or workspace. The tree lacks `plugins/coding/toolchains.lock.json` and the plugin’s `scripts/toolchains.ts`, `scripts/toolchains.test.ts`, `scripts/build.ts` and `src/browser/assets.ts`.
    *   Priority: A clean checkout cannot produce or validate the specific compiler, language server and debugger artifacts that the trials used.
    *   Proposed action: Code change

*   **[High] Missing implementation**: The app has no admission or resource policy for coding work.
    *   Design: [docs/designs/agent-coding.md:486-504](docs/designs/agent-coding.md#L486-L504), [997-998](docs/designs/agent-coding.md#L997-L998), [1198](docs/designs/agent-coding.md#L1198) — Enforce the proposed limits on outstanding reads, ticket lifetimes, project bytes, worker reservations, deadlines, guest memory, output, envelopes and expanded reports. Measure at each limit and one unit over.
    *   Code: [packages/app/src/compose.ts:193-222](packages/app/src/compose.ts#L193-L222) does not supply a coding scheduler. [packages/contracts/src/limits.ts:65-99](packages/contracts/src/limits.ts#L65-L99), [179](packages/contracts/src/limits.ts#L179) defines ordinary turn, file and tool limits. [packages/core/src/client/commands.ts:136-165](packages/core/src/client/commands.ts#L136-L165) tracks pending operations and checks the generic 16 MiB result ceiling, with no 96 KiB answer budget or paired worker lease.
    *   Priority: The generic operation limit would admit work far beyond the design’s private response budget and cannot reserve capacity for a debugger pair.
    *   Proposed action: Code change

*   **[High] Missing implementation**: The editor lacks a versioned semantic language service.
    *   Design: [docs/designs/agent-coding.md:352-364](docs/designs/agent-coding.md#L352-L364), [1282-1319](docs/designs/agent-coding.md#L1282-L1319), [1323-1331](docs/designs/agent-coding.md#L1323-L1331) — Use one LSP client per attachment and language. Synchronize all buffers, validate encoded ranges and generations, apply completion edits as one undo step, invalidate changed headers immediately and restart clangd after a 300 ms delay. Limit crash recovery and label word fallback.
    *   Code: [apps/web/src/files/code.ts:56-84](apps/web/src/files/code.ts#L56-L84) installs `completeAnyWord` and syntax modes. Searches found no `syncFiles` or `createClangdLanguageServer`. `plugins/coding/src/language.ts` and its test do not exist. No upstream clangd worker is bundled.
    *   Priority: A user cannot request a type-aware completion, navigate to a definition or ask a duck for verified diagnostics on the current revision.
    *   Proposed action: Code change

*   **[High] Missing implementation**: There is no compiler job bound to the captured project.
    *   Design: [docs/designs/agent-coding.md:372-380](docs/designs/agent-coding.md#L372-L380), [1314-1333](docs/designs/agent-coding.md#L1314-L1333), [1350-1355](docs/designs/agent-coding.md#L1350-L1355) — Use matching Clang, LLD and clangd for C17 and C++20, test paired Zig and ZLS, and gate Rust project shapes and analyzer support independently. Track target, flags, source table, versions, artifact digest and build diagnostics for each job.
    *   Code: Under `plugins/coding/src/` the tree lacks `builds.ts`, `builds.test.ts`, `browser/build.worker.ts`, `browser/clang.ts`, `browser/zig.ts` and `browser/rust.ts`. No `createClangCompiler` or browser WASI target appeared in runtime searches. [scripts/build-core.ts:138-151](scripts/build-core.ts#L138-L151) uses `rustc` only to identify the desktop build host.
    *   Priority: There is no way to build the selected project without saving or to relate a compiler result to a particular edit.
    *   Proposed action: Code change

*   **[High] Missing implementation**: The packaged browser cannot launch an isolated program run.
    *   Design: [docs/designs/agent-coding.md:195-197](docs/designs/agent-coding.md#L195-L197), [382-386](docs/designs/agent-coding.md#L382-L386), [1352-1355](docs/designs/agent-coding.md#L1352-L1355), [1414](docs/designs/agent-coding.md#L1414), [1422](docs/designs/agent-coding.md#L1422) — Check allowed imports, run a fresh WASI guest on explicit inputs and temporary files, and return bounded output, final status or mapped traps. Support cancel, timeout and rerun.
    *   Code: The tracked tree contains no `plugins/coding/src/browser/run.worker.ts` or `run.test.ts`. Runtime searches found no `executeBrowserClangArtifact` or WASI launcher. The isolated desktop bundle contained no `.wasm` files.
    *   Priority: The proposed output, cancellation and trap checks cannot be performed on a selected build.
    *   Proposed action: Code change

*   **[High] Missing implementation**: The browser and packaged release checks cannot be started.
    *   Design: [docs/designs/agent-coding.md:634-638](docs/designs/agent-coding.md#L634-L638), [1433-1480](docs/designs/agent-coding.md#L1433-L1480), [1485-1499](docs/designs/agent-coding.md#L1485-L1499), [1507-1542](docs/designs/agent-coding.md#L1507-L1542) — Provide `check:coding:web` with `--provider cpp`, `--fixture` and `--packaged`, an isolated profile, a deterministic duck and real tools. Verify the exact C, C++, Rust, Zig, fault and allocation results offline.
    *   Code: [package.json:16-28](package.json#L16-L28) has no script. `bun run check:coding:web` returned `Script not found` with no flag and with each of the three modes. No `packages/app/scripts/drive-coding.ts` or `plugins/coding/fixtures/` tree exists, including the eight language inputs, allocation program and four report samples. [packages/app/src/e2e.test.ts:255-348](packages/app/src/e2e.test.ts#L255-L348) covers auth, saves, process locking and recovery.
    *   Priority: There is no executable release gate for the C++ preview or the four-language IDE.
    *   Proposed action: Code change

*   **[Medium] Unexplained deviation**: The Watching view hides exclusions, and a deleted exclusion cannot be cleared on its own.
    *   Design: [docs/designs/agent-coding.md:74](docs/designs/agent-coding.md#L74), [144-153](docs/designs/agent-coding.md#L144-L153) — Show the watched subtree with its exception and allow a missing explicit mark to be removed.
    *   Code: [apps/web/src/files/explorer.ts:20-22](apps/web/src/files/explorer.ts#L20-L22), [39-55](apps/web/src/files/explorer.ts#L39-L55) omits disabled marks. [packages/core/src/workspaces.ts:125-149](packages/core/src/workspaces.ts#L125-L149) re-adds a disabled child under an enabled parent and requires the child to exist to enable it. After deleting `generated/` in a fixture, disabling retained the exclusion and enabling failed.
    *   Priority: A recreated folder stays excluded unless the user changes the parent rule, which also clears other exceptions.
    *   Proposed action: Code change

*   **[Medium] Intentional deviation**: Removing a duck from the roster also deletes its workspace grants.
    *   Design: [docs/designs/agent-coding.md:135-137](docs/designs/agent-coding.md#L135-L137), [146-147](docs/designs/agent-coding.md#L146-L147), [227-229](docs/designs/agent-coding.md#L227-L229) — The per-chat permission lifecycle covers unlink and grant resets but omits membership removal.
    *   Code: [packages/core/src/operations/rooms.ts:64-67](packages/core/src/operations/rooms.ts#L64-L67) calls `revoke` before removing a member. [packages/core/src/workspaces.ts:63-70](packages/core/src/workspaces.ts#L63-L70) drops that duck’s grants from every link in the room.
    *   Record: Commit `f7c4936` includes [packages/core/src/core.test.ts:1877-1879](packages/core/src/core.test.ts#L1877-L1879), which explicitly expects removal and re-addition to leave no access.
    *   Priority: Re-adding a duck does not restore the access, context or wake settings a user may expect to persist.
    *   Proposed action: Design correction

*   **[Medium] Intentional deviation**: A folder watch can remember a change without producing a record or wake.
    *   Design: [docs/designs/agent-coding.md:144-146](docs/designs/agent-coding.md#L144-L146), [162-164](docs/designs/agent-coding.md#L162-L164) — The baseline describes coverage for visible descendants and separates quiet cards from context and wake behavior. It leaves out a non-text exception.
    *   Code: [plugins/watcher/src/task.ts:242-244](plugins/watcher/src/task.ts#L242-L244), [346-357](plugins/watcher/src/task.ts#L346-L357) classifies a file without text as quiet unless it is named explicitly. It remembers the snapshot and settles as unchanged before calling `record`.
    *   Record: [plugins/watcher/src/task.ts:237-241](plugins/watcher/src/task.ts#L237-L241) explains why inherited non-text saves are remembered without reporting and distinguishes an explicitly named file.
    *   Priority: A developer testing folder-level wake behavior on a binary file could wait for an event the watcher deliberately suppresses.
    *   Proposed action: Design correction

*   **[Medium] Intentional deviation**: Granting watched context and wake eligibility does not guarantee the full file or every recipient.
    *   Design: [docs/designs/agent-coding.md:146](docs/designs/agent-coding.md#L146), [162-164](docs/designs/agent-coding.md#L162-L164), [291](docs/designs/agent-coding.md#L291) — The baseline omits the aggregate context budget and the room’s selection limit for a save.
    *   Code: [packages/core/src/ducks/input.ts:98-117](packages/core/src/ducks/input.ts#L98-L117) substitutes paths for missing or over-budget file bodies. [packages/core/src/ducks/router.ts:47-60](packages/core/src/ducks/router.ts#L47-L60) slices the selected ducks in order. [packages/contracts/src/limits.ts:65-78](packages/contracts/src/limits.ts#L65-L78) sets 65,536 bytes of watched text and at most four starts per save.
    *   Record: [packages/contracts/src/limits.ts:67-78](packages/contracts/src/limits.ts#L67-L78) documents the whole-file cutoff and the fan-out policy. [packages/core/src/ducks/router.test.ts:171-185](packages/core/src/ducks/router.test.ts#L171-L185) requires the cap.
    *   Priority: A user can enable context without file-tool access and get only a path, or enable a fifth listener and see no turn.
    *   Proposed action: Design correction

*   **[Medium] Intentional deviation**: Older clients can update a file without supplying its expected contents.
    *   Design: [docs/designs/agent-coding.md:1082-1086](docs/designs/agent-coding.md#L1082-L1086) — Require a known base on update or `null` on create and refuse blind overwrites from Files. The design leaves older callers unspecified.
    *   Code: [packages/contracts/src/operation.ts:269-277](packages/contracts/src/operation.ts#L269-L277) makes `expected` optional. [packages/core/src/files.ts:55-65](packages/core/src/files.ts#L55-L65) skips comparison when omitted and opens the target with `w`. The compatibility path is outside the current editor’s calls at [apps/web/src/files/use-files.ts:98-100](apps/web/src/files/use-files.ts#L98-L100), [134-142](apps/web/src/files/use-files.ts#L134-L142).
    *   Record: [packages/core/src/files.ts:57](packages/core/src/files.ts#L57) explicitly retains omitted expectations for older clients.
    *   Priority: A client relying on the server to require an update precondition can replace newer disk contents.
    *   Proposed action: Design correction

*   **[Medium] Unexplained deviation**: Two file-tool tests bypass the canonical workspace root used by Files.
    *   Design: [docs/designs/agent-coding.md:134-139](docs/designs/agent-coding.md#L134-L139), [156-164](docs/designs/agent-coding.md#L156-L164), [1593](docs/designs/agent-coding.md#L1593) — Use a canonical root for each item and exercise scope and literal loose-file names in the test suite.
    *   Code: [packages/core/src/workspaces.ts:73-82](packages/core/src/workspaces.ts#L73-L82) resolves roots with `realpath`. [plugins/capabilities/src/files-read/tools.test.ts:12](plugins/capabilities/src/files-read/tools.test.ts#L12), [151-164](plugins/capabilities/src/files-read/tools.test.ts#L151-L164) and [plugins/capabilities/src/workspace/workspace.test.ts:19](plugins/capabilities/src/workspace/workspace.test.ts#L19), [277-287](plugins/capabilities/src/workspace/workspace.test.ts#L277-L287) inject `tmpdir()` paths directly. Both failed on macOS with `/var/folders/…` and passed with the same directory resolved under `/private/var/folders/…`. [packages/contracts/src/watch-paths.ts:387-390](packages/contracts/src/watch-paths.ts#L387-L390) rejects a noncanonical path.
    *   Priority: The tests can fail before reaching the intended access checks on a standard macOS temporary path.
    *   Proposed action: Code change

*   **[Medium] Unexplained deviation**: Dispatch ignores the replacement instruction from `duck.wake`.
    *   Design: [docs/designs/agent-coding.md:277-283](docs/designs/agent-coding.md#L277-L283), [773](docs/designs/agent-coding.md#L773), [957-965](docs/designs/agent-coding.md#L957-L965) — Use the hook’s returned public text while carrying the trusted source event separately.
    *   Code: [packages/contracts/src/hooks.ts:90](packages/contracts/src/hooks.ts#L90) declares an optional replacement `input`. [packages/core/src/core.ts:561-595](packages/core/src/core.ts#L561-L595) builds `instruction`, emits the hook, handles `drop` and extra wakes, then passes the original `instruction` to `session.run`.
    *   Priority: A module that changes the public prompt sees different text reach the turn.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: The host contracts cannot tie tool calls and settlement to the same authorized event.
    *   Design: [docs/designs/agent-coding.md:277-286](docs/designs/agent-coding.md#L277-L286), [766-769](docs/designs/agent-coding.md#L766-L769), [995-996](docs/designs/agent-coding.md#L995-L996), [1005-1007](docs/designs/agent-coding.md#L1005-L1007) — Give model and driver tools a trusted event, granting capability ID and abort signal. Carry the origin into settlement so modules can release the correct context.
    *   Code: [packages/contracts/src/hooks.ts:43-49](packages/contracts/src/hooks.ts#L43-L49) receives an event on wake but only duck, outcome, tokens and cost on settlement. [packages/core/src/ducks/parts.ts:30-35](packages/core/src/ducks/parts.ts#L30-L35) has no originating event on `TurnRef`. [packages/contracts/src/tools.ts:60-82](packages/contracts/src/tools.ts#L60-L82) omits the origin, grant owner and abort signal. [packages/core/src/core.ts:289-300](packages/core/src/core.ts#L289-L300) exposes only the winning config. [packages/core/src/ducks/session.ts:489-495](packages/core/src/ducks/session.ts#L489-L495) supplies no event when settling.
    *   Priority: Without an event identity, a module cannot reliably release just the reads that belong to the turn that ended.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: The prompt builder has no way to exclude the saved copy of a shared draft.
    *   Design: [docs/designs/agent-coding.md:290-291](docs/designs/agent-coding.md#L290-L291), [965](docs/designs/agent-coding.md#L965), [1004](docs/designs/agent-coding.md#L1004), [1019](docs/designs/agent-coding.md#L1019) — When a granted selection supplies a revision, suppress the competing saved copy of that file while retaining independent saved context.
    *   Code: [packages/core/src/core.ts:558-566](packages/core/src/core.ts#L558-L566) selects every eligible watched file. [packages/core/src/ducks/input.ts:37-49](packages/core/src/ducks/input.ts#L37-L49), [98-117](packages/core/src/ducks/input.ts#L98-L117) appends those files without any selected-file or revision parameter. [packages/core/src/ducks/input.test.ts:73-96](packages/core/src/ducks/input.test.ts#L73-L96) has no disk-versus-selection case.
    *   Priority: Adding an excerpt to this prompt could give a duck two different versions of the same declaration.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Replies and cancellation have no reserved route around a running post.
    *   Design: [docs/designs/agent-coding.md:346-350](docs/designs/agent-coding.md#L346-L350), [923-925](docs/designs/agent-coding.md#L923-L925), [999](docs/designs/agent-coding.md#L999), [1016](docs/designs/agent-coding.md#L1016) — Allow independent work under application limits, preserve per-document and per-debug-session order and keep answers and cancellations dispatchable at saturation.
    *   Code: [packages/core/src/client/connection.ts:221-235](packages/core/src/client/connection.ts#L221-L235) chains frames on a single promise, except for `WAITS_FOR_PERSON`. [packages/core/src/operations/rooms.ts:69-81](packages/core/src/operations/rooms.ts#L69-L81) waits for the woken turns before returning. With a test client holding `message.post` open, a following `room.open` handler ran only after the post was released.
    *   Priority: If a turn awaited an answer over this connection, the post could hold up the very frame that would finish it.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: A module without a tab cannot contribute its controls to the shell.
    *   Design: [docs/designs/agent-coding.md:231-241](docs/designs/agent-coding.md#L231-L241), [736-754](docs/designs/agent-coding.md#L736-L754), [763-770](docs/designs/agent-coding.md#L763-L770) — Declare and validate `actions`, `groups`, `settingsEditor`, `panels` and `editorExtensions` by owner and key. Allow named view exports without a default tab renderer.
    *   Code: [packages/contracts/src/duck.ts:218-244](packages/contracts/src/duck.ts#L218-L244) has no such declarations. In a parse of the example registration, [packages/contracts/src/wire.ts:83-90](packages/contracts/src/wire.ts#L83-L90) discarded all five fields. [packages/contracts/src/view.ts:13-23](packages/contracts/src/view.ts#L13-L23), [58-72](packages/contracts/src/view.ts#L58-L72) requires a tab and a default export. [packages/core/src/core.ts:670-678](packages/core/src/core.ts#L670-L678), [701-707](packages/core/src/core.ts#L701-L707) skips views with no tab types. [packages/core/src/plugins/registrations.ts:124-183](packages/core/src/plugins/registrations.ts#L124-L183) does not check contribution keys or exports.
    *   Priority: A settings-only or panel-only plugin built to the design cannot be discovered or rendered.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Open windows have no generation-aware registration updates.
    *   Design: [docs/designs/agent-coding.md:753-759](docs/designs/agent-coding.md#L753-L759), [771-774](docs/designs/agent-coding.md#L771-L774), [792-795](docs/designs/agent-coding.md#L792-L795) — Publish a complete versioned header on load, replacement, fallback and removal. Validate a replacement before retiring its owner and cancel outstanding view work.
    *   Code: [packages/core/src/plugins/host.ts:192-218](packages/core/src/plugins/host.ts#L192-L218), [419-425](packages/core/src/plugins/host.ts#L419-L425) drops registrations and can load a bundled fallback. [packages/contracts/src/wire.ts:74-90](packages/contracts/src/wire.ts#L74-L90), [159-172](packages/contracts/src/wire.ts#L159-L172) defines no registration event or generation. [packages/client/src/store.ts:130-159](packages/client/src/store.ts#L130-L159) retains the old header on room updates. [packages/ui/src/shell/PluginTab.tsx:33-35](packages/ui/src/shell/PluginTab.tsx#L33-L35), [52-78](packages/ui/src/shell/PluginTab.tsx#L52-L78) imports by plugin ID and path alone.
    *   Priority: Replacing a plugin under the same URL can leave a window using the retired view until reload.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Defaults and individual grants still use separate forms.
    *   Design: [docs/designs/agent-coding.md:223-241](docs/designs/agent-coding.md#L223-L241), [600-601](docs/designs/agent-coding.md#L600-L601), [750-752](docs/designs/agent-coding.md#L750-L752), [775-779](docs/designs/agent-coding.md#L775-L779) — Share one scope-labelled `CapabilitySettings` editor with module actions, Configure, custom controls, grouped fields, path errors and a draft-only Reset.
    *   Code: [packages/ui/src/shell/SettingsPane.tsx:259-293](packages/ui/src/shell/SettingsPane.tsx#L259-L293) and [packages/ui/src/shell/DuckSheet.tsx:1185-1270](packages/ui/src/shell/DuckSheet.tsx#L1185-L1270) build separate lists. [packages/ui/src/shell/SchemaForm.tsx:19-57](packages/ui/src/shell/SchemaForm.tsx#L19-L57) accepts neither group descriptions nor errors. DuckSheet still owns `tabNames` at [packages/ui/src/shell/DuckSheet.tsx:48](packages/ui/src/shell/DuckSheet.tsx#L48), [1308-1325](packages/ui/src/shell/DuckSheet.tsx#L1308-L1325). No `CapabilitySettings.tsx` or matching test exists under `packages/ui/src/shell/`.
    *   Priority: Users cannot apply the same module-specific validation or reset flow in both locations.
    *   Proposed action: Code change

*   **[Medium] Unexplained deviation**: Capability defaults and edited grants can be saved without checking the module’s schema.
    *   Design: [docs/designs/agent-coding.md:223-226](docs/designs/agent-coding.md#L223-L226), [814-820](docs/designs/agent-coding.md#L814-L820), [840-844](docs/designs/agent-coding.md#L840-L844) — Validate changed values before saving while preserving opaque values that were not edited.
    *   Code: [packages/contracts/src/settings.ts:43-53](packages/contracts/src/settings.ts#L43-L53) and [packages/contracts/src/duck.ts:74-78](packages/contracts/src/duck.ts#L74-L78) allow unknown config values. [packages/core/src/operations/providers.ts:8-18](packages/core/src/operations/providers.ts#L8-L18) and [packages/core/src/ducks/registry.ts:68-76](packages/core/src/ducks/registry.ts#L68-L76) write without consulting the module schema. [packages/ui/src/shell/DuckSheet.tsx:841-844](packages/ui/src/shell/DuckSheet.tsx#L841-L844) seeds the unchecked default into a new grant.
    *   Priority: An invalid default can be copied to many ducks before a tool first tries to use it.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: The four bundled page names still depend on `tabs.names`.
    *   Design: [docs/designs/agent-coding.md:243-251](docs/designs/agent-coding.md#L243-L251), [799-820](docs/designs/agent-coding.md#L799-L820), [840-842](docs/designs/agent-coding.md#L840-L842), [863-866](docs/designs/agent-coding.md#L863-L866) — Normalize once in `grantsFor`, retaining ambiguous HTML ownership, conflicting names, unknown values and deliberate resets across import, snapshots, drafts and rollback.
    *   Code: [packages/core/src/ducks/resolve.ts:127-131](packages/core/src/ducks/resolve.ts#L127-L131) copies raw config. [packages/contracts/src/duck.ts:114-119](packages/contracts/src/duck.ts#L114-L119) requires `tabs` on stored specs. [packages/core/src/core.ts:658-665](packages/core/src/core.ts#L658-L665) and [apps/web/src/App.tsx:306-310](apps/web/src/App.tsx#L306-L310), [345-359](apps/web/src/App.tsx#L345-L359) keep the old shape. `walkthrough`, `exercise`, `notes` and `sketch` remain at [plugins/market/definitions/ducks/canvas.yaml:16-18](plugins/market/definitions/ducks/canvas.yaml#L16-L18), [plugins/market/definitions/ducks/cpp-tutor.yaml:30-32](plugins/market/definitions/ducks/cpp-tutor.yaml#L30-L32), [plugins/market/definitions/ducks/explainer.yaml:13-15](plugins/market/definitions/ducks/explainer.yaml#L13-L15) and [plugins/market/definitions/ducks/html.yaml:13-15](plugins/market/definitions/ducks/html.yaml#L13-L15). There is no `packages/core/src/ducks/grants.ts`.
    *   Priority: Removing the old fields before this migration would lose existing names or make stored ducks unreadable.
    *   Proposed action: Code change

*   **[Medium] Unexplained deviation**: Page creators cannot resolve an omitted title from the producing grant.
    *   Design: [docs/designs/agent-coding.md:805-826](docs/designs/agent-coding.md#L805-L826), [846-862](docs/designs/agent-coding.md#L846-L862) — Use renderer-specific Canvas `titles` and Markdown, HTML or Website `pageTitle` before applying the producer’s fallback or missing-title error.
    *   Code: [packages/contracts/src/surface.ts:207-211](packages/contracts/src/surface.ts#L207-L211), [266-267](packages/contracts/src/surface.ts#L266-L267) requires a Canvas title and stripped `titles` from the example config. `plugins/capabilities/src/canvas/config.ts` is missing. [plugins/capabilities/src/canvas/create.ts:13-22](plugins/capabilities/src/canvas/create.ts#L13-L22) parses before writing. The `pageTitle` field is absent from [plugins/capabilities/src/html/index.ts:16-17](plugins/capabilities/src/html/index.ts#L16-L17), [plugins/capabilities/src/markdown/index.ts:15-16](plugins/capabilities/src/markdown/index.ts#L15-L16) and [plugins/capabilities/src/website/config.ts:10-20](plugins/capabilities/src/website/config.ts#L10-L20). Omitted titles reach refusals at [plugins/capabilities/src/html/surface.ts:64-65](plugins/capabilities/src/html/surface.ts#L64-L65), [plugins/capabilities/src/markdown/tab.ts:23-25](plugins/capabilities/src/markdown/tab.ts#L23-L25) and [plugins/capabilities/src/website/show-page.ts:55-59](plugins/capabilities/src/website/show-page.ts#L55-L59).
    *   Priority: A correctly configured duck following the new calling convention cannot create the intended page.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Chat, Files and Pages cannot move as independent live panels.
    *   Design: [docs/designs/agent-coding.md:199-219](docs/designs/agent-coding.md#L199-L219), [1054-1061](docs/designs/agent-coding.md#L1054-L1061), [1102-1105](docs/designs/agent-coding.md#L1102-L1105), [1115-1116](docs/designs/agent-coding.md#L1115-L1116) — Use Dockview Core with a stable portal target per panel, drag and keyboard moves, group tabs, resize, collapse and reset. Derive narrow arrangements locally.
    *   Code: [apps/web/src/ChatDock.tsx:3-36](apps/web/src/ChatDock.tsx#L3-L36), [43-92](apps/web/src/ChatDock.tsx#L43-L92) implements a two-pane splitter limited to 25–60% and stacks below 630 px. [apps/web/src/App.tsx:1586-1615](apps/web/src/App.tsx#L1586-L1615) selects Pages or Files conditionally. [apps/web/src/files/FileEditor.tsx:23-49](apps/web/src/files/FileEditor.tsx#L23-L49) destroys its view on unmount. No Dockview reference or `apps/web/src/ChatDock.test.tsx` was found.
    *   Priority: Users cannot rearrange these tools while retaining the live editor, conversation and directory together.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Rooms have no layout record or revision-aware save operation.
    *   Design: [docs/designs/agent-coding.md:214-219](docs/designs/agent-coding.md#L214-L219), [1045-1052](docs/designs/agent-coding.md#L1045-L1052), [1065-1069](docs/designs/agent-coding.md#L1065-L1069) — Persist validated `{schema,revision,groups,activeGroup,collapsed}` with room metadata. Reject stale revisions, offer comparison and preserve invalid data until explicit reset.
    *   Code: [packages/contracts/src/room.ts:9-17](packages/contracts/src/room.ts#L9-L17) contains ID, name, roster and fan-out only. No `room.layout.set` was found in the contracts, core or clients. [apps/web/src/ChatDock.tsx:18-36](apps/web/src/ChatDock.tsx#L18-L36) keeps sizing in component state.
    *   Priority: Users have no durable arrangement to recover after a restart or compare across windows.
    *   Proposed action: Code change

*   **[Medium] Unexplained deviation**: Collapsed controls do not preserve the specified navigation and focus behavior.
    *   Design: [docs/designs/agent-coding.md:208-218](docs/designs/agent-coding.md#L208-L218), [1056-1059](docs/designs/agent-coding.md#L1056-L1059), [1112-1113](docs/designs/agent-coding.md#L1112-L1113) — Keep named icons for collapsed navigation, Chat and the tree. Show edge and expanded state and transfer focus on collapse and restore.
    *   Code: [packages/ui/src/shell/RoomHeader.tsx:4-22](packages/ui/src/shell/RoomHeader.tsx#L4-L22) supports left or right only. [apps/web/src/files/FileEditor.tsx:154-162](apps/web/src/files/FileEditor.tsx#L154-L162) omits `expanded` and flips two booleans. [packages/ui/src/shell/Sidebar.tsx:349-358](packages/ui/src/shell/Sidebar.tsx#L349-L358) hides the list entirely, leaving the separate section rail in [apps/web/src/App.tsx:1429-1441](apps/web/src/App.tsx#L1429-L1441).
    *   Priority: Keyboard users can lose their position and cannot reach collapsed entries through the requested icons.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Plugin views cannot install replaceable extensions on the shared editor.
    *   Design: [docs/designs/agent-coding.md:1062-1063](docs/designs/agent-coding.md#L1062-L1063), [1099-1101](docs/designs/agent-coding.md#L1099-L1101), [1108-1109](docs/designs/agent-coding.md#L1108-L1109) — Share CodeMirror state, view, language, autocomplete, lint and LSP through the import map and replace module extensions without losing history.
    *   Code: [apps/web/src/shared.ts:15-24](apps/web/src/shared.ts#L15-L24) and [apps/web/index.html:26-35](apps/web/index.html#L26-L35) map seven modules, none from CodeMirror. [apps/web/src/files/code.ts:56-84](apps/web/src/files/code.ts#L56-L84) constructs a fixed extension list. [apps/web/package.json:12-29](apps/web/package.json#L12-L29) omits the lint and LSP packages.
    *   Priority: A plugin using the specified imports cannot load its language and review extensions into this editor.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Review actions have no durable identity, permissions or conflict check.
    *   Design: [docs/designs/agent-coding.md:1213-1219](docs/designs/agent-coding.md#L1213-L1219), [1241-1251](docs/designs/agent-coding.md#L1241-L1251), [1255-1265](docs/designs/agent-coding.md#L1255-L1265) — Record starts and replies against one root. Deduplicate by action key, version lifecycle changes and let only the developer resolve, reopen or reattach. Reconstruct the state after restart.
    *   Code: [packages/core/src/rooms/log.ts:163-208](packages/core/src/rooms/log.ts#L163-L208) appends messages without an expected root version or action key. [packages/ui/src/shell/Message.tsx:345-356](packages/ui/src/shell/Message.tsx#L345-L356) and [packages/ui/src/shell/ThreadPanel.tsx:15-43](packages/ui/src/shell/ThreadPanel.tsx#L15-L43) expose ordinary replies only. `plugins/coding/src/review.ts`, `review.test.ts` and `packages/ui/src/shell/ThreadPanel.test.tsx` are absent.
    *   Priority: A reviewer cannot share one recoverable state between the editor and the room or safely retry a resolution.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Opt-in suggestions for new failures have no event or lifecycle.
    *   Design: [docs/designs/agent-coding.md:295](docs/designs/agent-coding.md#L295), [916](docs/designs/agent-coding.md#L916), [1164-1180](docs/designs/agent-coding.md#L1164-L1180), [1194-1196](docs/designs/agent-coding.md#L1194-L1196) — Bind consent to one window, attachment, target, event kind and duck. Group for 500 ms, keep up to 128 active causes, suppress repeats and self-triggered or blind turns, and cancel on recovery or revocation.
    *   Code: [packages/contracts/src/room.ts:169-177](packages/contracts/src/room.ts#L169-L177) has no diagnostic or trap wake. [packages/core/src/ducks/router.ts:138-146](packages/core/src/ducks/router.ts#L138-L146) routes saves by watch rules. No `coding.changed`, `plugins/coding/src/suggestions.ts` or `suggestions.test.ts` was found.
    *   Priority: File changes alone cannot distinguish a new failure from a repeated diagnostic or establish consent for a suggestion.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: No browser debugger owns launch, stop or execution state.
    *   Design: [docs/designs/agent-coding.md:390-399](docs/designs/agent-coding.md#L390-L399), [428-435](docs/designs/agent-coding.md#L428-L435), [1357-1396](docs/designs/agent-coding.md#L1357-L1396), [1415-1418](docs/designs/agent-coding.md#L1415-L1418), [1428-1431](docs/designs/agent-coding.md#L1428-L1431) — Launch a separate DWARF build with the matched LLDB and WAMR workers. Keep execution with the developer, scope frame and value queries to a stop, disable unsafe Rust watches and distinguish a Zig exit stop from final status.
    *   Code: Searches found no `createBrowserLldbSession`, LLDB or WAMR integration. `plugins/coding/src/debug.ts`, `browser/lldb.ts` and `browser/lldb.test.ts` are absent. The existing inspector at [packages/core/src/operations/rooms.ts:84-95](packages/core/src/operations/rooms.ts#L84-L95) reads conversation steps.
    *   Priority: A breakpoint, step or variable inspection cannot refer to a verifiable program stop shared with a duck.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: No read ties displayed bytes to an authorized stop or run.
    *   Design: [docs/designs/agent-coding.md:400-405](docs/designs/agent-coding.md#L400-L405), [1155](docs/designs/agent-coding.md#L1155), [1384-1389](docs/designs/agent-coding.md#L1384-L1389), [1419](docs/designs/agent-coding.md#L1419), [1423](docs/designs/agent-coding.md#L1423) — Use a separate grant, cap reads at 256 bytes, validate references after growth, mark unreadable gaps, follow the Zig element pointer and retire live handles on resume or disposal.
    *   Code: No `coding.memory` registration or WebAssembly memory reader was found. The tracked tree lacks `plugins/coding/src/memory.ts`, `views/Memory.tsx` and `inspection.test.ts` under that source root.
    *   Priority: There is no reliable way to distinguish current program bytes from descriptor metadata or an earlier capture.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Browser allocation collection has no coverage or sampling model.
    *   Design: [docs/designs/agent-coding.md:406-410](docs/designs/agent-coding.md#L406-L410), [1398-1410](docs/designs/agent-coding.md#L1398-L1410), [1417](docs/designs/agent-coding.md#L1417) — Probe supported allocation functions with known workloads, preserve sampling rate, symbols, timestamp and coverage, and distinguish unknown or unsampled allocations from measured zero.
    *   Code: No `wasm-memprof` reference was found in the lockfile or runtime, and `plugins/coding/src/browser/allocations.ts` and `plugins/coding/fixtures/allocations.c` are absent.
    *   Priority: The planned live-byte snapshots and attribution to named sites cannot be reproduced in Duccs.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Imported heap reports cannot be read or compared by metric.
    *   Design: [docs/designs/agent-coding.md:411-426](docs/designs/agent-coding.md#L411-L426), [500](docs/designs/agent-coding.md#L500), [1405-1410](docs/designs/agent-coding.md#L1405-L1410), [1420-1424](docs/designs/agent-coding.md#L1420-L1424) — Parse pprof, DHAT, Massif and Memcheck within expansion and time limits. Bind the import to a digest, preserve units and unknown values, verify source links and rank like metrics consistently for the panel and duck.
    *   Code: No report reader for these formats appeared in the runtime search. `plugins/coding/src/heap.ts`, `browser/report.worker.ts`, `reports.test.ts` and the four `plugins/coding/fixtures/reports/` samples are absent.
    *   Priority: Even an existing report cannot provide a reproducible ranked stack page independently of a live collector.
    *   Proposed action: Code change

*   **[Medium] Unexplained deviation**: Development startup is coupled to the web release build.
    *   Design: [docs/designs/agent-coding.md:688-692](docs/designs/agent-coding.md#L688-L692), [711](docs/designs/agent-coding.md#L711) — Run sync only as part of packaging. Development should use cached verified tools or display an unavailable state.
    *   Code: [package.json:17-21](package.json#L17-L21) runs `build:web` on every `dev` start. [apps/web/package.json:6-10](apps/web/package.json#L6-L10) currently builds Vite and shared modules only. There is no separate cached-tool or unavailable path.
    *   Priority: Adding the planned sync to this build would also trigger it during development startup.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: Worker availability is not checked against the host and Pages configuration.
    *   Design: [docs/designs/agent-coding.md:506-510](docs/designs/agent-coding.md#L506-L510), [718-722](docs/designs/agent-coding.md#L718-L722), [1369-1372](docs/designs/agent-coding.md#L1369-L1372) — Check JSPI and isolation capabilities at runtime. Test worker and Wasm responses, app and development origins, existing Pages and previews together before enabling a shared-memory profile.
    *   Code: No JSPI, `crossOriginIsolated`, `SharedArrayBuffer` or COOP/COEP profile checks were found in app, host or plugin sources. [apps/web/vite.config.ts:17-28](apps/web/vite.config.ts#L17-L28) proxies the socket and plugin paths. [plugins/web-host/src/server.test.ts:68-134](plugins/web-host/src/server.test.ts#L68-L134), [219-262](plugins/web-host/src/server.test.ts#L219-L262) contains no worker, Wasm or wrong-Origin coding matrix.
    *   Priority: There is no evidence for enabling a threaded profile while retaining embedded Pages on the supported host.
    *   Proposed action: Code change

*   **[Medium] Intentional deviation**: The desktop packer tolerates a missing or unbundleable plugin entry.
    *   Design: [docs/designs/agent-coding.md:703-707](docs/designs/agent-coding.md#L703-L707), [719](docs/designs/agent-coding.md#L719), [726-732](docs/designs/agent-coding.md#L726-L732) — Fail a release when a required entry cannot be bundled and never publish a source fallback for that entry.
    *   Code: [scripts/build-core.ts:75-88](scripts/build-core.ts#L75-L88) copies each plugin before calling `pack` and only counts successes. [scripts/build-core.ts:102-125](scripts/build-core.ts#L102-L125) returns `false` for missing or broken entries without failing the build.
    *   Record: [scripts/build-core.ts:19-28](scripts/build-core.ts#L19-L28) explicitly chooses source fallback for incomplete checkouts and defers errors to the load report. It does not distinguish required release entries from optional plugins.
    *   Priority: A successful packaging exit can coexist with a required plugin that the packaged runtime cannot load.
    *   Proposed action: Accept deviation

*   **[Medium] Unexplained deviation**: The discovery check omits bundled web-only plugin operations.
    *   Design: [docs/designs/agent-coding.md:893-896](docs/designs/agent-coding.md#L893-L896), [1199-1200](docs/designs/agent-coding.md#L1199-L1200) — Include registered web-only operations in discovery and check that other clients cannot use private replies or execution.
    *   Code: [packages/app/src/operations.test.ts:44-55](packages/app/src/operations.test.ts#L44-L55) computes the expected registry from built-ins alone. The plugin case at [packages/app/src/operations.test.ts:133-156](packages/app/src/operations.test.ts#L133-L156) adds a public echo query after that comparison. [packages/core/src/client/commands.ts:98-113](packages/core/src/client/commands.ts#L98-L113), [171-175](packages/core/src/client/commands.ts#L171-L175) includes plugin registrations in live discovery.
    *   Priority: Registering the first web-only coding operation would break the existing equality check without proving its exposure policy.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: The checkpoint B command can pass without exercising its new SDK or migration guarantees.
    *   Design: [docs/designs/agent-coding.md:635](docs/designs/agent-coding.md#L635), [780-795](docs/designs/agent-coding.md#L780-L795), [867-879](docs/designs/agent-coding.md#L867-L879) — Load a tabless plugin, render both settings scopes, replace and remove the owner, and round-trip conflicting legacy names through both producers, import and rollback.
    *   Code: At `d3a3ad0` the specified test selection ran 344 tests with no `packages/ui/src/shell/CapabilitySettings.test.tsx`. [packages/ui/src/shell/PluginTab.test.tsx:27](packages/ui/src/shell/PluginTab.test.tsx#L27) tests a throwing view, [packages/ui/src/shell/DuckSheet.test.tsx:23](packages/ui/src/shell/DuckSheet.test.tsx#L23) still seeds `tabNames`, and [plugins/market/src/definitions/definitions.test.ts:72-83](plugins/market/src/definitions/definitions.test.ts#L72-L83) loads current definitions. No tests referenced `settingsEditor`, `producerId` or `titleOrigin`.
    *   Priority: A green run of the named command is insufficient evidence to begin work that assumes these contracts.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: The two-window acceptance scenario has no fixture or end-to-end coverage.
    *   Design: [docs/designs/agent-coding.md:636](docs/designs/agent-coding.md#L636), [1013-1021](docs/designs/agent-coding.md#L1013-L1021), [1025-1041](docs/designs/agent-coding.md#L1025-L1041), [1115-1119](docs/designs/agent-coding.md#L1115-L1119), [1195-1206](docs/designs/agent-coding.md#L1195-L1206) — Run a deterministic provider across rooms and windows with distinct revisions. Exercise unlink and relink, revoked access, late replies, retries, saturation and mounted views through layout changes.
    *   Code: [apps/web/src/connection/mock.ts:655-666](apps/web/src/connection/mock.ts#L655-L666) commits an ordinary post and replies with `null`. [packages/core/src/client/connection.test.ts:142-157](packages/core/src/client/connection.test.ts#L142-L157) holds a file picker open. [apps/web/src/App.test.tsx:199-272](apps/web/src/App.test.tsx#L199-L272) checks a draft during navigation. No `coding.answer`, `attachmentId`, `logEpoch` or `sendId` case was found in the affected suites.
    *   Priority: The planned release check could not detect cross-window delivery, a repeated wake or loss of a queued question.
    *   Proposed action: Code change

*   **[Medium] Missing implementation**: The design’s release and interaction measurements have no collection path.
    *   Design: [docs/designs/agent-coding.md:1467-1480](docs/designs/agent-coding.md#L1467-L1480), [1539-1542](docs/designs/agent-coding.md#L1539-L1542), [1593-1629](docs/designs/agent-coding.md#L1593-L1629), [1632-1650](docs/designs/agent-coding.md#L1632-L1650) — Record action support by environment, cold and warm latency, transfer size, worker memory, cancellation, editor responsiveness and wide, half-width and phone interactions with mount and focus checks.
    *   Code: The specified `packages/app/scripts/drive-coding.ts` and `apps/web/src/ChatDock.test.tsx` are absent. [package.json:16-28](package.json#L16-L28) exposes no coding measurement task. The app tests at [apps/web/src/App.test.tsx:199-272](apps/web/src/App.test.tsx#L199-L272) do not sample the new panels, resource budgets or release profiles.
    *   Priority: Standalone numbers cannot establish an integrated release pass or a usable compact layout.
    *   Proposed action: Code change

*   **[Low] Unexplained deviation**: The library drops a loose file after its last unlink but retains a folder.
    *   Design: [docs/designs/agent-coding.md:127-138](docs/designs/agent-coding.md#L127-L138), [147](docs/designs/agent-coding.md#L147) — The design calls both items saved workspaces and describes removal as dropping the link, watches and grants. It omits the lifetime of the library entry.
    *   Code: [packages/core/src/workspaces.ts:160-169](packages/core/src/workspaces.ts#L160-L169) deletes the last unlinked file entry but retains a folder until an explicit `forget`. [apps/web/src/files/use-workspaces.ts:17-19](apps/web/src/files/use-workspaces.ts#L17-L19), [40-45](apps/web/src/files/use-workspaces.ts#L40-L45) lists only saved folders for reuse.
    *   Priority: Re-adding a loose file can issue a different workspace ID, which matters to readers designing attachment recovery.
    *   Proposed action: Design correction

*   **[Low] Intentional deviation**: An entry saved elsewhere can prevent a disk operation in this chat.
    *   Design: [docs/designs/agent-coding.md:134-139](docs/designs/agent-coding.md#L134-L139), [149-154](docs/designs/agent-coding.md#L149-L154) — The design limits overlap within a chat and describes moving entries and deleting files or empty folders. It omits the library-wide restriction on roots and ancestors.
    *   Code: [packages/core/src/workspaces.ts:214-227](packages/core/src/workspaces.ts#L214-L227), [232-246](packages/core/src/workspaces.ts#L232-L246) rejects a target equal to or containing any saved workspace root, including a folder saved in a different chat.
    *   Record: [packages/core/src/workspaces.ts:214](packages/core/src/workspaces.ts#L214) explicitly rules out targeting a root or its parent.
    *   Priority: A move that appears valid in this chat can require changing another saved workspace first.
    *   Proposed action: Design correction

*   **[Low] Missing implementation**: Public guides omit coding setup, grant migration and plugin lifecycle instructions.
    *   Design: [docs/designs/agent-coding.md:1500-1503](docs/designs/agent-coding.md#L1500-L1503) — Document installation, offline use, plugin controls and teardown, grant migration, sharing, measured support, recovery and native prerequisites as each feature ships.
    *   Code: `docs/coding.md` is absent. [README.md:12-19](README.md#L12-L19) lists the existing development commands, [docs/plugin-authoring.md:58-71](docs/plugin-authoring.md#L58-L71) describes capabilities in terms of tools, prompts and tabs, and [docs/duck-files.md:45-54](docs/duck-files.md#L45-L54) puts `walkthrough` under `tabs.names`.
    *   Priority: Plugin authors and users lack instructions for migrating definitions or determining which proposed actions they can rely on.
    *   Proposed action: Code change

*   **[Low] Intentional deviation**: Native providers are absent by design until phase 2.
    *   Design: [docs/designs/agent-coding.md:437-476](docs/designs/agent-coding.md#L437-L476), [512-527](docs/designs/agent-coding.md#L512-L527), [639](docs/designs/agent-coding.md#L639), [1544-1587](docs/designs/agent-coding.md#L1544-L1587) — Later work covers per-project authorization, Linux and macOS tool discovery, native builds and language services, LLDB control and handoff, process cleanup and platform-specific allocation collectors.
    *   Code: No `plugins/coding/src/native/` tree exists. Its nine planned modules for registration, processes, language, Clang, Rust, Zig, LLDB, Linux and macOS and its three process, debugger and collector tests are absent. Searches found no `lldb-dap` integration.
    *   Record: [GO.md:3](GO.md#L3) at `749e7fb` explicitly scopes the initial work to A–E and places native Linux and macOS tools in phase 2.
    *   Priority: Only the later native target depends on this work.
    *   Proposed action: Accept deviation

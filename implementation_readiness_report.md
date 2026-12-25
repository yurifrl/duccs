# Goldfish Review Report

## Stage 9 · Implementation readiness

**Target** [Reviewed text](design_draft.md) · [Current design](docs/designs/agent-coding.md) · lines 460–935 · Implementation Readiness Standard and style review.

**Verdict** Fail for implementation handoff. The proposed C++ trial is concrete enough to investigate. The plan still leaves the implementer to choose how to preserve two simultaneous edits, authorize a waiting question, publish a working set of tools and keep an existing review attached.

| 🔴 Blockers | 🟡 Major findings | 🟢 Nits |
| --- | --- | --- |
| 12 | 12 | 5 |

## Prioritized Findings

### I1 · Specify what a plugin can register and call · 🔴 Blocker

**Reviewer lens** `egm-implementation-readiness` · **Design lines** [529–546](design_draft.md#L529-L546), [610–640](design_draft.md#L610-L640), [696–719](design_draft.md#L696-L719)

[The current plugin view 13–23](packages/contracts/src/view.ts#L13-L23) requires a tab and [the module 54–60](packages/contracts/src/view.ts#L54-L60) requires a renderer. The [operation adapter 169–175](packages/core/src/client/commands.ts#L169-L175) forwards surface, request ID and signal. The plan leaves the private sender, context for panels without tabs and operation types to the implementer.

**Recommendation** Specify required and optional fields, callback signatures, services, version rules, result variants and teardown. Show one `coding.connect` negotiation followed by capture, post, private request and answer. Also show cancellation, including the IDs that must be matched.

### I2 + K4 · Cover every page title writer and the editor’s read path · 🔴 Blocker

**Reviewer lens** `egm-implementation-readiness` and `egm-codebase-details` · **Design lines** [536](design_draft.md#L536), [564–606](design_draft.md#L564-L606), [640–641](design_draft.md#L640-L641), [672](design_draft.md#L672)

[Markdown 11–30](plugins/capabilities/src/markdown/tab.ts#L11-L30) commits a tab directly. [Canvas 207–209](packages/contracts/src/surface.ts#L207-L209), [HTML 63–67](plugins/capabilities/src/html/surface.ts#L63-L67) and [Website 55–60](plugins/capabilities/src/website/show-page.ts#L55-L60) expect titles. [Surface storage 175–184](packages/core/src/rooms/surfaces.ts#L175-L184) takes that title first. A [rename 196–201](packages/contracts/src/room.ts#L196-L201) has no origin and [the updater 9–18](packages/core/src/operations/ducks.ts#L9-L18) skips even `pinned: false`. A registry migration can miss the [stored snapshot 644–651](packages/core/src/core.ts#L644-L651) that feeds [the draft 288–308](apps/web/src/App.tsx#L288-L308).

**Recommendation** Add the Markdown writer. Specify grant keys and precedence for generated, explicit, renamed, pinned, unknown and disputed titles. Ensure that every reader sees the same migration while unresolved legacy fields survive a round trip. Exercise each producer through create, edit, rename, pin, save, rollback and reload.

### I3 · Make room scope mandatory for current operations · 🔴 Blocker

**Reviewer lens** `egm-implementation-readiness` · **Design lines** [624–632](design_draft.md#L624-L632), [645](design_draft.md#L645), [652–654](design_draft.md#L652-L654), [678](design_draft.md#L678)

[Files operations 9–14](packages/core/src/operations/workspace.ts#L9-L14) currently combine room rules. The compatibility exception never explains how the host knows a caller is old. A missing room ID alone cannot establish that.

**Recommendation** Define a host-enforced compatibility policy and reject ambiguous requests. Test authorized legacy calls plus omitted, mismatched and stale room identities with the same checks for reads and writes.

### I4 · Provide one reproducible browser package set · 🔴 Blocker

**Reviewer lens** `egm-implementation-readiness` · **Design lines** [483–515](design_draft.md#L483-L515), [669](design_draft.md#L669), [709–711](design_draft.md#L709-L711), [768–775](design_draft.md#L768-L775), [788–824](design_draft.md#L788-L824)

The plan names candidates and requires exact pins. It still delegates selection of actual releases, dependency versions, compiler flags, asset formats, worker profiles and runtime paths. A lockfile path alone supplies none of these choices.

**Recommendation** Specify the first compatible C++ set, lock and runtime index schemas, staging and promotion locations, archive rules, compile flags and worker entry points. If those choices require experimentation, make the packaged proof a prerequisite. Record the selected set and failed candidates before the dependent work.

### I5 + K1 · Give each increment an executable checkpoint · 🔴 Blocker

**Reviewer lens** `egm-implementation-readiness` and `egm-codebase-details` · **Design lines** [477–479](design_draft.md#L477-L479), [498–525](design_draft.md#L498-L525), [561–562](design_draft.md#L561-L562), [669–713](design_draft.md#L669-L713), [760–809](design_draft.md#L760-L809), [836–859](design_draft.md#L836-L859), [906–916](design_draft.md#L906-L916)

The group 1 acceptance check needs a plugin and examples introduced in groups 6–10. Group 2 places a panel before dock support. Parallel work is encouraged, but the dependencies between checks remain implicit. [The root dev command 14–22](package.json#L14-L22) calls `build:web`, which would now sync assets.

**Recommendation** Separate the debugger feasibility test from release integration. Build the smallest plugin, view, worker and fixture with each proof. Name commands, expected outputs and prerequisite checks. Keep development startup offline and make release preparation explicit. Record the verified package set before depending on it.

### I8 + K8 · Make review replies and updates converge on one root · 🔴 Blocker

**Reviewer lens** `egm-implementation-readiness` and `egm-codebase-details` · **Design lines** [733–758](design_draft.md#L733-L758)

[The room log 152–174](packages/core/src/rooms/log.ts#L152-L174) orders writes and allocates message IDs. Neither it nor [the message contract 22–36](packages/contracts/src/message.ts#L22-L36) specifies a durable retry key or review version. [A click 1280–1281](apps/web/src/App.tsx#L1280-L1281) targets a message. [Posting 67–80](packages/core/src/operations/rooms.ts#L67-L80) accepts a root without validating it. [Dispatch 575–581](packages/core/src/core.ts#L575-L581) drops it even though [the session 479–486](packages/core/src/ducks/session.ts#L479-L486) can carry it.

**Recommendation** Define event shapes, authorship, canonical root, revision changes and scoped retry keys. Compare and append under the log’s existing per-room ordering. Route nested and duck replies to the root. Define exact fingerprint inputs, CRLF conversion, edit mapping and ambiguous matches. Race an ordinary reply with reattachment, repeat a call after restart and clear the log.

### K2 · Publish the web app, plugin, workers and core together · 🔴 Blocker

**Reviewer lens** `egm-codebase-details` · **Design lines** [499–515](design_draft.md#L499-L515), [662–671](design_draft.md#L662-L671), [910–915](design_draft.md#L910-L915)

[Vite 28](apps/web/vite.config.ts#L28) empties `dist`. [The shared build 12–35](apps/web/scripts/build-shared.ts#L12-L35) writes there directly. [The web host 236–240](plugins/web-host/src/server.ts#L236-L240) serves files from the current plugin folder. The core build [clears its output 37–42](scripts/build-core.ts#L37-L42), [copies plugins 75–83](scripts/build-core.ts#L75-L83) and [can continue with sources 102–126](scripts/build-core.ts#L102-L126) when bundling fails. Promoting one verified directory has no defined effect across these roots.

**Recommendation** Name the staged roots, release identity, runtime allowlist and switch to the verified set. Keep build receipts and URLs out of the published tree. Include the shared build script in the inventory if it changes. Break a required entry and verify that the whole previous installation still works.

### K3 · Propagate replacement and removal to open windows · 🔴 Blocker

**Reviewer lens** `egm-codebase-details` · **Design lines** [536–546](design_draft.md#L536-L546), [561–562](design_draft.md#L561-L562), [684](design_draft.md#L684), [915](design_draft.md#L915)

[Room snapshots 125–139](packages/client/src/store.ts#L125-L139) and [patches 145–154](packages/client/src/store.ts#L145-L154) preserve the client’s old registrations. [The host 419–425](packages/core/src/plugins/host.ts#L419-L425) can load a bundled fallback with the same ID. [The view loader 52–78](packages/ui/src/shell/PluginTab.tsx#L52-L78) imports by [URL 33–36](packages/ui/src/shell/PluginTab.tsx#L33-L36). A window can keep showing an obsolete panel.

**Recommendation** Add the client store to the plan. Specify who owns each registration and how a new generation reaches clients and changes the import URL. Dispose of old subscriptions, requests and views while keeping unrelated state. Test replacement under the same ID, fallback and removal in a connected window.

### K5 · Protect accepted questions from replacement and stale permissions · 🔴 Blocker

**Reviewer lens** `egm-codebase-details` · **Design lines** [610–648](design_draft.md#L610-L648), [697–731](design_draft.md#L697-L731), [913](design_draft.md#L913)

[The queue 129–139](packages/core/src/ducks/queue.ts#L129-L139) replaces the waiting turn. [The session 162–195](packages/core/src/ducks/session.ts#L162-L195) resolves its spec early and reports a dropped turn outside normal settlement. [The prompt 543–581](packages/core/src/core.ts#L543-L581) is prepared before admission. A suggestion can displace a pending question or a queued turn can start after a grant changes.

**Recommendation** Specify priority, allowed coalescing and visible refusals. Include the queue in the file map. Recheck grants before execution and clean up on drop, timeout, clear, revoke and unload. Test one running question, a waiting question and a new suggestion for the same duck.

### K6 · Bind permissions and cancellation to the actual connection · 🔴 Blocker

**Reviewer lens** `egm-codebase-details` · **Design lines** [610–645](design_draft.md#L610-L645), [652–654](design_draft.md#L652-L654), [725](design_draft.md#L725), [913](design_draft.md#L913)

[Authentication 194–205](packages/core/src/client/connection.ts#L194-L205) accepts a client surface that defaults to web. [Local transport 36–44](packages/app/src/pipe.ts#L36-L44) also attaches a client. [Abort 269–295](packages/client/src/socket.ts#L269-L295) settles the local promise. [A result limit 176](packages/contracts/src/limits.ts#L176) alone cannot bound the input of `coding.answer`.

**Recommendation** Define eligible authenticated transports and browser origins, including an absent Origin. Bind the principal, room, window, expiry and request IDs at the host. Bound incoming payloads and match remote cancellations. Keep answers and cancellation moving under full load. Test ineligible peers, wrong-window answers, expired tickets and late cancellation.

### K7 · Serialize file comparisons and writes under one identity · 🔴 Blocker

**Reviewer lens** `egm-codebase-details` · **Design lines** [617](design_draft.md#L617), [631–632](design_draft.md#L631-L632), [645](design_draft.md#L645), [668](design_draft.md#L668), [678](design_draft.md#L678), [685](design_draft.md#L685), [913](design_draft.md#L913)

[The save path 61–71](packages/core/src/files.ts#L61-L71) checks the old text separately from the write. [Containment 287–302](packages/contracts/src/watch-paths.ts#L287-L302) checks the physical location but returns the resolved input path. Two path names may identify one file. The room equivalent appears in I7.

**Recommendation** Name the shared identity for existing paths, aliases and new files. Recheck access and expected content within the same ordered operation for all Duccs writers. State the limits of protection against unrelated disk writers. Race two saves based on the same text and require one conflict without losing either draft.

### K9 · Make the packaged test duck runnable · 🔴 Blocker

**Reviewer lens** `egm-codebase-details` · **Design lines** [521–525](design_draft.md#L521-L525), [729–731](design_draft.md#L729-L731), [858–859](design_draft.md#L858-L859), [910–913](design_draft.md#L910-L913)

[The existing end-to-end test 65–70](packages/app/src/e2e.test.ts#L65-L70) uses [a scripted child 20–34](packages/app/src/child.ts#L20-L34) with a fixed answer. [The release build 43–55](scripts/build-core.ts#L43-L55) compiles `index.ts`. Removing the deterministic provider from production leaves the packaged test without a specified driver.

**Recommendation** Specify an isolated fixture driver, its registration and expected tool calls. Give the launch command with disposable `DUCK_CORE_OUT`, `DUCK_CORE_ROOT=$out/share/duck/root` ([desktop launcher 73–91](apps/desktop/src-tauri/src/shell.rs#L73-L91)), [DUCK_DATA_DIR and DUCK_CONFIG_DIR 42–45](packages/app/src/data-dir.ts#L42-L45). Verify the shipped assets with a clean profile. Use the running app for visual comparisons and isolated data for destructive checks.

### I6 · Set executable limits and guarantee reply progress · 🟡 Major

**Reviewer lens** `egm-implementation-readiness` · **Design lines** [616–630](design_draft.md#L616-L630), [638–648](design_draft.md#L638-L648), [718–723](design_draft.md#L718-L723), [799–802](design_draft.md#L799-L802), [817–827](design_draft.md#L817-L827), [913–914](design_draft.md#L913-L914)

The [existing constants 61–96](packages/contracts/src/limits.ts#L61-L96) cover some transfers and turns. New slots, worker count, retained revisions, deadlines and parser budgets are unspecified. A reply counted as new work may wait behind the request it must finish.

**Recommendation** Specify value, unit, scope, owner, overflow and release for every new budget. Let authenticated answers and cancellations settle pending work at capacity. Test the limit, one over it, a cancelled subscriber and cleanup after 100 calls.

### I7 · Protect the roster during a layout save · 🟡 Major

**Reviewer lens** `egm-implementation-readiness` · **Design lines** [575](design_draft.md#L575), [624](design_draft.md#L624), [658–668](design_draft.md#L658-L668), [684–692](design_draft.md#L684-L692)

[The room store 68–77](packages/core/src/rooms/rooms.ts#L68-L77) reads and rewrites a room. [Roster changes 115–124](packages/core/src/rooms/rooms.ts#L115-L124) use that same record. A version for layout alone cannot protect a membership edit made against an older copy. [Document storage 109–143](packages/core/src/storage/documents.ts#L109-L143) supplies no expected version check for these writes.

**Recommendation** Specify the layout schema and one atomic update rule covering every room writer. State which conflicting write the host refuses, how the user recovers and what survives restart. Race two saves and a roster change, then verify membership and the winning layout.

### I9 · Distinguish a failed post from a lost response · 🟡 Major

**Reviewer lens** `egm-implementation-readiness` · **Design lines** [630](design_draft.md#L630), [652–654](design_draft.md#L652-L654), [672](design_draft.md#L672), [682–683](design_draft.md#L682-L683), [718–721](design_draft.md#L718-L721)

[Posting 67–80](packages/core/src/operations/rooms.ts#L67-L80) writes before wake completion. Retaining a draft after a lost acknowledgement can lead to a second post with a consumed capture.

**Recommendation** Define the stable send identity, recovery of the original message ID and when to clear the draft. Disconnect immediately before and after append. Require a single accepted post in both retry cases.

### I10 · Publish expected fixture results and release criteria · 🟡 Major

**Reviewer lens** `egm-implementation-readiness` · **Design lines** [838–859](design_draft.md#L838-L859), [867–868](design_draft.md#L867-L868), [910–916](design_draft.md#L910-L916)

“Known” values do not identify the actual symbol, selected offsets, stop, local, bytes, output, trap or report totals. A matrix with an unavailable entry for every failed action can conceal an unacceptable release.

**Recommendation** Specify exact expected fixture values, permitted differences by platform, the minimum language and action matrix, and which failures block release. Keep experimental actions clearly labeled.

### I11 · Separate phase 2 decisions from phase 1 instructions · 🟡 Major

**Reviewer lens** `egm-implementation-readiness` · **Design lines** [872–897](design_draft.md#L872-L897), [901–904](design_draft.md#L901-L904)

The native adapter trial lacks an adoption or rejection rule. Project identity, consent duration, executable choice, permitted arguments, invalidation and shutdown are not settled. The [task contract 259–265](packages/contracts/src/plugin.ts#L259-L265) and [host unload 192–219](packages/core/src/plugins/host.ts#L192-L219) use synchronous cleanup functions.

**Recommendation** Specify the phase 2 decision gate and native operation contracts, including revocation and teardown. Keep phase 1 independent. Record the fallback if the candidate client fails the Linux or macOS checks. Show how the host awaits child termination or verifies it by a deadline.

### K10 · Update the shared fakes alongside the contracts · 🟡 Major

**Reviewer lens** `egm-codebase-details` · **Design lines** [539–540](design_draft.md#L539-L540), [574–589](design_draft.md#L574-L589), [626](design_draft.md#L626), [640–647](design_draft.md#L640-L647)

Required fields affect [core 391–500](packages/core/src/testing.ts#L391-L500), [capability 323–438](plugins/capabilities/src/test-support.ts#L323-L438), [driver 38–89](plugins/driver-model/src/index.test.ts#L38-L89) and [tool 57–66](packages/contracts/test/tools.test.ts#L57-L66) fixtures. [Fake surfaces 129–143](plugins/capabilities/src/test-support.ts#L129-L143) and [HTML fixtures 56–72](plugins/capabilities/src/html/testing.ts#L56-L72) copy selected fields. The browser mock [duplicates renaming 685–697](apps/web/src/connection/mock.ts#L685-L697), [ignores the room in file operations 797–809](apps/web/src/connection/mock.ts#L797-L809) and [publishes empty schemas 1257–1282](apps/web/src/connection/fixture.ts#L1257-L1282).

**Recommendation** List the affected factories and mark required and optional fields. Carry producer identity, provide real grant schemas and reuse production validation. Give two simulated windows distinct transport identities over one server state.

### K11 · Turn research choices into release decisions · 🟡 Major

**Reviewer lens** `egm-codebase-details` · **Design lines** [619](design_draft.md#L619), [627](design_draft.md#L627), [768–827](design_draft.md#L768-L827), [838–857](design_draft.md#L838-L857), [872–904](design_draft.md#L872-L904), [914](design_draft.md#L914)

[The editor 48–84](apps/web/src/files/code.ts#L48-L84) loads syntax and word suggestions today. A package list cannot establish which combinations of server, compiler, debugger, allocator, target and browser work together. This affects the thresholds in I6 and the fixtures in I10.

**Recommendation** Record the tested tool versions, supported actions, resource measurements and stop and collector values for each admitted combination. State what ships when any individual proof fails. Apply the same rule independently to the later native trial.

### W1 · Set threadRoot on the reply · 🟡 Major

**Reviewer lens** `egm-style` · **Design lines** [735–738](design_draft.md#L735-L738)

“That root’s `threadRoot`” points to a field generally absent from the root. [The existing reply filter 1181–1184](apps/web/src/App.tsx#L1181-L1184) matches on its ID.

**Recommendation** Write “Set `threadRoot` on each reply, resolution change and reattachment to the root message’s `id`.”

### W2 · Give revocation its own expected outcome · 🟡 Major

**Reviewer lens** `egm-style` · **Design lines** [652–654](design_draft.md#L652-L654), [729–731](design_draft.md#L729-L731)

“Original scoped answer or a visible failure” admits a result after revocation. The later acceptance check rejects it.

**Recommendation** Allow a window switch to retain the original destination. Reject late replies after revocation, clearing, disconnect or a new session. Give each rejection an explicit cause.

### W3 · Name the existing grant and identity · 🟡 Major

**Reviewer lens** `egm-style` · **Design lines** [529–532](design_draft.md#L529-L532), [536](design_draft.md#L536), [593–594](design_draft.md#L593-L594), [696–699](design_draft.md#L696-L699)

The [C++ tutor 27–32](plugins/market/definitions/ducks/cpp-tutor.yaml#L27-L32) grants Canvas with the JSON renderer. [Capability 218–225](packages/contracts/src/duck.ts#L218-L225) already has an ID.

**Recommendation** Preserve the existing capability ID. Say that each duck stores its values in its own grant and move “exercise” to the `json-render` title field on the Canvas grant.

### W4 · Say what sharing by default does · 🟡 Major

**Reviewer lens** `egm-style` · **Design lines** [701–703](design_draft.md#L701-L703)

“Context sharing is visible by default” can mean showing a control or sending the context automatically.

**Recommendation** State that the chip previews the revision and range sent to eligible ducks. Removing it omits this context. Explain what remains in quotes, watched files and separate permissions.

### W10 + K12 · Resolve visual conflicts and assign ownership of Output · 🟡 Major

**Reviewer lens** `egm-codebase-details` and `egm-style` · **Design lines** [714–717](design_draft.md#L714-L717), [918–933](design_draft.md#L918-L933)

The editor, half-width, Pages and Debug images show Chat, Files and Pages in the room. The Memory, Heap and Capabilities images change the rail, tabs and header. “Any drift” gives the reviewer no rule for the difference. Output appears in the images without a clear owner in the file inventory.

**Recommendation** Specify which images govern the room and which govern the panels. Reuse [the theme 222–224](packages/ui/src/theme.ts#L222-L224). Name the owner of Output, access state and each control. Compare type, spacing, focus and selection at the stated sizes. Require a reachable icon wherever an old mock hides a panel.

### W5 · Give the first proof an expected result · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [462–465](design_draft.md#L462-L465), [838–841](design_draft.md#L838-L841), [847–848](design_draft.md#L847-L848)

“Correct type” and “a local value” leave the pass condition unstated.

**Recommendation** Select the second occurrence of the field in `main.cpp` after editing `record.hpp`. Compare the type, range and local value at the marked stop with explicit fixture values before expanding coverage.

### W6 · Name both builds and the isolated path · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [507–508](design_draft.md#L507-L508), [910](design_draft.md#L910)

“Both release builds,” “external binary receipts” and “isolated output directory” leave commands or paths implicit.

**Recommendation** Name `build:web`, `build:desktop` and `plugins/coding/toolchains.lock.json`. Set `DUCK_CORE_OUT` to a new, disposable output location before the packaged-core command.

### W7 · Name the negotiation and change operations · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [610–614](design_draft.md#L610-L614)

“The first call” and “the last call” imply an invocation order.

**Recommendation** Say that `coding.connect` negotiates version and supported actions. `coding.changed` reports a change that may trigger a suggestion.

### W8 · Identify when the LSP client is added · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [669–671](design_draft.md#L669-L671), [768](design_draft.md#L768)

The checkout currently offers [word completion 56–70](apps/web/src/files/code.ts#L56-L70). “Existing LSP client” can send readers looking for a dependency that step 5 introduces.

**Recommendation** Use “Bind the CodeMirror LSP client added in step 5 to the language worker.”

### W9 · State the collector prerequisites · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [811–813](design_draft.md#L811-L813), [820](design_draft.md#L820)

“Compatible builds” obscures the distinction between collecting a profile and reading a saved report.

**Recommendation** Name the [wasm-memprof requirements](https://github.com/kateinoigakukun/wasm-memprof#limitations) for V8 and recognized allocator names. Verify a known workload and report collection unavailable when it fails. Keep import independent.

## Review evidence

Three independent reviewers read their assigned personas and all 476 lines. The readiness and codebase reviewers applied the implementation standard. The style reviewer used its own rubric. The source audit checked all 105 existing modification targets and 80 proposed creations. The visual audit compared the seven linked mockups. The release builds, provider combinations and future interface remain untested. Direct npm pages for LLVM Core and the native DAP candidate were unavailable. The review used [upstream LLVM documentation](https://github.com/seo-rii/wasm-llvm) and the indexed description of [the candidate client](https://www.npmjs.com/package/%40hy-sde-org/dsh-dap?activeTab=versions) for limited corroboration.

The 33 reviewer observations appear in 29 entries. Joined headings preserve both IDs. The higher severity applies where a missing decision prevents implementation or verification of the affected path. I5 and I8 were major findings in the readiness review. K1 and K8 showed what prevents the corresponding checks from passing. W10 was a wording nit. K12 also found a missing panel owner.

Two checks confirmed the implementation concerns. After an empty room view list and a patch, the client still held its original registration. A full snapshot removed it. In ten pairs of simultaneous saves with identical expected text, both calls reported success in every pair and only one draft remained per file. A stale serial save was refused. These tests used synthetic registrations and disposable project files.

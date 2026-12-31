# Consolidated review of agent coding in Duccs

**Original verdict.** The reviewed draft was ready for a focused C++ experiment and fell short of implementation readiness for the full IDE. [All 18 actions now have design changes and acceptance checks](#after-the-review).

[Reviewed text](design_draft.md) · [Design resolutions and browser evidence](#after-the-review) · 24 December 2026 · 5 stages · 9 independent reviews · 18 actions

The most consequential gap is what happens between asking a question and getting an answer. In isolated checks a notification displaced a waiting question, a retry duplicated an already stored message and two concurrent saves both reported success despite losing one edit. A correct type lookup also depends on unsaved headers, even if the selected file never changed. These failures affect whether the developer can trust what a duck says about the code.

**Keep the approved direction.** Extend the existing Files editor, mounted conversation, Pages directory and capability SDK. Keep settings per duck and let the module define the schema and editor. Package the browser tools at build time. Try browser LLDB and WAMR first. Native tools on Linux and macOS remain a separate second phase.

| Priority | Actions | What they affect |
| --- | --- | --- |
| 🔴 10 blockers | A1–A10 | Correctness, data preservation or the ability to build and verify the affected feature |
| 🟡 7 major findings | A11–A17 | Suggestions, visual integration, release criteria, limits, debugger ownership, report integrity and evidence for trade-offs |
| 🟢 1 nit | A18 | Traceability and vocabulary |

## Recommended order

1. **Settle the contract for a question.** Specify access, room and window identity, captured program inputs, admission and retry in A1–A4. Keep attempts separate from accepted messages. A developer who sends the same words twice on purpose should get two messages.
2. **In parallel, test the browser toolchain.** Use A9–A10 for an isolated, offline C++ test. Validate the actual debugger before committing to the remaining package combinations. Start with an edited header and a source file. Write down the expected type, range, breakpoint, local and bytes before the run.
3. **Connect the existing application.** Use A5–A8 for safe saves, module configuration, page titles and one review thread. Exercise the [first working example](design_draft.md#L462-L469) with the same chat and Files instances at full and half width. Switch files during the answer. Retry after a lost reply. Revoke access in a separate run.
4. **Expand one action at a time.** Run the fixtures for C, C++, Rust and Zig. Use A11–A16 to decide which actions can ship. A successful C++ stop proves that case alone. A17–A18 make the reasons and coverage auditable.

Each blocker applies to its own implementation or release check. The early feasibility work can proceed while those decisions are made.

## 🔴 Blockers

### A1 · Check access before execution and define what remains visible

Removing the editor context chip leaves a separate route for saved content through watched files. A captured question can outlive a grant. [Wake hooks 131–154](packages/core/src/hooks/bus.ts#L131-L154) can time out or fail. A private answer can still enter conversation history and the inspector. See [185–204](design_draft.md#L185-L204), [633–637](design_draft.md#L633-L637), [696–705](design_draft.md#L696-L705).

Show which recipients get each kind of evidence with the chip on and off, blind mode, explicit quotes, watched files and separate grants. Resolve the owning grant once per check. Recheck membership, grant, consent and expiry before the first model or driver call, retries and delivery. Test revocation while queued, a failing hook, a denied listener and later access through history, inspection and replay. Distinguish losing access from switching windows.

### A2 · Define the browser connection and room boundary

[A client-supplied surface 194–205](packages/core/src/client/connection.ts#L194-L205) does not prove which window sent a request. [Unscoped Files operations 9–14](packages/core/src/operations/workspace.ts#L9-L14) combine watched paths. A reply queued behind the work it must finish can stall a full connection. See [230–261](design_draft.md#L230-L261), [610–645](design_draft.md#L610-L645).

Document one versioned exchange from `coding.connect` and capture to post, `plugin.request`, answer, cancellation and disconnect. Include eligible transports and origins, host-issued IDs, expiry, payload limits and errors. Bind access to the room. Refuse ambiguous and incompatible calls. Saturate all read slots, send a wrong-window reply, then cancel one read and finish the others.

### A3 · Capture the complete program behind the answer

An unchanged `main.cpp` can mean something different after an unsaved edit to `record.hpp`. Checking the active revision and file path alone can validate a wrong answer. See [174–184](design_draft.md#L174-L184), [768–784](design_draft.md#L768-L784).

Give the [CodeMirror workspace](https://github.com/codemirror/lsp-client/blob/main/src/workspace.ts#L28-L98) one owner for document synchronization. Use Files buffers, including those in inactive tabs. Identify saved and overlaid dependencies, diagnostics, effective flags, target and tool versions at capture. Change only a header before send and while queued in two windows. Return evidence for the captured inputs or an explicit stale result.

### A4 · Keep one posted message and one outcome per accepted question

[The queue 129–139](packages/core/src/ducks/queue.ts#L129-L139) can replace a waiting question with a notification. A failed reply can also leave a committed question that the composer offers to send again. See [190–209](design_draft.md#L190-L209), [630–636](design_draft.md#L630-L636).

Give each logical send a durable retry identity. Recover its original message after a lost acknowledgement. Clear the draft on acceptance and report later failures separately. Preserve accepted questions in order per conversation, bound admission and coalesce only eligible notifications. Test a busy duck, two questions, a suggestion, an intentional repeat, a retry and cleanup on every exit.

### A5 · Prevent two successful saves from losing an edit

Two simultaneous [file saves 61–71](packages/core/src/files.ts#L61-L71) can both pass the same content check. A layout saved through the current room update path could also overwrite a roster change because [membership 115–124](packages/core/src/rooms/rooms.ts#L115-L124) writes the whole room. See [617](design_draft.md#L617), [631–632](design_draft.md#L631-L632), [658–668](design_draft.md#L658-L668), [678–685](design_draft.md#L678-L685).

Order saves to the same physical file through one owner. Check authorization and expected content inside that operation. Cover aliases, exclusive creation and changes from disk. Merge room edits against the latest version in one operation shared by all room writers. Test concurrent saves to one file, a roster edit during a layout update and simultaneous grant edits. Preserve the losing draft and report a conflict.

### A6 · Complete the existing capability SDK and its live update path

A plugin can register multiple capabilities. A grant stores one duck’s settings. The current view requires a tab and [room snapshots 125–139](packages/client/src/store.ts#L125-L139) preserve old registrations. A settings-only plugin or a replacement under the same ID has no complete path to an open window. See [142–158](design_draft.md#L142-L158), [527–562](design_draft.md#L527-L562), [684](design_draft.md#L684).

Keep the capability ID and extend [the existing operation contract 164–165](packages/contracts/src/services.ts#L164-L165). Show a settings editor and a panel without tabs, including serialized metadata, browser exports, validation, Save, Cancel and Reset. Specify ownership and generation changes. Update shared fixtures. Replace and remove a plugin with both forms open, checking bundled fallback, teardown and the old tab renderer.

### A7 · Make a migrated page title survive real creation, editing and rollback

[Markdown 11–28](plugins/capabilities/src/markdown/tab.ts#L11-L28) can reject a missing title before a default is used. A deliberate rename can stay unpinned. The duck editor reads the stored configuration directly from a snapshot, which can bypass a migration in the registry. See [160–168](design_draft.md#L160-L168), [564–606](design_draft.md#L564-L606).

Specify one title policy for all four producers and all readers. Show the C++ tutor’s `exercise` title on the Canvas grant for `json-render`. Distinguish generated titles, renames, pins, fallback, Reset, unknown modules and disputed ownership. Load the four bundled ducks, create real Pages with and without titles and repeat after save, rollback and restart.

### A8 · Keep a discussion attached to one expression and one root

Offsets with an exclusive end do not determine where a range belongs after reload. [Dispatch 575–581](packages/core/src/core.ts#L575-L581) also drops the reply root before [the session 479–486](packages/core/src/ducks/session.ts#L479-L486) could use it. See [211–228](design_draft.md#L211-L228), [733–758](design_draft.md#L733-L758).

Define boundary and newline mapping, fingerprint, rename evidence and ambiguity. On every reply, resolution or reattachment, set `threadRoot` to the root message’s `id`. Check revisions and retry keys while appending to the existing ordered log. Test a reply racing reattachment, repeated text, emoji, CRLF, undo, restart, log clearing and a duck reply after capture expires.

### A9 · Prove one browser toolchain before making it a prerequisite

The first build check requires a plugin, workers and examples described later. The SDK checkpoint already expects a dock. [Development startup 16–21](package.json#L16-L21) also invokes the web build. Adding a download to that path could make startup depend on the network. See [80–84](design_draft.md#L80-L84), [477–525](design_draft.md#L477-L525), [561–562](design_draft.md#L561-L562), [788–809](design_draft.md#L788-L809).

Use “Duccs build” for packaging and “project build” for compiling the developer’s code. Keep development startup offline. Put the smallest plugin, worker and C++ project in the first build test. Run the browser LLDB and WAMR trial alongside the SDK work. Record compatible compiler, sysroot, debugger, JavaScript and worker versions, flags, profiles and digests. Give each following checkpoint a runnable command and prerequisites.

### A10 · Publish and verify the whole offline installation

[Vite 28](apps/web/vite.config.ts#L28) empties `dist`, [the shared module build 12–35](apps/web/scripts/build-shared.ts#L12-L35) writes into it and [the packaged core 37–55](scripts/build-core.ts#L37-L55) clears another output directory. The release binary and the scripted test child have different entry points. An old browser cache could mask an incomplete release. See [498–525](design_draft.md#L498-L525), [729–731](design_draft.md#L729-L731), [910–915](design_draft.md#L910-L915).

Define one verified set, a runtime file list and a switch that preserves the last usable release. Include `build:web` and `build:desktop`. Specify an isolated packaged launch, deterministic local duck and its expected calls. Start with an empty cache, then rebuild offline. Compare deployed hashes, block external tool requests and test a failed bundle, corrupt asset and rollback.

## 🟡 Major findings

### A11 · Bind automatic suggestions to an authorized event

A failure has no posted question to authorize a lookup. A burst of diagnostics can crowd out other work or suppress a different window’s failure. See [206–209](design_draft.md#L206-L209), [718–721](design_draft.md#L718-L721).

Show how `coding.changed` identifies the event a developer has opted into for each window, project, target, program revision or run, and duck. Define allowed evidence, expiry, grouping, recovery and suppression. Test a shifted line, a recurring error, two divergent windows and an error cascade.

### A12 · Keep the existing room and its live views when moving a panel

Two mock families give different instructions for the room header, typography and navigation. The same screenshot can hide a remounted editor or conversation. See [121–140](design_draft.md#L121-L140), [656–692](design_draft.md#L656-L692), [918–933](design_draft.md#L918-L933).

Assign one reference to the shell and others to specific controls. Identify where Output and access status live. Preserve the mounted chat, composer, editor and Pages directory. Require a reachable icon on collapse. Compare before and after moves, plugin removal and restoring a wide layout after half-width use.

### A13 · Distinguish a successful prototype from a releasable browser IDE

A C++ example can pass while every semantic action for another language is disabled. [Rubrc](https://github.com/oligamiq/rubrc) requires isolation even in single-memory mode. [Browser LLDB and WAMR](https://github.com/seo-rii/wasm-idle#browser-lldb-debug-runtime) document a different set of tested browser and compiler combinations. See [273–281](design_draft.md#L273-L281), [786–809](design_draft.md#L786-L809), [838–859](design_draft.md#L838-L859).

Declare the reference browsers and machines and the minimum passing actions by language. Give literal expected ranges, types, stops, local values, bytes, output and collector totals. Check Pages under the same isolation settings. Record failures that delay release separately from unavailable experiments. Add tracing only for a demonstrated gap.

### A14 · Set limits that the release tests can measure

The [existing transfer and turn limits 61–96](packages/contracts/src/limits.ts#L61-L96) leave open how many workers, pinned revisions and requests Duccs can retain. The plan still needs memory and report parsing limits. See [370–372](design_draft.md#L370-L372), [616–627](design_draft.md#L616-L627), [913–914](design_draft.md#L913-L914).

Publish limits, units, scope and overflow behavior. Measure installation size, transferred bytes, time to the expected field completion, build and first stop, memory and input latency. Test each boundary, a cancellation during a shared read and cleanup after 100 requests and ten session cycles.

### A15 · Keep debugger control and native consent explicit

Ordering execution commands does not choose which window can issue them. A watched folder does not define consent to run local tools. See [321–350](design_draft.md#L321-L350), [701–705](design_draft.md#L701-L705), [870–904](design_draft.md#L870-L904).

Define project attachment, one controller per session, authorized observers, independent frame selection, takeover and disconnect. Resume during a pending read. Keep native tools on Linux and macOS in phase 2. Specify consent, approved root, binary and arguments, revocation, shutdown, adapter acceptance and fallback.

### A16 · Show what an allocation report can establish

A standalone report may have no matching build. The site that allocates the most memory over time may retain zero bytes at exit. See [311–319](design_draft.md#L311-L319), [811–827](design_draft.md#L811-L827).

Separate import from [wasm-memprof collection](https://github.com/kateinoigakukun/wasm-memprof#limitations). Check V8 and allocator names before enabling collection. Specify import identity, verified source mapping, units, aggregation, ranking and ties. Compare a sampled report, an older checkout and conflicting rankings in the panel and the duck’s answer.

### A17 · Ground the choice of editor in the work each option would require

The comparison suggests differences in speed or integration effort without reporting measurements. The document already explains why keeping Files preserves the conversation and editor state. See [403–411](design_draft.md#L403-L411), [428](design_draft.md#L428), [445–446](design_draft.md#L445-L446).

Identify what each candidate supplies, the code Duccs would keep or replace and the costs left open. Describe what Theia, Code OSS and native build integrations would reuse. Keep the reasons for the current choice separate from unmeasured rankings.

## 🟢 Nits

### A18 · Make the brief and vocabulary traceable

The goal table covers 42 numbers, but the original numbered list is missing. A reader also has to infer when channel and room, inspector, event and input describe different things. See [42–55](design_draft.md#L42-L55), [170–204](design_draft.md#L170-L204), [803](design_draft.md#L803).

Link the source brief or use stable outcome names and tests. Define channel and room, tool provider, wake, turn, replay and evidence identity at first use. Distinguish program inspection from agent history and the hook’s replacement text from the original event.

## Coverage of the design’s ten goals

These checks connect the review to the named outcomes in the [goal table](design_draft.md#L42-L55). They are proposed acceptance checks. The original list behind the 42 numbers is unavailable, so the review cannot certify that mapping.

| Goal in the design | Example acceptance check | Actions |
| --- | --- | --- |
| [One browser workspace](design_draft.md#L46) | Keep a draft, selection, undo and duck-created page while moving chat at 720 × 820. Reject a conflicting save while retaining both edits. | A5, A12 |
| [Language intelligence](design_draft.md#L47) | Edit only the header. Require a type-specific completion and matching definition, references and diagnostics. | A3, A9, A13 |
| [Debugging](design_draft.md#L48) | Stop in a nested call. Step in, over and out, switch frames, read known bytes and resume during a pending read. | A9, A13–A15 |
| [Heap and allocations](design_draft.md#L49) | Compare peak, retained and cumulative bytes with an established collector. Mark any value the collector cannot establish. | A13, A16 |
| [Questions and suggestions](design_draft.md#L50) | Send while another turn runs. Change windows, lose a reply and admit a failure notification without replacing a question. | A1–A4, A11 |
| [Range discussion](design_draft.md#L51) | Select the second `len`. Reply, reattach, resolve and reopen. Delete the target and verify the stale state. Keep source unchanged by comments. | A8 |
| [Shared evidence](design_draft.md#L52) | Check the developer and the authorized duck see the same stop. Ensure the denied window cannot obtain a live result or inspect restricted history. | A1–A3, A15 |
| [Reuse](design_draft.md#L53) | Show the browser compiler and debugger working from packaged assets and record which upstream actions failed. | A9–A10, A13, A17 |
| [Capability settings](design_draft.md#L54) | Edit one of two independent grants. Replace a plugin while connected. Verify that a duck can publish a correctly titled page after migration. | A6–A7 |
| [Verifiable delivery](design_draft.md#L55) | Repeat the packaged run with no external tool requests. Compare the served app against the designated mock at each size. | A9–A10, A12–A14, A18 |

## Traceability Matrix

Each observation has one primary action. The 80 IDs below point to 76 entries in the five reports. In the readiness report four entries each join two reviewers’ findings on the same defect. An action carries the most serious verified consequence of the findings grouped under it. The counts describe work to do, so repeated reports of a defect never increase its priority.

The first review and second look cover the entire document. The comprehension review spans both ranges. The critique covers [lines 1–459](design_draft.md#L1-L459) and readiness covers [lines 460–935](design_draft.md#L460-L935). D, S and F denote the design, structure and style reviews. I, K and W denote readiness, codebase details and implementation style.

| Action | [5 · Architecture](zoom_out_report.md) | [6 · Comprehension](comprehension_report.md) | [7 · Critique](critic_report.md) | [8 · Second look](intermediate_zoom_out_report.md) | [9 · Readiness](implementation_readiness_report.md) |
| --- | --- | --- | --- | --- | --- |
| **A1** | [Z6](zoom_out_report.md#L55) | [C1](comprehension_report.md#L15) | [D2](critic_report.md#L23) | [X1](intermediate_zoom_out_report.md#L15) [X3](intermediate_zoom_out_report.md#L31) | [W2](implementation_readiness_report.md#L175) [W4](implementation_readiness_report.md#L191) |
| **A2** | [Z4](zoom_out_report.md#L39) | [C2](comprehension_report.md#L23) | — | [X5](intermediate_zoom_out_report.md#L47) | [I3](implementation_readiness_report.md#L31) [K6](implementation_readiness_report.md#L87) [W7](implementation_readiness_report.md#L223) |
| **A3** | [Z2](zoom_out_report.md#L23) | [C4](comprehension_report.md#L39) | [D1](critic_report.md#L15) | [X2](intermediate_zoom_out_report.md#L23) | [W8](implementation_readiness_report.md#L231) |
| **A4** | [Z1](zoom_out_report.md#L15) [Z5](zoom_out_report.md#L47) | [C3](comprehension_report.md#L31) | [F7](critic_report.md#L127) | — | [I9](implementation_readiness_report.md#L127) [K5](implementation_readiness_report.md#L79) |
| **A5** | — | — | — | — | [I7](implementation_readiness_report.md#L119) [K7](implementation_readiness_report.md#L95) |
| **A6** | — | [C6](comprehension_report.md#L55) | [F3](critic_report.md#L79) [S2](critic_report.md#L95) | [X7](intermediate_zoom_out_report.md#L63) | [I1](implementation_readiness_report.md#L15) [K3](implementation_readiness_report.md#L71) [K10](implementation_readiness_report.md#L151) [W3](implementation_readiness_report.md#L183) |
| **A7** | [Z3](zoom_out_report.md#L31) | [C7](comprehension_report.md#L63) | — | — | [I2](implementation_readiness_report.md#L23) [K4](implementation_readiness_report.md#L23) |
| **A8** | — | [C5](comprehension_report.md#L47) | — | [X4](intermediate_zoom_out_report.md#L39) | [I8](implementation_readiness_report.md#L55) [K8](implementation_readiness_report.md#L55) [W1](implementation_readiness_report.md#L167) |
| **A9** | — | — | [F4](critic_report.md#L103) | — | [I4](implementation_readiness_report.md#L39) [I5](implementation_readiness_report.md#L47) [K1](implementation_readiness_report.md#L47) |
| **A10** | — | [C13](comprehension_report.md#L111) | — | — | [K2](implementation_readiness_report.md#L63) [K9](implementation_readiness_report.md#L103) [W6](implementation_readiness_report.md#L215) |
| **A11** | — | [C8](comprehension_report.md#L71) | [D3](critic_report.md#L31) | — | — |
| **A12** | [Z8](zoom_out_report.md#L71) | [C12](comprehension_report.md#L103) | — | — | [K12](implementation_readiness_report.md#L199) [W10](implementation_readiness_report.md#L199) |
| **A13** | [Z7](zoom_out_report.md#L63) | — | [D6](critic_report.md#L55) [F2](critic_report.md#L71) [F8](critic_report.md#L135) | [X6](intermediate_zoom_out_report.md#L55) | [I10](implementation_readiness_report.md#L135) [K11](implementation_readiness_report.md#L159) [W5](implementation_readiness_report.md#L207) |
| **A14** | — | [C9](comprehension_report.md#L79) | — | — | [I6](implementation_readiness_report.md#L111) |
| **A15** | — | [C11](comprehension_report.md#L95) | [D4](critic_report.md#L39) | — | [I11](implementation_readiness_report.md#L143) |
| **A16** | — | [C10](comprehension_report.md#L87) | [D5](critic_report.md#L47) | — | [W9](implementation_readiness_report.md#L239) |
| **A17** | — | — | [F1](critic_report.md#L63) [F9](critic_report.md#L143) | — | — |
| **A18** | — | [C14](comprehension_report.md#L119) [C15](comprehension_report.md#L127) | [S1](critic_report.md#L87) [F5](critic_report.md#L111) [F6](critic_report.md#L119) | — | — |

## Verification and references

### Which mock governs the room

Both references below are 1440 × 900 mockups. The headers and rails disagree. For a visual acceptance test, use the room in the left image at full width, plus [the half-width editor](.agents/plans/editor-mocks/half.png), [Pages](.agents/plans/editor-mocks/pages.png) and [Debug](.agents/plans/editor-mocks/debug.png) at 720 × 820. Use the right image and the [Heap](.agents/plans/editor-mocks/heap.png) and [Capabilities](.agents/plans/editor-mocks/modules.png) images for individual controls and data. The text takes precedence for permissions and collapse to icons.

| Shared navigation, conversation and typography | Memory panel content |
| --- | --- |
| ![Editor mock with Chat, Files and Pages](.agents/plans/editor-mocks/code.png) | ![Memory mock with a different rail and navigation](.agents/plans/editor-mocks/memory.png) |

A side-by-side screenshot can check spacing and type. Also keep references to the mounted chat log, composer and editor across a move. Confirm selection, draft, scroll, undo and active stop survive. A visually identical replacement can lose all five.

### What I verified in the checkout

I checked the design at Git blob `64669dae3009` against `main` at `f5a5f9aaedfe`. The design is a working-tree file. All 105 paths marked Modify existed. All 80 paths marked Create were unused. The 33 distinct local link destinations resolved, including seven images. Each number from 1 through 42 occurs once in the goal table. The source list is absent, so that checks the numbering only.

**233 existing tests passed across 23 files** with Bun 1.4.5, covering 678 assertions. The isolated checks below used synthetic data and existing functions. They establish behavior of the current components. No proposed browser compiler, debugger, profiler or new UI was built or tested.

| Check | Observed result | Effect on the plan |
| --- | --- | --- |
| Hold one turn, enqueue a question and offer a notification to the same conversation | The question’s drop callback ran. The notification ran after the busy turn. The [queue test 218–241](packages/core/src/ducks/router.test.ts#L218-L241) explicitly expects replacement. | Give accepted questions a different admission rule from replaceable notifications. |
| Fail one wake after [message append 67–80](packages/core/src/operations/rooms.ts#L67-L80), then repeat the same post | The first reply reported failure with one message already stored. The next succeeded with two different message IDs. | Recover the original send after a lost response or a later failure. |
| Call [turnInput 37–50](packages/core/src/ducks/input.ts#L37-L50) with no grants and a synthetic watched file | A non-blind duck received the saved content. A blind duck did not. | Explain the independent watched-file input when a developer removes a chip. |
| Give [the inspector 87–109](packages/contracts/src/engine.ts#L87-L109) a matching synthetic tool call and result | The step included the result text. [The model path 320–341](packages/core/src/ducks/tool-pipeline.ts#L320-L341) stores tool output. | Test what remains available through history separately from live window routing. |
| Try the [Markdown writer 11–28](plugins/capabilities/src/markdown/tab.ts#L11-L28) with a duck default of `notes` and check title handling | Without a title it created no page. `Draft` stayed `Draft` after a default change. A manual rename kept `pinned` false. The Canvas schema also required a title. | Preserve title origin independently of pin state and define where a default is applied. |
| Call [the file writer 61–71](packages/core/src/files.ts#L61-L71) twice concurrently with different drafts and the same expected text | Both calls reported success in all ten pairs on ten disposable files. Each file held only one of the two drafts. A sequential stale write was rejected. | Require an explicit conflict and preserve both drafts. The serial case is already [covered in the suite 24–39](packages/core/src/files.test.ts#L24-L39). |
| Start with one plugin, apply a [room snapshot 125–139](packages/client/src/store.ts#L125-L139) with no views, apply a patch, then a full snapshot | The view counts were 1, 1, 1 and 0. | Deliver changed registrations to windows that remain open. |
| Use [the test engine 158–164](packages/core/src/testing.ts#L158-L164) to compare serial and simultaneous saves | Serial roster additions kept both ducks, and two grant edits produced versions 2 and 3. Concurrent calls kept one addition and both edits reported version 2 in five runs. | Exercise the proposed layout write against a roster edit and grant saves against each other. The in-memory result does not establish production timing. |

<details>
<summary>Reproduce the existing test run from the repository root</summary>

```sh
bun test \
  packages/contracts/test/duck.test.ts \
  packages/contracts/test/message.test.ts \
  packages/core/src/ducks/input.test.ts \
  packages/core/src/client/connection.test.ts \
  packages/core/src/ducks/tool-pipeline.test.ts \
  packages/core/src/rooms/log.test.ts \
  packages/core/src/ducks/router.test.ts \
  apps/web/src/App.test.tsx \
  packages/ui/src/shell/Sidebar.test.tsx \
  packages/ui/src/shell/DuckSheet.test.tsx \
  packages/ui/src/shell/PluginTab.test.tsx \
  packages/core/src/rooms/surfaces.test.ts \
  packages/core/src/ducks/ducks.test.ts \
  packages/contracts/test/plugin.test.ts \
  packages/contracts/test/wire.test.ts \
  packages/core/src/client/commands.test.ts \
  apps/web/src/connection/socket.test.ts \
  packages/core/src/hooks/bus.test.ts \
  packages/core/src/files.test.ts \
  packages/contracts/test/tools.test.ts \
  plugins/driver-model/src/index.test.ts \
  packages/core/src/plugins/host.test.ts \
  packages/core/src/storage/documents.test.ts
```

The command reproduces the checked-in suite. I ran the eight observations separately against the current functions using synthetic inputs. They show which outcomes are possible. Production failure rates remain unknown.

</details>

<details>
<summary>Reproduce A4 with a failed wake after append</summary>

Run from the repository root. This uses an in-memory engine with the real room log and post handler. The injected failure happens during the first wake. The observed output was `false 1 true 2 2`. The numbers count stored messages after each attempt and distinct IDs after the retry.

```sh
bun --no-install -e '
import { createCommandTable } from "./packages/core/src/client/commands.ts"
import { registerRooms } from "./packages/core/src/operations/rooms.ts"
import { scriptedEngine } from "./packages/core/src/testing.ts"
import { openDocumentStore } from "./packages/core/src/storage/documents.ts"
import { openRoomLog } from "./packages/core/src/rooms/log.ts"
import { openRoomStore } from "./packages/core/src/rooms/rooms.ts"

const engine = scriptedEngine()
const documents = openDocumentStore({ engine })
const roomLog = openRoomLog({ documents })
const rooms = openRoomStore({ documents })
const commands = createCommandTable()
const room = await rooms.create({ name: "sample", duckIds: ["demo_duck"] })
let attempts = 0
registerRooms({
  commands, roomLog, rooms, engine,
  hooks: { emit: async () => ({}) },
  wake: async () => { if (++attempts === 1) throw Error("synthetic wake failure") },
})
const post = () => commands.invoke(
  "message.post", { roomId: room.id, text: "Why?" },
  { surface: "web", send: () => {}, snapshot: async () => {} },
)
const first = await post()
const initial = (await roomLog.messages(room.id)).length
const second = await post()
const messages = await roomLog.messages(room.id)
console.log(first.ok, initial, second.ok, messages.length, new Set(messages.map(m => m.id)).size)
'
```

</details>

<details>
<summary>Reproduce A5 with two drafts of the same file</summary>

Run from the repository root. The test fixture creates and cleans up a disposable folder. Row 0 tries one stale write after a completed save. Rows 1–10 attempt both saves together. Two fulfilled results and one surviving value demonstrate the gap. Scheduling may vary.

```sh
bun --no-install -e '
import { mkdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { watchRules } from "./packages/contracts/src/watch-paths.ts"
import { writeWatchedFile } from "./packages/core/src/files.ts"
import { tempProject } from "./packages/core/src/testing.ts"

const fixture = tempProject()
try {
  const data = join(fixture.root, "data")
  const work = join(fixture.root, "work")
  await Promise.all([mkdir(data), mkdir(work)])
  const rules = watchRules([work])
  async function observe(index) {
    const file = join(work, index + ".zig")
    const save = (draft, expected = "start") => writeWatchedFile(file, draft, rules, data, expected)
    await save("start", null)
    if (index === 0) await save("first")
    const calls = index === 0 ? [save("other")] : [save("first"), save("other")]
    const results = await Promise.allSettled(calls)
    return [index, results.map(result => result.status), await readFile(file, "utf8")]
  }
  console.log(await Promise.all(Array.from({ length: 11 }, (_, i) => observe(i))))
} finally {
  fixture.done()
}
'
```

</details>

### Limits of the external checks

Three npm pages were unavailable directly. The review used [YoWASP’s source documentation](https://github.com/YoWASP/clang/blob/develop/npmjs/README.md), [the upstream LLVM project](https://github.com/seo-rii/wasm-llvm) and indexed package text for [the native DAP client candidate](https://www.npmjs.com/package/%40hy-sde-org/dsh-dap?activeTab=versions). The [protocol source](https://github.com/microsoft/debug-adapter-protocol/blob/gh-pages/specification.md#L2910-L2914) confirms the memory request definition. Each adapter still needs a real read test.

No upstream example establishes support in Duccs. The review compared existing mockups, read the design and inspected current code. It made no change to the design, application, or running browser bundle.

## After the review

**All 18 findings are addressed in the [revised design](docs/designs/agent-coding.md).**
This is a design revision. The original findings, priorities and verdict above refer to the
[reviewed text](design_draft.md), which preserves the line numbers. A new independent review
and implementation tests remain open.

**What the browser proved.** The [standalone checks](reports/Agent%20coding%20in%20Duccs.md#browser-support-matrix)
ran C, C++, Rust and Zig, including source and named breakpoints, stepping, locals, stopped
memory and deliberate faults. They also exposed inconsistent C and C++ header results, a
standard-library completion crash, a Rust watch that closed the debugger and a Zig exit that required another
Continue. A C heap trial distinguished live bytes from an empty sample. The first application
test remains a C++ question from Files with an unsaved header. Verify that the evidence
travels privately and that the duck’s visible answer appears in the existing Chat view.

The last column names remaining implementation or release evidence. A successful standalone
check cannot establish support in an installed Duccs instance.

| Action | Change in the design | Evidence still needed |
| --- | --- | --- |
| A1 | [Recipient preview, access checks and protected turns](docs/designs/agent-coding.md#4-route-questions-to-the-window-that-owns-the-work) | The [memory-only adapter test](reports/Agent%20coding%20in%20Duccs.md#private-turn-experiment) passed. Test revocation, denied drivers, log contents and replay end to end. |
| A2 | [Authenticated sender and typed private operations](docs/designs/agent-coding.md#4-route-questions-to-the-window-that-owns-the-work) | Reject a wrong owner, invalid origin, cross-room path and incompatible peer. Settle reads under saturation. |
| A3 | [All open buffers, dependency versions and invalidation](docs/designs/agent-coding.md#8-prove-language-intelligence-and-builds-one-language-at-a-time) | Reproduce stale dependencies and the [completion abort](reports/Agent%20coding%20in%20Duccs.md#standard-library-check) through Files and two windows with queued questions. Suppress results from the old worker. |
| A4 | [Receipt, ordered manual turns and separate notifications](docs/designs/agent-coding.md#4-route-questions-to-the-window-that-owns-the-work) | Lose the acknowledgement, restart, retry and deliberately repeat a question. Check one outcome per recipient. |
| A5 | [One operation for each competing save](docs/designs/agent-coding.md#5-refactor-the-current-workspace-around-the-existing-panels) | Race aliases, new files, layouts, roster changes and grant drafts. |
| A6 | [Keep the SDK and reload its contributions](docs/designs/agent-coding.md#2-extend-the-capability-sdk-in-place) | Install and replace a module with a panel and settings but no tabs. Keep unrelated drafts and legacy tabs. |
| A7 | [One migration for all page writers](docs/designs/agent-coding.md#3-move-existing-page-names-without-losing-them) | Test all four bundled definitions through creation, rename, ambiguity, save, restart and rollback. |
| A8 | [Mapped selection and durable thread root](docs/designs/agent-coding.md#7-attach-discussion-to-code-without-writing-to-the-file) | Compare both views across edits, a racing reply, reattachment, expiry and clear. |
| A9 | [Runnable checkpoints and browser trial](docs/designs/agent-coding.md#buildable-checkpoints) | The tool trial ran outside Duccs. Verify the first C++ question, anchored answer and matching debugger stop through the existing shell. |
| A10 | [Verified installation and rollback](docs/designs/agent-coding.md#1-manage-tool-packages-during-the-build) | [All 78 trial inputs](reports/Agent%20coding%20in%20Duccs.md#additional-build-inputs) passed a clean fetch and offline reuse. The verifier rejected corrupted inputs. Exercise the actual packaged core and rollback. |
| A11 | [Event-specific opt-in and recovery](docs/designs/agent-coding.md#6-connect-the-coding-plugin-to-the-existing-application) | Test bursts, shifted lines, recurrence, two windows and cancellation. |
| A12 | [Shared shell and reference priorities](docs/designs/agent-coding.md#visual-and-interaction-checks) | Compare running screens and component identities across moves, collapse, plugin loss and width changes. |
| A13 | [Language fixtures and release criteria](docs/designs/agent-coding.md#10-write-the-project-fixtures-and-integration-tests) | Repeat the [four language cases](reports/Agent%20coding%20in%20Duccs.md#browser-support-matrix) on both reference machines. Verify Rust analysis, Zig diagnostics and exit, C++ completion, Pages and per-action availability. |
| A14 | [Limits and measurable release budgets](docs/designs/agent-coding.md#verification-plan) | Investigate Zig’s first stop above 12 seconds and [clangd’s allocation failure](reports/Agent%20coding%20in%20Duccs.md#standard-library-check). Measure worker usage separately from linear capacity, then check limits, latency and cleanup in the app. |
| A15 | [Controller, native consent and teardown](docs/designs/agent-coding.md#11-add-native-providers-in-phase-2) | In phase 2 prove adapter compatibility, transfer, revocation and child shutdown on Linux and macOS. |
| A16 | [Collector coverage, report identity and ranking](docs/designs/agent-coding.md#9-debug-in-the-browser-with-lldb-and-wamr-first) | [Six C snapshots](reports/Agent%20coding%20in%20Duccs.md#heap-snapshots) matched the workload at rate 1. Verify imports, unmodified programs and identical ranking and unavailable metrics in the panel and duck. |
| A17 | [Workbench alternatives and costs](docs/designs/agent-coding.md#who-owns-the-workspace) | The rationale uses existing integration points. A performance ranking would need comparative trials. |
| A18 | [Goals and acceptance checks](docs/designs/agent-coding.md#goals) | Use the named goals as the reference. The original numbered list was unavailable for independent checking. |

# Goldfish Review Report

## Stage 6 · Comprehension test

**Target** [Reviewed text](design_draft.md) · [Current design](docs/designs/agent-coding.md) · feature lines 1–459 and implementation lines 460–935 · Re-Implementation Standard.

**Verdict** A new engineer could implement incompatible sharing and request rules while following the document. These two decisions affect both the browser and the Duccs process.

| 🔴 Blockers | 🟡 Major findings | 🟢 Nits |
| --- | --- | --- |
| 2 | 11 | 2 |

## Prioritized Findings

### C1 · What reaches a duck when a developer sends a question · 🔴 Blocker

**Reviewer lens** `egm-comprehension` · **Design lines** [185–204](design_draft.md#L185-L204), [238–255](design_draft.md#L238-L255), [394–397](design_draft.md#L394-L397), [633](design_draft.md#L633), [696–705](design_draft.md#L696-L705)

A memory-only grant could allow a chosen 256-byte range, any range at the selected stop or no read without Context. A blind duck with an explicitly pinned selection is similarly ambiguous. [Ordinary input 37–50](packages/core/src/ducks/input.ts#L37-L50) already adds saved watched files to non-blind turns. Removing the chip can stop sharing unsaved edits while leaving that saved text in the prompt.

**Recommendation** Show effective access for each grant combination, blind mode, chip removal, deliberate quotes and proactive suggestions. Name the scope of each read, the resulting prompt, the recipient and the visible disclosure. Include the existing [tool-result commit 320–341](packages/core/src/ducks/tool-pipeline.ts#L320-L341) and [history reader 87–109](packages/contracts/src/engine.ts#L87-L109) when describing retention.

### C2 · How the host and browser agree on a private request · 🔴 Blocker

**Reviewer lens** `egm-comprehension` · **Design lines** [176–204](design_draft.md#L176-L204), [238–247](design_draft.md#L238-L247), [541](design_draft.md#L541), [610–630](design_draft.md#L610-L630), [718–731](design_draft.md#L718-L731)

Naming five operations does not tell two teams what to send. A replay test introduces a “ticket” without tying it to the capture, post, turn or request. [The operation API 421–428](packages/contracts/src/operation.ts#L421-L428) requires both schemas. The proposed `coding.ts` has yet to supply them.

**Recommendation** Give one complete exchange with version negotiation, permitted action IDs, payloads, replies and explicit failures. Name who issues each ID, when it expires, how a cancellation is acknowledged and what an older peer does. Include `plugin.request` and a mismatched reply.

### C3 · What “send succeeds” means · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [185–193](design_draft.md#L185-L193), [257–261](design_draft.md#L257-L261), [630](design_draft.md#L630), [652–654](design_draft.md#L652-L654), [672](design_draft.md#L672)

[A post 67–80](packages/core/src/operations/rooms.ts#L67-L80) writes the message before waiting for turns. [Its response 183–193](packages/contracts/src/operation.ts#L183-L193) carries no message ID. If a later step fails, the developer may still have a draft for a question that is already in the room.

**Recommendation** Describe the acknowledgement that clears the draft, loss of that acknowledgement, retries of a consumed capture and recovery of an already posted question. A retry must not duplicate a message or turn.

### C4 · Which version determines a type · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [113–119](design_draft.md#L113-L119), [176–184](design_draft.md#L176-L184), [200–204](design_draft.md#L200-L204), [265–285](design_draft.md#L265-L285), [769–784](design_draft.md#L769-L784)

A pinned selection in `main.cpp` can survive an edit to `record.hpp` that changes its type. Matching only the active file can reuse a stale answer. The plan also leaves the interval between pinning and sending open.

**Recommendation** Define which project inputs and settings the pin covers, when the snapshot is taken and when the server or cache must say stale. Walk through changing only a header before send and while queued.

### C5 · When a discussion still points to the same expression · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [213–228](design_draft.md#L213-L228), [735–758](design_draft.md#L735-L758)

Offsets are precise. A “unique” match has no comparison rule. An insertion at an endpoint, a nearby change, a rename or a duplicate may produce different results. [Messages 22–36](packages/contracts/src/message.ts#L22-L36) have a thread root but no stated review version.

**Recommendation** Show persisted anchor fields, normalization, context width, boundary association and proof of identity after rename. Give outcomes for replacement, undo and ambiguity. State which actions increment the root version and whether a reply conflicts with reattachment.

### C6 · What a plugin without tabs must export · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [144–158](design_draft.md#L144-L158), [527–562](design_draft.md#L527-L562), [696–705](design_draft.md#L696-L705)

[A browser view 13–23](packages/contracts/src/view.ts#L13-L23) receives a tab and [the view module 54–60](packages/contracts/src/view.ts#L54-L60) requires a default renderer. The new editor and panel keys have no example connecting a registration, a serializable description and a loaded component.

**Recommendation** Show a working registration contract for a settings-only contribution and a panel without a tab. Include ID scope, exports, draft data, validation errors, Save, Cancel and teardown. Explain how an existing tab-only module continues to load.

### C7 · Which page name and which defaults win · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [160–168](design_draft.md#L160-L168), [457–458](design_draft.md#L457-L458), [566–605](design_draft.md#L566-L605)

[Renaming a page 196–201](packages/contracts/src/room.ts#L196-L201) can leave `pinned` false. That flag cannot identify whether a person chose the title. The screen during a conflict and the source used by Reset are unspecified. The [C++ tutor 27–32](plugins/market/definitions/ducks/cpp-tutor.yaml#L27-L32) has a Canvas grant configured for `json-render`.

**Recommendation** Give before-and-after examples for an existing rename, unknown producer, two owners and a disputed title. Define what is displayed and saved, how to resolve a conflict and whether Reset uses module or Settings defaults. Name the exact Canvas field.

### C8 · Where a suggestion gets its authority · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [206–209](design_draft.md#L206-L209), [610–618](design_draft.md#L610-L618), [636](design_draft.md#L636), [719–721](design_draft.md#L719-L721)

A new failure has no `message.post` to bind its context. Two windows can report different problems at an identical path and line. A line can move while the underlying diagnostic persists.

**Recommendation** Describe how `coding.changed` binds a window and evidence to a turn. Define the cause key, recovery signal and allowed reads. Show same-cause, shifted-line, second-target and recurrence examples.

### C9 · When resource limits take effect · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [190–204](design_draft.md#L190-L204), [240–245](design_draft.md#L240-L245), [370–372](design_draft.md#L370-L372), [386](design_draft.md#L386), [616–627](design_draft.md#L616-L627), [723](design_draft.md#L723), [913–914](design_draft.md#L913-L914)

[Existing limits 61–96](packages/contracts/src/limits.ts#L61-L96) bound some work. They do not decide how many workers or pins are admitted, how long an evidence request or native session survives, or what happens to a queued question at expiry.

**Recommendation** Document defaults, units and scope for each new ceiling. Explain wait, refuse, cancel and eviction outcomes, including who releases the last subscriber. Give expected results at and just above each limit.

### C10 · How an imported heap report is identified and ranked · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [73](design_draft.md#L73), [178](design_draft.md#L178), [316–319](design_draft.md#L316-L319), [351–360](design_draft.md#L351-L360), [811–827](design_draft.md#L811-L827), [853–857](design_draft.md#L853-L857)

A saved report can lack a Duccs run, build, workload or source map. The site that allocated the most over time may retain nothing at exit. Two readers can rank the same input differently.

**Recommendation** Define unknown provenance, source-link eligibility, units, aggregation keys, default sort and tie order per metric. Include an import with missing metadata and one where cumulative and retained rankings differ.

### C11 · What attaches a project and grants native trust · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [113–119](design_draft.md#L113-L119), [380–386](design_draft.md#L380-L386), [701–705](design_draft.md#L701-L705), [770](design_draft.md#L770), [872–887](design_draft.md#L872-L887), [913](design_draft.md#L913)

A watched folder, an attached browser project and a trusted native target each allow different actions. How to select files, handle another window, revoke consent, or construct the third “without permission” test window remains unclear.

**Recommendation** Describe attachment and detachment, input selection and the authority of each window. Give the project identity, persistence and invalidation rules for phase 2 consent. State which actions require a fresh decision.

### C12 · Which part of each mock is authoritative · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [123–140](design_draft.md#L123-L140), [679–684](design_draft.md#L679-L684), [920–933](design_draft.md#L920-L933)

[Editor](.agents/plans/editor-mocks/code.png) and [half width](.agents/plans/editor-mocks/half.png) use Chat, Files and Pages. [Memory](.agents/plans/editor-mocks/memory.png), [Heap](.agents/plans/editor-mocks/heap.png) and [Capabilities](.agents/plans/editor-mocks/modules.png) change the header, navigation and typography. The prototype [disables browser tools 155–157](.agents/plans/editor-mocks/studio.js#L155-L157) and [offers a duck run control 183](.agents/plans/editor-mocks/studio.js#L183). The design specifies test-qualified browser tools and developer control.

**Recommendation** State which image governs the shared shell at each width. Mark older panel content and simulated behavior separately. Keep icons visible on collapse and require the same mounted chat and editor after a move.

### C13 · How to reproduce the release check safely · 🟡 Major

**Reviewer lens** `egm-comprehension` · **Design lines** [490–503](design_draft.md#L490-L503), [519–525](design_draft.md#L519-L525), [838–841](design_draft.md#L838-L841), [858–868](design_draft.md#L858-L868), [910–914](design_draft.md#L910-L914)

The instructions require an isolated output directory but the example omits `DUCK_CORE_OUT`. [The current build script 31–41](scripts/build-core.ts#L31-L41) clears the chosen output before building. The test duck, separate data directory, browser session and path for passing offline mode to sync are assumed.

**Recommendation** Document a reproducible launch with isolated output, config and data, a deterministic local duck and a fresh browser. Distinguish the packaged instance from the running app by their asset identities. Show how to enforce offline sync and detect an external request.

### C14 · Where the numbered requests come from · 🟢 Nit

**Reviewer lens** `egm-comprehension` · **Design lines** [42–55](design_draft.md#L42-L55)

The goal table references all 42 numbers. Neither the design nor the [linked research](reports/Agent%20coding%20in%20Duccs.md) contains the numbered source list.

**Recommendation** Link a stable numbered brief, or make the named outcomes the traceable requirements. A numeric count alone cannot demonstrate coverage.

### C15 · Which terms describe the same thing · 🟢 Nit

**Reviewer lens** `egm-comprehension` · **Design lines** [95–110](design_draft.md#L95-L110), [194–209](design_draft.md#L194-L209), [633–637](design_draft.md#L633-L637), [704](design_draft.md#L704), [803](design_draft.md#L803)

Channel and room, model and tool provider, wake, turn, fan-out, blind mode and replay lack a short bridge for readers. “Existing stop and value types” can be mistaken for [the agent inspector 337](packages/contracts/src/operation.ts#L337).

**Recommendation** Define each term when its effect first matters. Point the LLDB adapter to the program types proposed in step 2. Keep the agent activity inspector distinct.

## Review evidence

The reviewer read the persona, standard, both sections, the research, the interactive mock, all seven images and the current contracts, dispatch, Files, page and build sources. The findings measure what a new reader can reproduce. The browser tool packages were not executed. Future source paths describe proposed owners.

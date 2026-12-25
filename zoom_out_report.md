# Goldfish Review Report

## Stage 5 · Initial architecture review

**Target** [Reviewed text](design_draft.md) · [Current design](docs/designs/agent-coding.md) · lines 1–935 · Zoom-Out Standard.

**Verdict** Two gaps can defeat the main workflow. A queued question can be lost, and a convincing answer can describe a different program even when the active file has the same revision.

| 🔴 Blockers | 🟡 Major findings | 🟢 Nits |
| --- | --- | --- |
| 2 | 4 | 2 |

## Prioritized Findings

### Z1 · Protect queued questions from replacement · 🔴 Blocker

**Reviewer lens** `egm-zoom-out` · **Design lines** [190–209](design_draft.md#L190-L209), [634–636](design_draft.md#L634-L636), [648–654](design_draft.md#L648-L654)

A duck is busy. Window A posts a question, then a diagnostic or window B offers another turn. [The queue 129–139](packages/core/src/ducks/queue.ts#L129-L139) replaces the waiting callback. [The session 177–195](packages/core/src/ducks/session.ts#L177-L195) reports interruption without running the normal [settlement hook 242–249](packages/core/src/ducks/session.ts#L242-L249). The room can still acknowledge the post. A snapshot released only by that hook can remain pinned.

**Recommendation** Extend the existing queue with explicit admission rules. Retain each accepted manual question and its origin in order. Allow redundant notifications to replace one another. Bound the queue, report refusal, and release every pin exactly once on rejection, interruption or completion. Exercise this sequence across two windows.

### Z2 · Identify the project state behind a language result · 🔴 Blocker

**Reviewer lens** `egm-zoom-out` · **Design lines** [113–119](design_draft.md#L113-L119), [174–184](design_draft.md#L174-L184), [200–203](design_draft.md#L200-L203), [768–776](design_draft.md#L768-L776), [847–848](design_draft.md#L847-L848)

A developer asks about `main.cpp`, then edits only `record.hpp`. The selected range and file revision still match, but the field type may have changed. An answer from the current language server can silently describe the newer header.

**Recommendation** Reuse the build input identity for language queries and captured questions. Include the saved and overlaid inputs, toolchain, target and effective analysis settings. Start from the [watch cursor 435–461](packages/core/src/rooms/watch.ts#L435-L461) and [open buffers 33–48](apps/web/src/files/use-files.ts#L33-L48). A cache hit must match that input set. Otherwise return a stale result. Add a header-only change to the two-file test.

### Z3 · Make migrated page names usable at creation · 🟡 Major

**Reviewer lens** `egm-zoom-out` · **Design lines** [160–168](design_draft.md#L160-L168), [566–570](design_draft.md#L566-L570), [581–596](design_draft.md#L581-L596), [602–606](design_draft.md#L602-L606)

The [surface writer 175–184](packages/core/src/rooms/surfaces.ts#L175-L184) prefers a supplied title. [Canvas 207–211](packages/contracts/src/surface.ts#L207-L211), [HTML 63–67](plugins/capabilities/src/html/surface.ts#L63-L67) and [Website 55–60](plugins/capabilities/src/website/show-page.ts#L55-L60) demand one on ordinary new tab paths. [Markdown 11–29](plugins/capabilities/src/markdown/tab.ts#L11-L29) also requires a title and writes a tab directly. Preserving a setting can therefore leave its value unused.

**Recommendation** Specify a single precedence rule for an explicit title, a grant default and a fallback. Let the producing grant supply an omitted name before rejecting the request. Apply this rule to both writers and cover the two omitted files. After migration create real pages with explicit, missing and ambiguous titles, then edit, pin and reload.

### Z4 · Close the unscoped Files path · 🟡 Major

**Reviewer lens** `egm-zoom-out` · **Design lines** [113–119](design_draft.md#L113-L119), [624](design_draft.md#L624), [631–632](design_draft.md#L631-L632), [654](design_draft.md#L654)

The plan requires channel-specific paths and also preserves the old behavior for calls that omit the channel. [Current operations 9–14](packages/core/src/operations/workspace.ts#L9-L14) combine every watch list for [reads and writes 44–56](packages/core/src/operations/workspace.ts#L44-L56). Absence of a field does not establish the caller’s authority.

**Recommendation** Derive an allowed room from the authenticated request or an unambiguous host binding. Refuse ambiguous calls and give older clients a specific upgrade response. Share [the path checks 314–337](packages/contracts/src/watch-paths.ts#L314-L337) with Files and tools. Include omitted-room, wrong-room and legitimate old-client cases.

### Z5 · Separate message acceptance from turn completion · 🟡 Major

**Reviewer lens** `egm-zoom-out` · **Design lines** [185–204](design_draft.md#L185-L204), [257–261](design_draft.md#L257-L261), [630](design_draft.md#L630), [672](design_draft.md#L672)

[Posting a message 67–80](packages/core/src/operations/rooms.ts#L67-L80) appends it before running the hooks and awaiting the ducks. A wake failure or disconnect can leave a durable question and a draft ready for retry. A one-use capture identifies the snapshot but cannot identify a retried send.

**Recommendation** Define when the post is accepted. Give one logical send a stable identity, bind its capture to the resulting message, and let a retry recover that same outcome. Report later turn failures separately. Test loss of the acknowledgement after append, then a retry and a second intentional send of the same text.

### Z6 · Resolve tool ownership once per authorization check · 🟡 Major

**Reviewer lens** `egm-zoom-out` · **Design lines** [576–579](design_draft.md#L576-L579), [626](design_draft.md#L626), [637](design_draft.md#L637), [718](design_draft.md#L718)

The plan calls `toolSources` authoritative. [Duck resolution 135–157](packages/core/src/ducks/resolve.ts#L135-L157) builds that map from the grants at resolution time. [Core 288–298](packages/core/src/core.ts#L288-L298) reloads current grants and [the tool pipeline 139–156](packages/core/src/ducks/tool-pipeline.ts#L139-L156) checks ownership again. A grant change during a turn can pair an old owner with a new configuration.

**Recommendation** Return the capability ID and configuration together from the live grant lookup. Derive the displayed map from the same selection rule. Revalidate the original owner before returning data, and test reordering, replacement and removal during a request.

### Z7 · Keep optional tracing outside the debugger proof · 🟢 Nit

**Reviewer lens** `egm-zoom-out` · **Design lines** [300–304](design_draft.md#L300-L304), [788–806](design_draft.md#L788-L806)

No required journey relies on checkpoint tracing. The plan already makes it conditional, and a trace cannot prove source stepping. An extra execution mode would increase the number of artifacts and results a developer must distinguish.

**Recommendation** Keep the condition explicit in the work list. Record a concrete failing use case before adding instrumentation. Preserve the shared-read requirement in the [research 36](reports/Agent%20coding%20in%20Duccs.md#L36) and test subscriber cancellation independently.

### Z8 · Assign each mock a clear visual scope · 🟢 Nit

**Reviewer lens** `egm-zoom-out` · **Design lines** [123–134](design_draft.md#L123-L134), [918–933](design_draft.md#L918-L933)

[Editor](.agents/plans/editor-mocks/code.png), [half width](.agents/plans/editor-mocks/half.png), [Pages](.agents/plans/editor-mocks/pages.png) and [Debug](.agents/plans/editor-mocks/debug.png) share Chat, Files and Pages. [Capabilities](.agents/plans/editor-mocks/modules.png), [Memory](.agents/plans/editor-mocks/memory.png) and [Heap](.agents/plans/editor-mocks/heap.png) show a different top bar, rail and workspace sidebar. A whole-screen comparison gives competing instructions.

**Recommendation** Use the first family for navigation and typography around the panels. Limit the other three to panel contents and actions. Preserve [the existing room shell 1593–1616](apps/web/src/App.tsx#L1593-L1616) and the newer collapse-to-icon rule. Verify the same chat, composer and editor survive a move.

## Review evidence

The independent reviewer read the complete design, the standard, project documentation, [the earlier research 1–67](reports/Agent%20coding%20in%20Duccs.md#L1-L67), the interactive mock and all seven reference images. Repository checks used the checkout at `f5a5f9aaedfe`. The research justifies sharing identical reads, so the initial suggestion to defer them was withdrawn. The optional trace remains a sequencing note. This review does not establish runtime support.

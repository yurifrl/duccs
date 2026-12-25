# Goldfish Review Report

## Stage 8 · Second architecture review

**Target** [Reviewed text](design_draft.md) · [Current design](docs/designs/agent-coding.md) · lines 1–935 · Zoom-Out Standard.

**Verdict** Both initial blockers stand. Preserving the queue still leaves a permission check too early. Recording a project revision still leaves the unsaved contents of an inactive tab at risk.

| 🔴 Blockers | 🟡 Major findings | 🟢 Nits |
| --- | --- | --- |
| 2 | 4 | 1 |

## Prioritized Findings

### X1 · Recheck access before sending any queued input · 🔴 Blocker

**Reviewer lens** `egm-zoom-out` · **Design lines** [190–209](design_draft.md#L190-L209), [625–637](design_draft.md#L625-L637), [648–654](design_draft.md#L648-L654), [718–721](design_draft.md#L718-L721)

Z1, Z5–Z6, C1, C3, C8–C9 and D3 converge on one lifecycle. [Core 543–581](packages/core/src/core.ts#L543-L581) prepares text and [the session 162–195](packages/core/src/ducks/session.ts#L162-L195) resolves the duck before admission. [The hook bus 132–154](packages/core/src/hooks/bus.ts#L132-L154) skips timed-out or failed handlers. A previously authorized excerpt could reach the first model or driver call after revocation, before any tool checks access.

**Recommendation** Keep the immutable origin with the accepted question. Have the host recheck the current duck, membership, grants, consent and expiry at execution, retry and result delivery. Hooks can add permitted text. Explicitly fail unavailable context. Make one component responsible for acknowledgement, admission and release, including dropped, silent and interrupted turns. Test revocation and hook timeout behind a busy turn.

### X2 · Keep unsaved dependencies when their editor view closes · 🔴 Blocker

**Reviewer lens** `egm-zoom-out` · **Design lines** [113–119](design_draft.md#L113-L119), [176–184](design_draft.md#L176-L184), [200–204](design_draft.md#L200-L204), [265–270](design_draft.md#L265-L270), [676–678](design_draft.md#L676-L678), [768–776](design_draft.md#L768-L776)

Z2, C4 and D1 need more than a project identifier. [Files 37–48](apps/web/src/files/use-files.ts#L37-L48) retains tab state while [the editor 15–41](apps/web/src/files/FileEditor.tsx#L15-L41) destroys a view on path change. [CodeMirror’s default workspace](https://github.com/codemirror/lsp-client/blob/main/src/workspace.ts#L110-L145) removes the file when closed.

**Recommendation** Use the [workspace extension](https://github.com/codemirror/lsp-client/blob/main/src/workspace.ts#L28-L98) over Files. Give one client ownership of document synchronization and let the worker host the server. Use the same input set for analysis, builds and captures. Edit an unsaved header, switch to the source, ask and edit only the header again. Require the captured answer or a stale result.

### X3 · Enforce the audience decision in storage and inspection · 🟡 Major

**Reviewer lens** `egm-zoom-out` · **Design lines** [238–261](design_draft.md#L238-L261), [388–397](design_draft.md#L388-L397), [633–637](design_draft.md#L633-L637), [696–705](design_draft.md#L696-L705), [725](design_draft.md#L725)

C1, C11 and D2 remain open even if a tool omits its room-visible part. [The model path 320–341](packages/core/src/ducks/tool-pipeline.ts#L320-L341) stores output. [The inspector 82–94](packages/core/src/operations/rooms.ts#L82-L94) retrieves [tool arguments and output 87–109](packages/contracts/src/engine.ts#L87-L109) through a [query 332–336](packages/contracts/src/operation.ts#L332-L336) available to [web and CLI 124–126](packages/contracts/src/operation.ts#L124-L126). [The handshake 194–207](packages/core/src/client/connection.ts#L194-L207) does not give each window a separate user identity.

**Recommendation** State what a local operator, another window, a room listener and a duck may inspect. Define the missing permission in the third-window fixture. Apply the decision at commit and retrieval, then test a synthetic byte read through progress, history, inspection, CLI and replay.

### X4 · Keep the root through the ordinary reply path · 🟡 Major

**Reviewer lens** `egm-zoom-out` · **Design lines** [51](design_draft.md#L51), [213–228](design_draft.md#L213-L228), [630–636](design_draft.md#L630-L636), [672](design_draft.md#L672), [735–758](design_draft.md#L735-L758)

C3 and C5 also apply to [the thread reply callback 1747–1750](apps/web/src/App.tsx#L1747-L1750). [The host 67–80](packages/core/src/operations/rooms.ts#L67-L80) stores `threadRoot`. [Dispatch 575–581](packages/core/src/core.ts#L575-L581) omits it when requesting the duck turn. [The session 479–486](packages/core/src/ducks/session.ts#L479-L486) only posts a threaded response if the root reaches it.

**Recommendation** Propagate the existing root from the triggering message. Use one acknowledgement and draft policy for the composer and thread replies. Test a human follow-up and an ordinary duck answer after the live capture expires from both entry points. Keep unrelated new annotations independent.

### X5 · Let replies finish admitted jobs at full capacity · 🟡 Major

**Reviewer lens** `egm-zoom-out` · **Design lines** [257–261](design_draft.md#L257-L261), [610–629](design_draft.md#L610-L629), [638–644](design_draft.md#L638-L644), [913](design_draft.md#L913)

C2, C9 and Z5 intersect when every available slot is awaiting `coding.answer`. The design already avoids strict arrival ordering. A limit that charges each answer another slot can recreate the same deadlock.

**Recommendation** Reuse the [private sender and lifetime 166–179](packages/core/src/client/connection.ts#L166-L179) through [registered operations 169–175](packages/core/src/client/commands.ts#L169-L175). Let authenticated replies and cancellations settle their own pending jobs without another admission. Fill every slot, cancel one subscriber and require all other legitimate replies to complete.

### X6 · Make the packaged experiment a release decision · 🟡 Major

**Reviewer lens** `egm-zoom-out` · **Design lines** [273–281](design_draft.md#L273-L281), [374–378](design_draft.md#L374-L378), [422–437](design_draft.md#L422-L437), [462–479](design_draft.md#L462-L479), [788–809](design_draft.md#L788-L809), [838–841](design_draft.md#L838-L841), [910–915](design_draft.md#L910-L915)

D6, F2, C13 and Z7 distinguish an early proof from release. Conditional action testing and a two-file C++ example reduce risk. The plan can still label a different language unavailable across the board. [Rubrc](https://github.com/oligamiq/rubrc) needs isolation in both memory modes. [The debugger](https://github.com/seo-rii/wasm-idle#browser-lldb-debug-runtime) offers a private-memory profile. Their requirements differ.

**Recommendation** Specify required actions, target environments and acceptable resource use. Prove the packaged example offline with Pages before expanding the matrix. Record what delays release and what remains experimental. Keep checkpoint tracing conditional.

### X7 · Extend the existing capability identity · 🟢 Nit

**Reviewer lens** `egm-zoom-out` · **Design lines** [144–157](design_draft.md#L144-L157), [529–537](design_draft.md#L529-L537)

C6 and F3 concern ownership. [Capability 218–225](packages/contracts/src/duck.ts#L218-L225) and [RegisteredCapability 83–91](packages/contracts/src/wire.ts#L83-L91) already carry an ID. The text could be read as introducing another identifier for the same concept.

**Recommendation** Say how panel and editor keys belong to that ID and how [the existing loader 40–103](packages/ui/src/shell/PluginTab.tsx#L40-L103) resolves exports. Demonstrate one settings-only and one panel registration.

## Review evidence

The reviewer read the full target and the [initial architecture](zoom_out_report.md), [comprehension](comprehension_report.md) and [feature critique](critic_report.md) reports. The design was unchanged. Suggested mitigations in those reports remain proposals.

Z3 and C7 still need one page-title rule. Z4 still conflicts with the legacy file path. C12 adds behavior conflicts to the two visual references in Z8. The [research 36–42](reports/Agent%20coding%20in%20Duccs.md#L36-L42) supports shared reads and a single debugger controller. Controller ownership still needs an explicit rule in the design.

The review included the linked research, README, mock sources, seven images, Gortex source checks and upstream documentation. Direct npm pages for YoWASP, LLVM Core and the candidate native DAP client were unavailable. The upstream projects and indexed package descriptions provided partial corroboration. This review makes no claim of toolchain compatibility.

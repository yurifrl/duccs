# Goldfish Review Report

## Stage 7 · Feature critique

**Target** [Reviewed text](design_draft.md) · [Current design](docs/designs/agent-coding.md) · lines 1–459 · Feature Specification Standard and style review.

**Verdict** The alternatives requirement is met. Six design issues and three wording issues affect decisions or acceptance tests. The main risks concern the identity and audience of evidence, authority over running sessions, and the minimum browser release.

| 🔴 Blockers | 🟡 Major findings | 🟢 Nits |
| --- | --- | --- |
| 0 | 9 | 8 |

## Prioritized Findings

### D1 · Carry the full set of analysis inputs with a question · 🟡 Major

**Reviewer lens** `egm-design` · **Design lines** [69](design_draft.md#L69), [116–117](design_draft.md#L116-L117), [176–184](design_draft.md#L176-L184), [200–204](design_draft.md#L200-L204), [267–281](design_draft.md#L267-L281)

A change in `record.hpp` can alter the type or diagnostics in unchanged `main.cpp`. Two language results can match every field in the proposed identity table and still disagree.

**Recommendation** Bind results to the project input and configuration revisions, including unsaved dependencies. Keep the diagnostic actually shown when the question was sent or report it unavailable. Test a header-only edit during a queued turn.

### D2 · Define who can read the result after delivery · 🟡 Major

**Reviewer lens** `egm-design` · **Design lines** [185–204](design_draft.md#L185-L204), [238–261](design_draft.md#L238-L261), [388–397](design_draft.md#L388-L397), [443–445](design_draft.md#L443-L445)

A private browser response can become a shared message, progress update or later inspector entry. [ToolResult 29–34](packages/contracts/src/tools.ts#L29-L34) separates model output and room content. [Progress 265–267](packages/core/src/client/connection.ts#L265-L267) is broadcast, a [spoken reply 601–606](packages/core/src/core.ts#L601-L606) can wake listeners, and [recent messages 623–635](packages/core/src/core.ts#L623-L635) can inform later turns.

**Recommendation** Classify excerpts, logs, values and bytes by where they can appear. Preview the recipients and retention before sending. Test one authorized duck, an unprivileged listener and another window across progress, history, replay, inspection and explicit publication. State that already disclosed content cannot be recalled.

### D3 · Give automatic suggestions a source and a limit · 🟡 Major

**Reviewer lens** `egm-design` · **Design lines** [50](design_draft.md#L50), [190–209](design_draft.md#L190-L209), [238–245](design_draft.md#L238-L245), [257–261](design_draft.md#L257-L261)

Only a posted message binds context to a turn. A diagnostic can trigger a suggestion without one. The proposed key can merge failures from different targets and still create an unbounded burst across locations and ducks.

**Recommendation** Specify a scoped opt-in event with window, project, target, input or run and eligible duck. Apply revocation and expiry. Group related failures and bound pending suggestions. Prioritize manual questions and test one error cascade in two divergent windows.

### D4 · Give each debugger session a controller · 🟡 Major

**Reviewer lens** `egm-design` · **Design lines** [72](design_draft.md#L72), [177](design_draft.md#L177), [240–247](design_draft.md#L240-L247), [254](design_draft.md#L254), [259–260](design_draft.md#L259-L260), [336–350](design_draft.md#L336-L350), [383–386](design_draft.md#L383-L386)

Serializing commands leaves control ownership open. Two windows can select different frames or try to control the same native session. A shared frame selection could change the meaning of a queued read.

**Recommendation** Adopt the [research proposal 42](reports/Agent%20coding%20in%20Duccs.md#L42) of one controller and authorized observers, or explicitly choose isolated sessions. Define takeover, loss of the controller and frame selection per observer. Resume while a read from another frame is pending.

### D5 · Handle imported reports with unknown origins · 🟡 Major

**Reviewer lens** `egm-design` · **Design lines** [49](design_draft.md#L49), [73](design_draft.md#L73), [178](design_draft.md#L178), [316–319](design_draft.md#L316-L319), [351–360](design_draft.md#L351-L360)

An imported report can lack a Duccs build, workload or run. A source path may point to an older checkout. Declaring a missing metric unknown does not establish where the data came from.

**Recommendation** Give each import its own identity. Record only verified associations and label unknown metadata. Require a verified mapping before presenting a link as the current source. Test both an older checkout and a report with no build metadata.

### D6 · Define what phase 1 must deliver · 🟡 Major

**Reviewer lens** `egm-design` · **Design lines** [47–48](design_draft.md#L47-L48), [273–281](design_draft.md#L273-L281), [364–378](design_draft.md#L364-L378), [422–437](design_draft.md#L422-L437)

Keeping unsupported actions unavailable is prudent. Without a minimum browser and language matrix, a small example can pass even if every semantic feature for another language fails. [Rubrc](https://github.com/oligamiq/rubrc) documents isolation requirements for both memory modes. [The upstream debugger](https://github.com/seo-rii/wasm-idle#browser-lldb-debug-runtime) documents a limited desktop Chromium and toolchain combination.

**Recommendation** Name the minimum browser, OS, machine and mandatory actions per language. Distinguish failure that delays a release from failure of an experimental action. Set criteria for footprint, peak memory, cold completion and build time. Include Pages in the decision when a tool needs isolation.

### F1 · Separate trade-offs from measured comparisons · 🟡 Major

**Reviewer lens** `egm-style` · **Design lines** [403–406](design_draft.md#L403-L406), [411](design_draft.md#L411), [428](design_draft.md#L428)

“Save the most work,” “strongest argument,” “mature” and “fastest route” imply comparative evidence. The [research report 67](reports/Agent%20coding%20in%20Duccs.md#L67) records no integration or performance benchmark.

**Recommendation** Write that Theia supplies debug views Duccs would otherwise integrate, and that CodeMirror preserves Files and the mounted conversation. Name the Code OSS features and native build tools each option would reuse.

### F2 · Name the first measurable completion · 🟡 Major

**Reviewer lens** `egm-style` · **Design lines** [434–437](design_draft.md#L434-L437)

“First useful completion” has no timing endpoint. “Tool downloads” could mean a packaging operation or a browser request to Duccs.

**Recommendation** Measure from opening the sample to receiving a completion containing the expected field. Time the first build from invocation to its result. Report installed bytes, browser transfer and peak worker memory separately.

### F3 · Use one name for each SDK concept · 🟡 Major

**Reviewer lens** `egm-style` · **Design lines** [54](design_draft.md#L54), [71](design_draft.md#L71), [107–111](design_draft.md#L107-L111), [144–157](design_draft.md#L144-L157)

“Module” can refer to the plugin, the capability or the browser view. That leaves the owner of the configuration uncertain.

**Recommendation** Use “A plugin registers capabilities. Each capability defines its settings, tools and panels. A grant assigns the capability and its configuration to one duck.” Install plugins, list enabled capabilities and reserve “view module” for browser code.

### S1 · Make the requirement numbers traceable · 🟢 Nit

**Reviewer lens** `egm-structural` · **Design lines** [42–55](design_draft.md#L42-L55)

The ten rows use each number from 1 through 42 once. They give no source for recovering what a number originally meant.

**Recommendation** Link the numbered brief if it exists, or use durable outcome names and tests as the references.

### S2 · Link the SDK member where it is declared · 🟢 Nit

**Reviewer lens** `egm-structural` · **Design lines** [234](design_draft.md#L234)

The link labeled `commands.define` leads to [the callable type 421–428](packages/contracts/src/operation.ts#L421-L428).

**Recommendation** Point to [the member declaration 164–165](packages/contracts/src/services.ts#L164-L165) or relabel the original link `DefineOperation`.

### F4 · Distinguish packaging from project compilation · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [80–84](design_draft.md#L80-L84), [364–368](design_draft.md#L364-L368)

“The build” has two meanings, and a browser worker is local in ordinary language.

**Recommendation** Use “The Duccs build packages the browser tools. Phase 1 starts no native IDE processes.” Call the developer’s compilation a project build.

### F5 · Introduce the evidence table by its purpose · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [172–178](design_draft.md#L172-L178)

The table identifies sources and expiration conditions. “Three different times” suggests a timeline.

**Recommendation** Use “Record which revision, stop or run each result describes and when it becomes historical.”

### F6 · Name both values passed during a wake · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [194–199](design_draft.md#L194-L199)

“The hook’s answer” and “pass it” blur the distinction between the replacement instruction and the originating event. [Core dispatch 554–580](packages/core/src/core.ts#L554-L580) currently passes the original instruction.

**Recommendation** Use the hook’s replacement input when supplied. Carry the event through `ToolContext` to model and driver calls.

### F7 · Narrow the promise about manual questions · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [206–209](design_draft.md#L206-L209)

“Always works independently” also suggests a guarantee during disconnection or expiry.

**Recommendation** Say that suggestion settings and duplicate suppression must never suppress a manual question. Describe other failures separately.

### F8 · Keep candidate languages distinct from tested support · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [273–281](design_draft.md#L273-L281)

“First supported project” implies a result before the proposed fixtures have run.

**Recommendation** Label the column “First project to test and known limits.” Reserve “supported” for a specific verified action and target.

### F9 · Describe what the alternatives actually save · 🟢 Nit

**Reviewer lens** `egm-style` · **Design lines** [445–446](design_draft.md#L445-L446)

“Little coordination” and “easy to implement” are unmeasured effort estimates.

**Recommendation** Use “Each duck controls its own session” and “Requires no range tracking across edits” as the benefits. Keep the stated costs.

## Review evidence

Three fresh reviewers read their personas and the assigned range. The design and structure reviewers used the feature standard. The style reviewer applied its own rubric. All consulted the research, mockup, desktop and half-width images and relevant linked sources. The structural check found 11 consistent tables, sequential headings and a closed diagram. The standard requires a reasoned choice among alternatives and coverage of risks. It prescribes no standalone risk heading.

The [YoWASP source documentation](https://github.com/YoWASP/clang/blob/develop/npmjs/README.md) and indexed package text supplied the information unavailable on the direct npm versions tab. The [Microsoft specification source](https://github.com/microsoft/debug-adapter-protocol/blob/gh-pages/specification.md#L2910-L2914) confirms the ReadMemory anchor that the rendered page omitted. No package or language is qualified by these checks.

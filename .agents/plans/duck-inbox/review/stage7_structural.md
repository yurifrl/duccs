# Stage 7 — Structural Goldfish Review

Target: `.agents/plans/duck-inbox/DESIGN.md`, lines 1–888.
Standard: `feature-spec-standard.md`. Template: `design_doc.md`.
Baseline: `PLAN.md` (Requirements / Decided as binding).

Scope note: `## Detailed Implementation` (line 889 onward) was read only for contradictions with lines 1–888.

## Extracted structure (evidence)

```
H1  Duck Legion (1)                        metadata: Author/Status/Date (3-5)
H2  Overview (9)
H2  The Problem (38)
H2  Goals (51)
H2  Non-Goals (95)
H2  Technical Plan (Architecture) (104)
    H3 1. System shape (106)
    H3 2. Plugins and hooks (146)
    H3 3. The duck (214)
    H3 4. From a file save to a reaction (320)
    H3 5. Tool calling (386)
    H3 6. Messages and tabs (472)
    H3 7. Duck file system and skills (613)
    H3 8. Prompt workshop (649)
    H3 9. Marketplace (670)
    H3 10. Saving for later and file editing (707)
    H3 11. Clients and settings (734)
    H3 12. Storage and data changes between releases (759)
    H3 13. Unverified claims (810)
    H3 Decisions the author made on this section (824)   <- unnumbered, stray
H2  Alternatives Considered (832)
    H3 <13 bare-titled entries> (836-888)
H2  Detailed Implementation (889)                       [out of scope]
```

Heading levels never skip (H1→H2→H3 only); all tables are well-formed; no unclosed fences. Template sections absent: `Open Questions`, `Critical User Journeys (CUJs)`, `Non-Functional Requirements`. `Additional Resources` / `Future Improvements` are optional in the template and are correctly omitted.

---

## Findings

### 1. Blocker — Missing `## Critical User Journeys (CUJs)`
Where: between `## Non-Goals` (95–102) and `## Technical Plan` (104); no CUJ section anywhere in 1–888.
What: The template defines CUJs as a mandatory section (`### CUJ N: Title` with Given / When / Then). Nothing substitutes for it. The "done criterion" bullet in Goals (55–56) and the step table in §4 (325–336) describe one flow, but neither is written as a journey with preconditions and verification criteria, and other journeys (install a skill, build a canvas tab, replay a prompt, save a surface) have no home at all.
Fix: Add `## Critical User Journeys (CUJs)` after Non-Goals, before the Technical Plan. Write at least: (a) save → mark → rendered reaction → reply; (b) install a skill and attach it to a duck; (c) a duck builds a canvas tab and you comment on an element; (d) replay a recorded change and roll the prompt back; (e) save a surface to a folder. Each with **Given / When / Then** and an observable check.

### 2. Blocker — Missing `## Open Questions`
Where: absent; `## Technical Plan` follows Non-Goals directly (104).
What: The template requires the section and says unanswered questions are retained there to stop sessions re-asking resolved ones. Its absence leaves a reader unable to tell whether questions were resolved or overlooked, and pushes the only open-claims content into §13 (`Unverified claims`, 810), which is a different thing: technical unknowns, not design questions.
Fix: Add `## Open Questions` before CUJs, stating `None — all author decisions are recorded in PLAN.md ("Open points: None"); remaining technical unknowns are tracked in §13.` If any question is genuinely open (e.g. the fan-out setting home, Finding 18), list it here instead.

### 3. Major — Missing `## Non-Functional Requirements`, although the material exists
Where: absent; the content is scattered: performance and the one-loop budget (§11, 747–752), security and framing (§6, 598–606), credentials/token (§11, 743–745), durability and rollback (§12, 765–808), offline catalog (§9, 688–695).
What: The template requires this section (omittable only if nothing is critical) and the standard's "Risks & Limits" requires failure modes, security implications and scalability limits stated together with mitigations. Scattered treatment means no single place states the limits, and no risks section exists at all.
Fix: Add `## Non-Functional Requirements` after Alternatives, with the template's three headings — Security & Privacy; Performance & Latency; Rollout & Rollback — each linking to the section that implements it, plus a short "Known limits" list (single writer, 1 MB grouped diff, one Bun process per machine, nothing runs with the window closed). Content is already written; this is relocation and cross-linking, not new design.

### 4. Major — Stray unnumbered H3 inside the numbered Technical Plan, duplicating four sections
Where: `### Decisions the author made on this section` (824–830).
What: Three defects in one block. (a) It breaks the section's own numbering convention — 1–13 are numbered, this one is not. (b) "this section" has no identifiable antecedent; it follows §13 (`Unverified claims`) but its items are not about claims. (c) Every item restates a decision already made in prose: item 1 = §10 "File editing. Decided: keep it simple" (730); item 2 = §7 "Decided: a skill's Node scripts run with Bun acting as Node" (646–647); item 3 = §6 "v1, v2, v3" (520–521) and the Alternative "Per-component canvas versions" (868–870); item 4 = §3 step 6 "One per duck per room" (314) and §4 (357).
Fix: Delete the block. If a decision register is wanted, make it `## Decisions` at H2 between Technical Plan and Alternatives, with each item pointing at its section, and remove the duplicated prose sentence from that section — one statement per decision. Do not leave an unnumbered H3 in a numbered sequence.

### 5. Major — "The core has seven parts and nothing else" contradicts the router used throughout
Where: §1 (110, plus the diagram 126–139 and the table 112–120); contradicted at §2 (193), §3 (334 via `duck.wake`), §4 (334, 367).
What: The seven listed parts are Plugin host, Hook bus, Duck registry, Room log, Engine port, Storage, Client connection. The routing step is attributed to a distinct "router" in §4 step 8 ("Ducks are chosen | router") and in the rule "Every wake … goes through the router, so this rule has one home" (367). The router is neither one of the seven parts nor a plugin registration, and the Detailed Implementation confirms it is core (`packages/core/src/ducks/router.ts`, and `docs/architecture.md — the seven parts`). An implementer cannot tell whether routing is inside the duck registry or an eighth part.
Fix: Decide one. Either (a) state that the router is part of the Duck registry (rename the row to "Duck registry (specs, resolution, routing)"), or (b) make it an eighth part and update the table, the diagram, the "seven parts" sentence and every reference. Prefer (a): routing is spec-driven and needs no new boundary.

### 6. Major — Storage ownership contradicts itself: the core cannot call a pi-durable API that §5 says nothing outside `engine-pi` may import
Where: §12 (762–770) versus §5 (455–470) and the `Engine` interface (455–462).
What: §12 says "The core opens the file once and hands it to the engine as `openNodeSqliteStorage(path, { prefix: "pi_" })`" — i.e. the core calls a pi-durable export. §5 says "Nothing outside `engine-pi` imports pi-durable" and that `engine-pi` owns the commit builder. The `Engine` port has `configure / submit / commit / signal / watch / resume` and no method that carries the connection or path, so the handoff §12 describes has no interface to travel on.
Fix: Put the handoff on the port, e.g. `openStorage(path: string): Promise<void>` (or `configure({ storagePath })`), and rewrite §12 to say the core passes the path and `engine-pi` calls `openNodeSqliteStorage` internally. Then §12 and §5 agree on who imports what.

### 7. Major — Two conflicting vocabularies for the same concept: tool replay
Where: §5 `Tool.replay: "safe" | "unsafe"` (395, used at 424–426) versus §3 "A capability also declares how its tools behave under replay: `safe`… `recorded`… or `refused`" (297–300) and §8's three behaviours (664–668).
What: The same words mean different things. In §5, `safe`/`unsafe` classify whether a call may run again after a crash. In §3, `safe`/`recorded`/`refused` classify what happens in workshop replay. §8 describes the workshop behaviour in prose with three outcomes and no field names. A tool therefore has two replay classifications with one shared enum value that means two different things, and no field carries the capability-level one.
Fix: Name them distinctly and place them once: `Tool.replayOnCrash: "idempotent" | "at-most-once"` in §5, and `Capability.replay: "real" | "recorded" | "refused"` (with the `recorded` default) in §3, and have §8 speak only in those terms. Add the capability field to the `Plugin.registers.capabilities` shape or to `Capability` (§2, 160).

### 8. Major — `answerBy` in prose, `until` in the schema
Where: §4 (373–374) "A park may carry its own `answerBy`" versus §5 `park?: { wait: WaitKey; until?: number }` (402).
What: The same park field is given two names; an implementer building from §5 will not implement what §4 promises, and "off by default" in §4 has no representation in the type.
Fix: Pick one name (`until`) and use it in both places, stating the default (`until?: number  // epoch ms; absent means no deadline`).

### 9. Major — Two owners claim the reopen path: the `app.opened` hook and the watcher
Where: §2 hook table `app.opened` (201) versus §4 "When the app is reopened, the watcher compares its change cursor…" (377–384) and §12 change records (787).
What: The hook table says the core emits `app.opened` with "the change cursor and the time away" and handlers return catch-up wakes. §4 says the watcher performs the comparison and produces the grouped changes itself. Both cannot be the trigger, and §12's cursor is stored as change records, which only the watcher reads. As written, the same catch-up can be produced twice by two mechanisms.
Fix: Choose the watcher as the owner, since it holds the cursor, and either delete `app.opened` or redefine it as a notification-only hook ("fires on start after a closed window; carries the time away") with no catch-up return. Then state in §4 that catch-up comes from the watcher's cursor compare, not from a hook.

### 10. Major — "Three renderers" versus a renderer union with four values
Where: Goals (61) and Detailed Stage 4 ("the three renderers") versus `Surface.renderer: "json-render" | "openui" | "html" | "markdown"` (509) and the tab table (525–531).
What: `markdown` is a value of the renderer field but is not one of the three renderers, has no entry in the "Two halves per renderer" table (541–544), and is registered as a tab type by the `markdown` capability (283, 530). Either the design has four renderers, or the field conflates tab type with renderer.
Fix: Drop `"markdown"` from `Surface.renderer` and render markdown as text, or add the fourth value and document its core/view halves. Keep the Goals count and the enum in agreement.

### 11. Major — `memories` is a duck field in the table but absent from `DuckSpec`
Where: table row `Knowledge | memories` (227) versus the `DuckSpec` type (236–248).
What: The normative type omits `memories`; the field table lists it beside real spec fields. Prose (269–271) says memories are a separate document (`duck-memory/<duckId>`) precisely so the spec stays author-only, so the type is arguably right and the table is wrong — but a reader diffing the two sees a missing field, and §5's `CommitUnit` comment says documents include "spec, memories" (451), reinforcing the ambiguity.
Fix: Keep `memories` out of `DuckSpec` and mark the table row explicitly: `memories — not a spec field; a separate versioned document at duck-memory/<duckId> (§3/§12)`. Do not present it in the same unqualified table as spec fields.

### 12. Major — Alternatives Considered does not follow the template's entry structure
Where: `## Alternatives Considered` and all 13 entries (832–888).
What: The template prescribes `### Alternative A: [Title]` with three bullets — **Pros**, **Cons**, **Reason for Rejection**. The document uses bare-titled H3s with two prose paragraphs ("What it was:", "Rejected by author:") and no pros or cons anywhere. The standard's Alternatives Rule requires proof that viable designs were "considered and rejected for specific, documented reasons (including … complexity, cost, performance, or scalability)" — a cost/benefit record is exactly what the missing bullets carry. Several entries are one-line assertions with no trade-off at all (841–842 "Bun, with no fallback"; 846 "both … ship, plus HTML").
Fix: Convert each entry to the template shape (`### Alternative A: …`, `* **Pros**:`, `* **Cons**:`, `* **Reason for Rejection**:`), keeping "Rejected by author" as the reason text where that is all the sources give. Add at least one pro and one con per entry — for a decision that is binding, the con is what future readers need.

### 13. Major — Two depth limits, one of them with no field
Where: §4 (366–370) "a chain past 32 wakes or past depth four" and "Duck to duck. Depth three"; §3 `limits: { maxTurns, duckCallDepth, turnTimeoutMs }` (247) and the table (233).
What: Two different numeric bounds (four and three) are stated one paragraph apart with no labels distinguishing them, and only the duck-to-duck one has a spec field (`duckCallDepth`). The causal-chain depth is not configurable anywhere in the spec and appears in no settings list (§11, 754–757). An implementer cannot tell whether "depth four" is a constant, a second field, or a misstatement of `duckCallDepth: 3`.
Fix: Name the two explicitly — `limits.duckCallDepth: 3` (call depth) and a core constant "chain depth 4" (wake chain) — state the constant's home, and use the same term ("chain" versus "call") in §3, §4 and the table.

### 14. Major — The base prompt rules have no owner
Where: §1 "What the core does not contain: … prompt text" (122–124) versus §3 resolve step 1 "The base rules ("nudge, never answer"), then `instructions`…" (304–306).
What: Resolution is a core step, and its first ingredient is prompt text that §1 says the core may not contain. The order lists base rules separately from the registered capability sections and from "anything `prompt.build` adds", so it is also unclear whether base rules arrive as a `promptSections` registration or as a core string.
Fix: State that the base rules are a bundled `promptSections` registration loaded first, and reword resolve step 1 as "the registered base section, then `instructions`…" so §1's claim holds.

### 15. Nit — `Plugin` type omits the app-version field the prose requires
Where: §2 prose "The manifest names the plugin, its version and the app version it needs" (148–149) versus the `Plugin` type (152–170), which has `id`, `name`, `version`, `view?`, `registers?`.
What: A required manifest fact has no field name in the schema; the Detailed Implementation repeats the requirement (`plugin.json` — "the app version it needs", 1063) without supplying the key.
Fix: Add `appVersion: string` (or `engines: { app: string }`) to `Plugin` and name the key in both places.

### 16. Nit — Dangling "spike 5" reference
Where: §6 (603) "which is what spike 5 asks for".
What: DESIGN.md has no numbered spikes; §13's table is unnumbered, and the only numbered spike list lives in `PLAN.md` (its Spikes table). A reader inside DESIGN cannot resolve the reference.
Fix: Replace with the claim itself ("which is what §13's published-page-in-Tauri row asks for") or cite `PLAN.md` spike 5 explicitly.

### 17. Nit — `(§8)` cited for a claim §8 does not make
Where: §3 (227) "in its own versioned document beside the spec (§8)"; also (271) "…never carry what a duck learned (§8)".
What: §8 (`Prompt workshop`) describes spec history and rollback only; it never mentions memories or a `duck-memory` document. The natural targets are §12 (documents) or §3 itself.
Fix: Change 227 to `(§3, §12)` or drop the reference; keep the 271 reference only if §8 gains a sentence about memories being outside spec history.

### 18. Nit — Goals lists three routine triggers, §3 defines four
Where: Goals (85) "a schedule, a file change or a comment" versus §3 (231, 245, 251–256) which adds `message`.
What: Internal inconsistency; PLAN.md's wording ("any trigger") does not force the shorter list, so this is a document-consistency defect, not a disagreement with the baseline.
Fix: Add "a new message" to the Goals bullet, or state in §3 that `message` is a plugin-registered kind and keep the Goals list to built-ins.

### 19. Nit — Cross-reference style is mixed, and one style has no definition
Where: "section 6" (155, 279), "section 7" (284), "section 4" (286), "section 10" (291), "section 13" (647, 883) versus "(§12)" (119, 750) versus "section 6" used for both the render catalog and the view-half build (155 vs 279).
What: Two notations for the same thing, and the `section 6` at 155 points at the build rules while 279 points at the catalog — one number, two distinct targets, so the reference is ambiguous as well as inconsistent.
Fix: Use one notation, e.g. `§6.2`, with numbered sub-parts, or spell the target ("the catalog in §6") every time. Prefer `§` throughout.

### 20. Nit — "The number is a setting" has no home
Where: §4 (360–362) "At most four ducks start per room per change without a model call (the number is a setting)".
What: §11 enumerates what the config page holds (754–757) and the number is not in it; §3's `limits` has no fan-out field; §12 has no settings table. A promised setting has nowhere to live, and §11's enumeration reads as exhaustive.
Fix: Add "the per-room fan-out cap" to the §11 config-page list (or make it a room setting and say so), and reference it from §4.

### 21. Nit — Reader-facing heading deviates from the template name
Where: `## Detailed Implementation` (889), just outside the reviewed range.
What: The template names the section `## Detailed Implementation Plan`. This is the only heading-name deviation in the document; noted for completeness because the preceding sections use the template's names exactly.
Fix: Rename to `## Detailed Implementation Plan`.

### 22. Nit — The same rule stated three times
Where: §3 (246) "the one place a duck's renderer choices live"; §3 (280) "the renderer comes from the duck's `tabs.types`, the one place it is chosen"; §6 (533–536) "`tabs.types` is the only place it lives".
What: Duplicated normative statement across two sections. Repetition of the rule invites drift when one copy is edited; the §6 version is the one with the rationale, the other two are restatements.
Fix: Keep the normative sentence in §6 (or §3) once, and have the other sites point at it ("see §6") without restating.

### 23. Nit — §13's table contradicts its own title and column headers
Where: §13 (810–814), first row.
What: The section is "Unverified claims" and the second column is "Why it is unverified", but the first row now says "**Checked 2026-12-06: it works**" and reports a passed spike. The residual unknown ("a real model provider over the network") is the only unverified part. As written, a reader scanning the table will tag the engine decision as unverified, and the column semantics are false for that row.
Fix: Split the entry: a one-line "Settled" note above the table (or a `## Verified claims` sibling) for pi-durable-on-Bun, and leave only "a real model provider over the network" as the unverified row. Each column then means what its header says.

### 24. Nit — Change records get two retention rules, and §12 defines one table
Where: §8 (656) "The last 50 change records per room" and (658) "The record itself, pruned by age"; §12 (787) "Change records | Rows with a room, a path, a diff and a time".
What: One stored table is described with a count limit in one row and an age limit in the next, without saying whether they are the same rows. An implementer must guess the pruning rule, and the numbers cannot both hold.
Fix: State the retention once — e.g. "change records: last 50 per room; reaction records: pruned by age, 30 days" — and make §8's two rows use the same two nouns as §12.

### 25. Nit — Two headings bundle unrelated topics
Where: §7 "Duck file system and skills" (613), §10 "Saving for later and file editing" (707).
What: §7 covers mounts, on-disk layout, skill install/attach/load/needs/trust, and the Bun-as-Node decision; §10 covers save targets and an unrelated file-editing decision. Section titles that name two topics make the table of contents a poor index, and invite content to keep accreting.
Fix: Either retitle to the dominant topic and move the tail out (§10 file editing to §11 with the other client behaviour, or into a small `§10.2`), or split. Low cost now, expensive to fix once sections are cited by number.

---

## Summary

| Severity | Count |
|---|---|
| Blocker | 2 |
| Major | 12 |
| Nit | 11 |
| **Total** | **25** |

Nothing else found: headings never skip levels; every table is well-formed (the escaped pipe in the `show_html` row is correct); every fenced block is closed; the goals/non-goals in 1–888 match the binding Requirements/Decided sections of `PLAN.md`; `section 13`, `§12`, `section 10`, `section 8`, `section 7`, `section 4` resolve; the "seven parts" table and diagram agree with each other; the 200-message segment, 1 MB diff, 2 s grouping ceiling and 32-wake chain numbers are used consistently; `§13` has exactly the nine rows the Detailed Implementation's Stage 0 refers to.

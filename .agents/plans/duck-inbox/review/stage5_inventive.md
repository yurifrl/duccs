# Stage 5 — Inventive Zoom Out Review (Goldfish, Mode: REVIEW)

Target: `DESIGN.md` — Duck Legion (full file, 1266 lines).

Binding as instructed: both json-render and OpenUI ship; no sandbox, permission or approval machinery; thin plugin-first core; full feature; Bun; React with Tamagui. Findings below do not argue against those. Each one names a trade-off the document treats as inevitable that can be removed without breaking them, with the cost of removing it stated.

---

## 1. Every message append rewrites the room's whole history

**Severity:** Major
**Where:** §1 line 108 ("One Bun process holds all state and logic"); §5 line 378 ("The room log and the surfaces are stored as engine documents. That single choice is what makes step 4 above atomic."); §12 lines 628–638; §4 step 5 (line 294) with its 50 ms budget.

**Contradiction:** atomic commit versus hot-path write cost. A document is a whole value; appending one edit card to a room with thousands of messages rewrites and re-serializes all of them, inside the transaction, on the save path the done criterion measures. The spike shows the engine's watch payload carries the conversation's entries and docs on every notification (12 notifications in 1.2 s, `RESULT.md` check 6), so write amplification is not only storage — it is also notification size and client-side patch computation. Step 5's 50 ms budget carries no size qualifier, so it silently becomes false as a room ages, and the more a room accumulates the slower the first paint gets. This is the one place where the design's own numbers and its storage choice disagree.

**Resolution:** segmentation. Keep the room log as chunked documents (one per N messages or per time bucket) plus a small head document; an append touches the head chunk only. Surfaces get content-addressed bodies (finding 5), so a patch does not copy the body. If the engine exposes its own transaction on the same SQLite connection, an append-only table in the same commit is the cleaner variant — but do not assume it; the chunked-document form works with the constraint as written.

**Secondary liabilities:** a read path that stitches chunks, more documents to enumerate at startup, and a compaction step; append ordering must be enforced across chunks.

---

## 2. Nothing is shown until a save group settles, so the mark's worst case is ~2.5 s, not the promised ~1 s

**Severity:** Major
**Where:** §4 lines 288–303, especially line 292 ("200 ms of quiet, 2 s ceiling | 2 s worst case") and line 301 ("the mark appears about one second after the save") plus line 303 ("the mark is never earlier than a reaction").

**Contradiction:** grouping correctness versus time to first reaction. The honest worst case is 2 s ceiling + 300 ms read/diff + 100 ms card + 50 ms post ≈ 2.45 s before the mark exists. And the slow case is precisely the common one: a formatter-on-save, a branch switch, a multi-file save is when the group stays open longest — the user waits longest exactly when the most changed. The design's own rule that the mark may never precede a reaction is what couples the two; it is an added invariant, not a consequence of the product.

**Resolution:** preliminary action on the first file event. Set the mark and post an edit card in `running` state immediately, then replace it in place when the group settles. The part union already declares `tool-<name>` with `state: "running" | "done" | "interrupted"` (line 416) — a state the described pipeline can never produce, which shows the type was designed for exactly this and the pipeline dropped it.

**Secondary liabilities:** in-place mutation of a committed part (or a superseding part under a stable id), transient card churn if a group turns out empty, and the invariant weakens from "never react before the group settles" to "never finalize before it settles".

---

## 3. The first rendered element waits for a whole turn, and partial rendering is ruled out for the wrong reason

**Severity:** Major
**Where:** §4 step 10 (line 299, "3 s typical, 8 s at the tail"); §5 lines 347–372 (`part` exists only inside `ToolResult`, committed at step 4); §13 line 660 ("Partial tool arguments are not exposed while streaming … surfaces appear on completion with a 'building' placeholder").

**Contradiction:** atomic tool results versus time to first pixels. Because `part` is returned only when the tool returns, a duck's first rendered element lands after the entire model turn — 8 s at the tail, which is outside the product's "within a few seconds". The justification in §13 conflates two different things: partial *arguments* are not exposed, but partial *rendering* is not blocked by that. The spike proves the engine streams live tool output while the call is still running (`pi.live.tools[0].output` grows, status `running`; `RESULT.md` check 6), and the design already allows a tool to write a document mid-call. So the information needed to paint early is available and unused.

**Resolution:** commit the part (or a placeholder part) at intent time, let the tool patch its surface as it builds, and let the view render a partial canvas. At the same time, warm the engine session and cache the stable prompt prefix — base rules, the capability sections and the skills index change rarely, while `instructions` and the room digest change often — so submit-to-first-token is not a cold provider handshake on every reaction.

**Secondary liabilities:** more surface versions per turn (mitigate with the in-turn version collapse in finding 5), partial output must be validated before display, and prompt caching is provider-specific and needs a non-cached fallback.

---

## 4. Every element action either answers a parked call or wakes a model, so interactivity costs a turn per click

**Severity:** Major
**Where:** §6 lines 489–496 ("An action answers a waiting `ask_user` if one is parked on it; otherwise it wakes the owning duck with the action as input"); hook table line 191 (`surface.action` may return "an answer to a waiting call, or a wake").

**Contradiction:** interactive richness versus latency and cost. The bridge offers two outcomes only. A quiz answer, a step-through, a sort toggle, "next slide" — any element whose behavior is known when it is rendered — becomes a 3–8 s model round trip, and the surfaces that most invite clicking (slides, deck, grid) are exactly the ones the design wants to be rich. Richness is limited not by what can be drawn but by what can be interacted with.

**Resolution:** add a third route to the bridge. A catalog component may declare an action handled by a registered element handler in the renderer's core half, or by a direct tool invocation the core performs with the duck's grant; a model wake happens only when no handler claims the action. The `surface.action` hook then has three returns: answer, handle, wake.

**Secondary liabilities:** action routing and precedence rules, duck authors must declare handlers, and behavior can end up in UI code a duck cannot see — keep the handler table in the duck sheet so it stays inspectable.

---

## 5. Each surface patch writes a new whole-surface version, copying the body

**Severity:** Major
**Where:** §6 lines 428–441 ("Every write makes version N+1 and the old versions stay readable"; `body: string | object`); §12 line 634 (surfaces are engine documents).

**Contradiction:** version history versus write and storage cost, which becomes a ceiling on output richness. A canvas with inline SVG, a mermaid block and a deck is easily hundreds of kilobytes; every patch and every turn's iteration copies it whole into a new document inside the commit. The user-visible decision (whole-canvas history, never per-component) does not require whole-body copies — that is an implementation choice the document presents as part of the decision.

**Resolution:** content-addressed bodies. A hash-to-bytes table that versions point at, so unchanged structure is stored once, plus an optional per-version delta. Also collapse patches made within one turn into one user-visible version, so `v1, v2, v3` stays meaningful instead of showing one version per model step.

**Secondary liabilities:** indirection on read, garbage collection for unreferenced bodies (the existing `pub/` sweep is the precedent), and a migration when the body format changes.

---

## 6. One event loop carries the save path, the streaming turns, the diffs and the client patches

**Severity:** Major
**Where:** §1 line 108 ("One Bun process holds all state and logic"); §4 step 3 (line 292, "300 ms for files to 1 MB"); §5 line 381 and §6 line 946 (`applyPatch`, ours, in the renderer core half); §12 (all writes in one process).

**Contradiction:** single-process simplicity versus latency isolation. Bun runs the core on one loop. A streaming turn emits a notification stream whose payload carries entries and docs (12 in 1.2 s in the spike); at the same time a 1 MB diff, an RFC 6902 patch over a large spec, WAL writes, client patch computation and every hook run on that loop. The save path's budgets (250 ms event, 50 ms post) are therefore budgets measured on an idle system, and the design never states the load they assume.

**Resolution:** extraction. Run diffing and json-render patch application in a worker thread; move the engine adapter to a utility process if watch callbacks prove heavy. Keep the loop for commits and routing. Gate it behind one measurement — a large canvas streaming while a 1 MB file saves — rather than building it blind.

**Secondary liabilities:** IPC serialization, state handoff rules, and harder stack traces; a worker is also a second place where crashes must be handled.

---

## 7. HTML frames are declared untrusted but nothing makes that true, and the PLAN's containment criterion disappears

**Severity:** Major
**Where:** §6 lines 498–501 ("framed with scripts allowed and no same-origin … Both cases are treated as untrusted content"); PLAN.md spike 5 ("posts a comment through the bridge, and cannot call Tauri or the network").

**Contradiction:** rich pages versus containment. "Treated as untrusted" is a posture, not a control: nothing says which frame may post a bridge message, what a published page may fetch, or how the parent rejects a message from an outside site's page. The plan's own spike criterion says the page cannot call the network, and the design never states the mechanism that enforces it. This is not a request to add sandbox or approval machinery for ducks — it is the frame's own containment, which the design already claims to have.

**Resolution:** mint a per-frame capability nonce at publish/mount time; the bridge accepts a message only from that frame's origin and nonce; generate a CSP for published folders at publish time (script-src self, connect-src none unless the page declares otherwise). The outside-site case cannot be controlled by us — say so plainly instead of implying otherwise.

**Secondary liabilities:** CSP generation can break some pages (report at publish, never silently); nonce and CSP plumbing is real code on the render path.

---

## 8. The catalog caps richness at three with no stated driver

**Severity:** Major
**Where:** §6 lines 468–470 — `summary` items "three at most", `table` columns "three at most", `stats` items "three at most".

**Contradiction:** the top product judgment ("the product is judged by its rendered surface … what it can show") versus an invented schema limit. Nothing in the requirements, the mock's behavior log, or the message design requires three; the limit forbids the obvious richer table or stats row and forces a duck to split one idea across messages — which makes the message less useful, not denser.

**Resolution:** no count in the Zod schema. Density is a layout concern: the view scrolls, wraps or switches to a compact variant; the prompt can advise a compact default without making it unrepresentable.

**Secondary liabilities:** unbounded payloads affect render time and token cost — mitigate with a soft guidance line, not a hard cap.

---

## 9. A per-turn timeout and an indefinite park are never reconciled

**Severity:** Major
**Where:** §3 line 223 and line 237 (`limits`: "a timeout per turn", `turnTimeoutMs`); §4 line 326 ("A parked duck holds its slot"); §5 lines 366–368 ("the call holds no process and survives a restart").

**Contradiction:** liveness bound versus patience. `ask_user` can park indefinitely; if `turnTimeoutMs` counts wall-clock from submit, a person who thinks for two minutes loses the question and the turn. The document never says which behavior holds, and the two sections describe incompatible things — a turn with a timeout and a call that waits for a person.

**Resolution:** state that the timeout bounds active work only; a park has its own optional answer deadline, off by default. The queue already shows a parked duck on the tab header, so an abandoned park stays visible.

**Secondary liabilities:** abandoned parks need pruning so they do not accumulate.

---

## 10. Catch-up after reopen is unbounded and has no priority

**Severity:** Nit
**Where:** §4 lines 329–332 ("one grouped change per file … Each duck runs once over that set").

**Contradiction:** completeness versus time to first useful output after a break. A day away can produce dozens of files across four ducks per room, all submitting at once, competing with the user's first look. The mark will appear, but the rendered reaction the product is judged on may arrive after the burst.

**Resolution:** prioritized, bounded catch-up: post a digest message first, then the most-changed files; post progressively as turns settle; keep the "one run per duck" rule for conversation coherence.

**Secondary liabilities:** catch-up ordering becomes a policy that must be explained, and the tail of the set may never be shown — state that rather than hiding it.

---

## 11. The hook bus isolates throws but not time

**Severity:** Nit
**Where:** §2 lines 195–202 ("A handler that throws is logged, skipped … No hook can block a tool").

**Contradiction:** extensibility versus the reaction path. A third-party handler that hangs inside `duck.wake`, `prompt.build` or `tool.before` delays the first token, and the bus's only guard is about exceptions. "A handler that needs the network does that work in a task" is a convention for authors, not an enforced bound, so the first slow plugin sets the product's latency.

**Resolution:** a per-handler deadline on the bus that moves an over-budget handler to the task lane and records the overrun in the load report. The existing "listed on the config page" surface already gives it a home.

**Secondary liabilities:** a handler that legitimately needs time must become async — an author-facing contract change; and a deadline that is too short silently degrades a hook's decision to "no decision".

---

No Blocker findings: every item above is removable within the binding decisions.

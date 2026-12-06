# Stage 7 — Style Review (Design.md lines 1–888)

Lens: clarity, precision, brevity, terminology consistency. No comment on the design itself.

Findings: 34 Major, 6 Nit.

---

## Major

### 1. Line 22–23 — "canvas" defined as one tab type, contradicted by `tabs.types`

> A **canvas** is the tab type where a duck builds and revises its own page with json-render or OpenUI, one renderer per duck.

Wrong: §6 registers two canvas tab types (`canvas.json-render`, `canvas.openui`, lines 527–528), and the spec's `tabs.types` is `string[]` with `tabs.max` > 1 (lines 232, 246), so "one renderer per duck" is false. Three formulations of one fact that cannot all be true.

Rewrite:
> A **canvas** is a tab whose body is a page the duck builds and revises, rendered by json-render or OpenUI. The renderer is fixed per duck in its spec.

### 2. Line 61 — "Three renderers" where §6 has four

> **Three renderers.** json-render, OpenUI and HTML all ship.

Wrong: the `renderer` enum at line 509 adds `"markdown"`, and line 530 registers a markdown tab type. The count is wrong at 61 and again at 580 ("all three views"), so the reader cannot trust either.

Rewrite:
> **Three canvas renderers.** json-render, OpenUI and HTML ship as canvas renderers; markdown is a plain tab type.

### 3. Line 67–69 — "blind" given a second, wrong definition

> There is one kind of duck; "blind" (one instruction in, one message out) is a setting in its sheet.

Wrong: line 226 defines `blind` by input scope (instruction only, or instruction plus room and files), not by output count. Two definitions of one field; the parenthetical is decoration that misleads.

Rewrite:
> There is one kind of duck; "blind" — a turn that receives only the instruction, not the room — is a setting in its sheet.

### 4. Line 297–300 vs line 395 — one fact, two vocabularies

> A capability also declares how its tools behave under replay: `safe` (…), `recorded` (…) or `refused` (…).

> replay: "safe" | "unsafe"       // may it run again after a crash?

Wrong: the capability layer names three values and the tool type names two, with no stated mapping. A reader cannot tell whether `recorded`/`refused` are `unsafe` or a different axis.

Rewrite: declare the tool field once with the three values, and have the capability aggregate it:
> replay: "safe" | "recorded" | "refused"   // rerun for real, render into preview, or refuse

### 5. Line 338–343 — the timings are called a contract, then denied

> Two promises are the contract: the mark appears about one second after the first save of a group, and a model duck's first rendered element within about eight seconds of the save.

> The steps' durations are guidance in the watcher plugin's own doc, not a contract: they follow the machine and nobody measures them.

Wrong: same paragraph asserts and retracts. "Nobody measures them" also undercuts the done criterion at line 55, which the doc says is the measure. CALIBRATE.

Rewrite: state the two numbers as targets and name the check that measures them; drop "nobody measures them".

### 6. Line 367 vs line 369 — duck-to-duck depth is four and three

> so is a chain past 32 wakes or past depth four.

> **Duck to duck.** Depth three, one call at a time per duck …

Wrong: two numbers for one bound, plus a third unnamed value (`duckCallDepth`, line 247). A reader cannot implement or verify this.

Rewrite: one number, one name, used in both places.

### 7. Line 173–175 — "used to be built in" refers to a version that never existed

> Every part of the product that used to be built in is now one of these registrations …

Wrong: line 891 states no product code exists yet. There is no "used to be"; the comparison is against a design the document says was never built.

Rewrite:
> Every part of the product is one of these registrations: the model driver, the file watcher, the three renderers, the canvas tab types, the capability set, the marketplace source, the Obsidian save target, and the pi-durable engine adapter.

### 8. Line 80 and line 696 — present-tense claims of working software

> Any skill installs from its source, and install from a link works now.

> Install from a link is built: pasting a git URL into search installs a skill folder …

Wrong: claims of shipped behavior in a draft with no product code (line 891); "works now" is also time-relative to the reader. CALIBRATE.

Rewrite: "Install from a link is in this release's scope: pasting a git URL into search installs …"

### 9. Line 49 / 57–58 — "read-only" names two different scopes

> Read-only is the product's promise, and the ducks' prompts hold it.

> It is not a hard rule: the interface itself can open and edit your files.

Wrong: read-only first covers the product, then the product is said to edit files. The reader cannot tell what the promise binds.

Rewrite:
> Ducks do not write your code; their prompts hold that. The interface can still open and edit files.

### 10. Line 502–504 vs line 75 — HTML blocks excluded by the definition

> The placement is the difference, not the kind: a block is a json-render or OpenUI body carried inline in its part, and a canvas is the same body carried by a tab.

Wrong: line 75 says a message can be json-render, OpenUI or HTML, so this sentence excludes inline HTML without saying so.

Rewrite:
> … a block is a json-render, OpenUI or HTML body carried inline in its part, and a canvas is the same body carried by a tab.

### 11. Line 580 — "All three views"

> **The bridge.** All three views report through one bridge …

Wrong: four renderer values and five tab types exist by this point (lines 509, 525–531). The wrong count will age badly the moment a tab type is added.

Rewrite: "Every view reports through one bridge …"

### 12. Line 497–499 — too compressed to parse

> Stored copies of a URL and title would give a duck two doors to cite through and the UI two to render, so there is one: `data-source` is the rendered citation, `refs` is addressing — what a save, a reaction or a link follows. `Message` carries no source of its own.

Wrong: "two doors", "addressing" and "follows" carry the entire distinction; the sentence cannot be understood without already knowing the answer.

Rewrite:
> A URL and title are stored once, in the `data-source` part that renders the citation. `refs` is not a second copy: it is addressing, the ids a save, a reaction or a link follows. `Message` carries no source of its own.

### 13. Line 615 — opening sentence asserts a distinction before defining either term

> Mounts are not one grant.

Wrong: a reader does not yet know a mount or a grant; the negation is unreadable at the position it occupies.

Rewrite: "Mounts are granted separately, not as one bundle."

### 14. Line 664–665 — ungrammatical

> Replay runs in a scratch conversation owned by the workshop, and only the tools replay can honestly reproduce run: …

Wrong: the relative clause dropped its object; "honestly reproduce" is also an anthropomorphic qualifier for a mechanical property.

Rewrite:
> Replay runs in a scratch conversation owned by the workshop, and runs only the tools replay can reproduce faithfully: …

### 15. Line 360–361 — "without a model call" attaches to two possible heads

> At most four ducks start per room per change without a model call (the number is a setting).

Wrong: it can mean the four ducks start without a model call, or that only no-model-call ducks are capped. The next sentence ("The rest queue behind them") does not settle it.

Rewrite:
> At most four ducks start per room per change from declared reach, with no model call; the number is a setting.

### 16. Line 81–84 — examples used before they exist for the reader

> **The tools to build ducks like unseel, not unseel itself.** unseel is an example, not a deliverable and never hardcoded. … The same holds for skills: anatomy is an example of a skill installed from its source.

Wrong: `unseel` and `anatomy` are never defined; a fresh reader cannot tell what either is or what it does, so the goal cannot be checked.

Rewrite: give each a five-word gloss — "unseel (a duck that reads one website and shows its pages)"; "anatomy (a skill that documents a codebase)".

### 17. Line 86 — undefined verb

> **Saving for later.** What a duck consolidates is saved as markdown into a folder you choose.

Wrong: "consolidates" is not defined anywhere in the document; §10 says a save target takes a message or a surface, not a consolidation.

Rewrite:
> What a duck saves — a message or a published page — is written as markdown into a folder you choose.

### 18. Line 62 / 69 — "duck sheet" never defined

> A duck picks its canvas renderer in its duck sheet.

> … a setting in its sheet.

Wrong: the duck sheet is the central configuration surface of the product, used eleven more times, and never introduced. First use should carry the definition.

Rewrite: "A duck picks its canvas renderer in its duck sheet (the duck's settings page)."

### 19. Line 206 — "task lane" is a third meaning of "task"

> One that overruns it is detached to the task lane, its decision is dropped as "no decision" …

Wrong: "task" already means `TaskDefinition` (line 168) and "durable task" (line 322); "task lane" is a new, undefined mechanism.

Rewrite: "… is moved to a background task, its decision is dropped as "no decision" …"

### 20. Line 382 — one rule, two names

> The "one run per duck" rule still holds, so a duck's answer covers its whole set, not its first file.

Wrong: the rule is introduced as "One turn per duck per room" (line 357); run and turn are used as synonyms throughout (lines 233, 247, 368). A quoted name must match the quoted rule.

Rewrite: "The one-turn-per-duck rule still holds, so a duck's answer covers its whole set, not its first file."

### 21. Line 812–814 — a verified claim inside the unverified table

> | pi-durable runs on Bun | **Checked 2026-12-06: it works.** … | Still to check: a real model provider over the network … |

Wrong: the table is "Unverified claims" with a column "Why it is unverified"; this row has no reason and its status is "verified", so the row and its column contradict each other.

Rewrite: move the result to a "Settled" paragraph above the table, keep only the remaining check (network provider) as a row; retitle the middle column "Status".

### 22. Line 603 — "spike 5" has no referent

> … which is what spike 5 asks for.

Wrong: no spike is numbered anywhere; the table at line 812 lists claims, not numbered spikes.

Rewrite: name the claim instead — "which is what the Tauri-frame claim in section 13 asks for."

### 23. Line 885–887 — reason that withdraws itself

> Rejected by author: the sources give framework weight, a development-only local mode, unstable APIs, a single provider and a separate server, without saying which applies to which.

Wrong: the sentence lists objections then says the sources do not attribute them, so the reader is left with neither a reason nor a fact. "Which applies to which" has no antecedent.

Rewrite: state the deciding objection for each named framework, or replace the list with the one property that ruled the group out.

### 24. Line 183–186 — subject and verb separated past parsing

> Ordering and the waterfall — each handler receives the draft the previous one returned, `undefined` leaves it alone — are `AsyncSeriesWaterfallHook` from `tapable`; what we own is the per-hook deadline, the throw isolation and the room scope.

Wrong: a long dash clause sits between subject and verb; "are tapable" reads as a category error. Two readings are possible (the ordering is tapable's, or the handlers are).

Rewrite:
> Handlers run in series; each receives the draft the previous one returned, and `undefined` leaves it unchanged. That is `AsyncSeriesWaterfallHook` from `tapable`. What we own is the per-hook deadline, the throw isolation and the room scope.

### 25. Line 270 — "author-only" undefined

> The spec stays author-only, so prompt history and rollback never carry what a duck learned (§8).

Wrong: the reader cannot tell whether it means only you edit the spec, or only the authoring surface writes it.

Rewrite: "Only you can edit the spec, so prompt history and rollback never carry what a duck learned (§8)."

### 26. Line 292 — acronym never expanded

> | `mcp:<server>` | The tools of a connected MCP server. |

Wrong: MCP appears first here and never gets its expansion; a fresh reader cannot evaluate the feature.

Rewrite: "`mcp:<server>` | The tools of a connected Model Context Protocol (MCP) server."

### 27. Line 1 vs line 626 — one product, three names

> # Duck Legion … `.rubber-duck/duck.db` …

Wrong: the document says "Duck Legion", the on-disk root says `rubber-duck`, and the plan folder says `duck-inbox`; nothing states the mapping, so a reader cannot tell whether these are the same product.

Rewrite: pick one product name and use it for the directory; if the directory name is fixed, add one line: "the app is Duck Legion; its data lives under `.rubber-duck/`."

### 28. Line 53–54 — a goal that cannot pass or fail

> **The interface comes first.** The product is judged by its rendered surface: how visual it is and what it can show.

Wrong: "how visual it is" and "what it can show" are not criteria; no build can be checked against them.

Rewrite: "Every answer a duck gives carries at least one rendered element from the catalog; text alone is not a complete answer."

### 29. Line 44–45 — absolute claim about unspecified tools

> Tools that look at your files today are coding assistants: they write the code for you. Nothing reacts to what you are doing and helps you reach the conclusion yourself.

Wrong: "Nothing" is unverifiable and false as written — linters, type checkers and editor hints react. The claim is about a set of tools the document never names. CALIBRATE.

Rewrite: "The file-aware tools we looked at are coding assistants: they write the code for you. None of them turns a save into a step toward your own conclusion."

### 30. Line 63–64 — promotional absolute and a false equation

> **Ducks are a complete agent harness.** Files, a shell, skills and their own file system to build in.

> **Prompts are the behavior, and they are editable.**

Wrong: "complete" is unprovable; "prompts are the behavior" is false for code ducks, whose behavior is code (lines 223, 312).

Rewrite: "Ducks get the agent harness: files, a shell, skills and a private filesystem." / "A duck's instructions set its behavior, and you can edit them."

### 31. Lines 14, 49, 57, 97 — the same caveat four times, in three phrasings

> Their prompts hold that; nothing in the system enforces it. / Read-only is the product's promise, and the ducks' prompts hold it. / Read-only is what the product promises, and the ducks' prompts hold it. It is not a hard rule … / Read-only is a concept held by the ducks' prompts, not a hard rule of the system.

Wrong: one caveat, four statements, each spending a sentence and none adding information. The repetition also creates the impression that the product's central limitation needs defending four times. DROP three.

Rewrite: state it once in Non-Goals, and at line 14 write only "Ducks do not write your code; their prompts hold that."

### 32. Line 73–75 — "and so on" in a closed set

> Tabs have types that say what they can show: canvas with json-render, canvas with OpenUI, HTML, and so on.

Wrong: §6 gives the exact list; "and so on" leaves the reader unable to tell whether the set is open.

Rewrite: "canvas with json-render, canvas with OpenUI, HTML, markdown and files — the five in section 6."

### 33. Line 226 — "its files" has two antecedents

> False: it also gets the room and its files.

Wrong: "its" can be the duck's or the room's; the following sections use both readings (`/work` is the duck's, `/watch` is the room's).

Rewrite: "False: it also gets the room and the room's watch files."

### 34. Line 501 — "fill" is the wrong verb and the count is wrong

> A surface is the one thing all three renderers fill.

Wrong: "fill" does not describe what a renderer does with a body; the count contradicts line 509.

Rewrite: "A surface is the one body every renderer renders."

---

## Nit

### 35. Line 12 — unmeasurable superlative

> It is the smallest unit of the system …

Wrong: "smallest" by what measure — code, lifetime, scope? Nothing follows from it.

Rewrite: "It is the unit the rest of the system is built from."

### 36. Line 751 — unmeasured performance claim

> No commit does more than a few milliseconds of work on the loop …

Wrong: a claim about behavior that does not exist yet, with no measurement behind it. CALIBRATE.

Rewrite: "Every commit does bounded work on the loop; diffing and patching run off it."

### 37. Line 55 — vague where the document is precise

> … within a few seconds a mark inside the app …

Wrong: §4 gives the number (about one second). A goal should use the number it is measured by.

Rewrite: "within about a second a mark inside the app …"

### 38. Line 12–13 — vague verb beside a precise catalog

> They explain, draw, and ask.

Wrong: "draw" does not map onto any catalog component; the doc's vocabulary is diagram, image, mermaid.

Rewrite: "They explain, render diagrams and ask."

### 39. Line 494 — "over" is ambiguous

> A message may be parts alone, or one line of text over them.

Wrong: over can mean above, on top of, or instead of.

Rewrite: "A message may be parts alone, or one line of text above the parts."

### 40. Line 834 — process preamble that says nothing to a reader

> Each entry is an option weighed before this design. The author's decisions are binding. Where the sources give no reason, the entry states the decision and no reason.

Wrong: meta-text about how the section was written; "the sources" is never identified. DROP.

Rewrite: delete, or reduce to one line: "Each option below was considered and rejected before this design; the rejections are settled."

# Stage 6/7 — Resolution

Four reports, 109 findings. Decisions: **108 FIX, 1 DECLINE, 0 DEFER.**

Reports are `stage6_comprehension.md` (C), `stage7_design.md` (D), `stage7_structural.md` (S) and
`stage7_style.md` (Y).

| Report | # | Severity | Decision | What changed, or why not |
|---|---|---|---|---|
| C | 1 | Blocker | FIX | The watch list is defined in §1's words and in §3's `files.watch`; `caresAbout` is stated as matched against it and never adds to it. |
| C | 2 | Major | FIX | Two axes, each declared once: `afterCrash` on a tool (what the engine does after a crash) and `replay` on a capability (what the workshop does). |
| C | 3 | Major | FIX | A duck is a spec document, installed by the market plugin; the alternative entry now says which code a plugin is. |
| C | 4 | Major | FIX | §1 "Words used throughout" defines room, turn, run, conversation, wake, room digest, task and duck sheet. |
| C | 5 | Major | FIX | Goals says "three canvas renderers"; markdown is a plain tab type; §6's renderer union holds three values with a comment saying so. |
| C | 6 | Major | FIX | One gloss for `blind`, and the false case names the room and the room's watch files. |
| C | 7 | Major | FIX | Mounts are grants: `bash`, `/work` and `/home` from workspace, `/skills` from an attachment, `/watch` from a file capability. |
| C | 8 | Major | FIX | Routing is part of the duck registry row, which is what the "seven parts" count covers. |
| C | 9 | Major | FIX | §12 carries the ownership table (scope, owner, writer) and §1, §5 and §12 now agree on who writes what. |
| C | 10 | Major | FIX | "spike 5" replaced by the containment criterion in `PLAN.md`; §13 names each spike by its file. |
| C | 11 | Major | FIX | One tool vocabulary: §5's table lists `read_file`, `list_files`, `search_files`, `post_blocks`, `show_html`, `fetch_doc`, `save_message`, `save_surface`, `add_memory`, `remove_memory`, and later sections use those names. |
| C | 12 | Major | FIX | A progress write goes to a draft body and creates no version; step 4 promotes the draft to version N+1, so the "folded into one turn" rule holds. |
| C | 13 | Major | FIX | A commit's patch carries every kind it changed and every client gets one update, so room metadata no longer waits behind a message segment. |
| C | 14 | Major | FIX | The watcher registers the `files` tab type; `plugins/capabilities` registers `markdown` and its view half. |
| C | 15 | Major | FIX | `type Preview` is defined in §9 and `MarketEntry.featured.preview` is typed `Preview`. |
| C | 16 | Major | FIX | The room digest is defined in §1's words and §4 says when it is posted and what it holds. |
| C | 17 | Major | FIX | Chain depth 4 is a named core constant; `limits.duckCallDepth` is 3; each says what it bounds. |
| C | 18 | Major | FIX | "Names from outside this document" glosses Bun, Tauri, pi-durable, json-render, OpenUI and MCP, each pointing at where it is settled. |
| C | 19 | Nit | FIX | `tabs.types` lists tab types and at most one may be a canvas renderer; a spec naming two is refused at save. |
| C | 20 | Nit | FIX | §3 gives `type Capability` with `tools`, `promptSection`, `tabType?` and `replay`. |
| C | 21 | Nit | FIX | "Nothing is lost: events coalesce into the next turn." |
| C | 22 | Nit | FIX | "task lane" removed; an overrunning handler is "moved to a background task (a durable engine task, §5)". |
| C | 23 | Nit | FIX | The promise is stated once and the save-pipeline stage's check is named as its measurement. |
| C | 24 | Nit | FIX | unseel, anatomy and omp are glossed at first use; `pi` reads "the pi agent harness". |
| C | 25 | Nit | FIX | `memories` is not a `DuckSpec` field; the table row and the type comment both point at `duck-memory/<duckId>`. |
| C | 26 | Nit | FIX | The port summary row reads attach, configure, submit, commit, signal, watch, resume. |
| C | 27 | Nit | FIX | The fan-out cap counts ducks started per change, model or code, and the text says so. |
| C | 28 | Nit | FIX | The manifest is named: `page.json`, whose one field is `connectSrc`. |
| C | 29 | Nit | FIX | `client/connection.ts` is the protocol state machine (snapshot, patch order, reconnect); `client/socket.ts` is the transport; `engine-pi` owns the adapter. |
| C | 30 | Nit | FIX | "scripts and reference files". |
| C | 31 | Nit | FIX | "one address for it: `data-source` is the rendered citation, and `refs` is addressing". |
| C | 32 | Nit | FIX | The save record names its path and the message footer shows it. |
| C | 33 | Nit | FIX | Stated once in the NFR table and once in §4: a file above 1 MB is recorded as a change with no diff, and the card says so. |
| D | 1 | Blocker | FIX | The contract is the package's own recipe: `openNodeSqliteDatabase(path, { busyTimeoutMs, walAutoCheckpointPages })`, then `SqliteStorage.open(db, { prefix: "pi_" })`, handed to the port once through `Engine.attach`; every host write runs inside `db.transaction`. |
| D | 2 | Blocker | FIX | The database moved out of the project into the application-support folder, outside every mount; the shell's root is the mount, so no relative path reaches it. |
| D | 3 | Major | FIX | The watcher stores each watched file's content hash at watch start; a change record carries the old and new hash and the diff is computed against the stored body. |
| D | 4 | Major | FIX | A segment is 200 messages or 256 KB, whichever comes first, one rule for blocks, images, decks and pages; §13 and Stage 0 carry the measurement that confirms or moves the number. |
| D | 5 | Major | FIX | Progress writes go to a draft and create no version; one durable version per turn. |
| D | 6 | Major | FIX | §12's ownership table names the owner, the writer and the recovery of each stored row. |
| D | 7 | Major | FIX | Spend has a per-duck `budgetUsd` written in the same commit as the result, a room switch, and a per-turn token statement in the NFR table. |
| D | 8 | Major | FIX | Compaction is a policy: `limits.compaction` sets the two token counts, the engine keeps the newest turns plus a summary, and memories and spend live outside the conversation. |
| D | 9 | Major | FIX | `CoreServices` carries no database handle or file, so an installed plugin cannot open `duck.db`; the non-goal says plugins run in-process and names what they can reach. |
| D | 10 | Nit | FIX | Exclusivity is a lock file taken before the database opens, and its lifetime ends with the process. |
| D | 11 | Nit | FIX | The `VACUUM INTO` backup runs before the client's first snapshot; a failed backup reports and startup continues without one. |
| S | 1 | Blocker | FIX | `## Critical User Journeys (CUJs)` added: five journeys, each Given / When / Then with a check. |
| S | 2 | Blocker | FIX | `## Open Questions` added, answered None with `PLAN.md`'s "Open points: None". |
| S | 3 | Major | FIX | `## Non-Functional Requirements` added: one number per limit, with the section that implements it. |
| S | 4 | Major | FIX | The stray H3 became `## Decisions` at H2 after §13, each item pointing at its section. |
| S | 5 | Major | FIX | Routing lives in the duck registry row; the seven parts and the diagram agree. |
| S | 6 | Major | FIX | The core never calls a pi-durable API: it opens the file, hands the handle to the port through `Engine.attach`, and `engine-pi` is the only importer. |
| S | 7 | Major | FIX | One vocabulary for the two crash and replay questions: `afterCrash` and `replay`. |
| S | 8 | Major | FIX | One word: `until` (epoch ms, absent means no deadline). |
| S | 9 | Major | FIX | `app.opened` is emitted by the core only, carrying the cursor and the time away; the watcher acts on it. |
| S | 10 | Major | FIX | The renderer union holds three canvas renderers, with a comment that a markdown tab holds text, not a surface. |
| S | 11 | Major | FIX | `memories` removed from the `DuckSpec` field table as a spec field. |
| S | 12 | Major | FIX | Every alternative uses What it was / Pros / Cons / Rejected because. |
| S | 13 | Major | FIX | Chain depth 4 (core constant) and duck-call depth 3 (`limits.duckCallDepth`), each named where it is used. |
| S | 14 | Major | FIX | The base rules are a bundled `promptSections` registration loaded first. |
| S | 15 | Nit | FIX | `Plugin.appVersion` is a field of the type, and the host refuses a plugin this build does not satisfy. |
| S | 16 | Nit | FIX | "spike 5" replaced by the containment criterion in `PLAN.md`. |
| S | 17 | Nit | FIX | The (§8) citation now points at §3 and §12, where the two documents are described. |
| S | 18 | Nit | FIX | Goals lists the four triggers, matching §3. |
| S | 19 | Nit | FIX | Every cross-reference is §N. |
| S | 20 | Nit | FIX | The fan-out number is `fanOutPerSave`, in the NFR table and on the config page. |
| S | 21 | Nit | FIX | `## Detailed Implementation Plan` is the template's name. |
| S | 22 | Nit | FIX | The renderer rule is stated once in §6; §3, §5 and the file lists point at it. |
| S | 23 | Nit | FIX | The §13 title, column headers and rows agree: Claim / State / Evidence. |
| S | 24 | Nit | FIX | One retention rule: change records keep the last 50 per room; recordings keep their own last 50. |
| S | 25 | Nit | DECLINE | Splitting §10 would renumber §11–§13 and break about forty cross-references; its title now names both halves instead. |
| Y | 1 | Major | FIX | A canvas is a tab whose body the duck builds, with the renderer fixed per duck in its spec. |
| Y | 2 | Major | FIX | "Three canvas renderers", with markdown named as a plain tab type. |
| Y | 3 | Major | FIX | One gloss for `blind`, matching the decision it carries. |
| Y | 4 | Major | FIX | Declared once with three values: `afterCrash` on the tool, `replay` on the capability. |
| Y | 5 | Major | FIX | The timings are a contract, and the stage check is named as how they are measured. |
| Y | 6 | Major | FIX | Chain depth 4 and duck-call depth 3, each with its own name. |
| Y | 7 | Major | FIX | "used to be built in" removed; there is no prior product. |
| Y | 8 | Major | FIX | Present-tense claims of working software replaced by "in scope for this release" and by the stage that builds it. |
| Y | 9 | Major | FIX | "read-only" is one thing: the ducks' prompts, which nothing in the system enforces. |
| Y | 10 | Major | FIX | Inline blocks include HTML, matching the renderer union. |
| Y | 11 | Major | FIX | "All three surface views (json-render, OpenUI, html) report through one bridge", with markdown excluded in the next sentence. |
| Y | 12 | Major | FIX | The citation sentence is split into two sentences. |
| Y | 13 | Major | FIX | The terms are defined before the sentence that contrasts them. |
| Y | 14 | Major | FIX | "only the tools replay can honestly reproduce run". |
| Y | 15 | Major | FIX | "without a model call" attaches to the count of ducks, not to a duck type. |
| Y | 16 | Major | FIX | unseel and anatomy are glossed at first use. |
| Y | 17 | Major | FIX | "saves" replaces "consolidates", and the sentence names what a save takes. |
| Y | 18 | Major | FIX | The duck sheet is defined at first use. |
| Y | 19 | Major | FIX | "task lane" removed; "background task" is defined as a durable engine task. |
| Y | 20 | Major | FIX | One rule name: the one-turn-per-duck rule. |
| Y | 21 | Major | FIX | The verified claim moved to the checked rows; §13 is titled "Claims, and what settled them". |
| Y | 22 | Major | FIX | "spike 5" replaced by the containment criterion, and the spikes are named by file. |
| Y | 23 | Major | FIX | The alternatives' last reason no longer withdraws itself: it names the property none of them provides. |
| Y | 24 | Major | FIX | The view-half paragraph is rewritten in short sentences with one subject. |
| Y | 25 | Major | FIX | "author-only" replaced by "Only you can edit the spec". |
| Y | 26 | Nit | FIX | MCP is expanded at first use. |
| Y | 27 | Nit | FIX | The product name and its data directory are stated in the same sentence, once. |
| Y | 28 | Nit | FIX | The goal is "within about a second", which is what the stage check measures. |
| Y | 29 | Nit | FIX | The absolute claim about other tools is gone; the sentence describes what they answer with. |
| Y | 30 | Nit | FIX | "react to the files you save", with no unmeasured time claim. |
| Y | 31 | Nit | FIX | The caveat appears once, in the Non-Goals. |
| Y | 32 | Nit | FIX | "and so on" replaced by the closed list of five tab types. |
| Y | 33 | Nit | FIX | "it also gets the room and the room's watch files". |
| Y | 34 | Nit | FIX | "A surface is the one body every renderer renders." |
| Y | 35 | Nit | FIX | "It is the smallest unit of the system" removed. |
| Y | 36 | Nit | FIX | The render and diff cost is a stated limit in the NFR table, not a claim in passing. |
| Y | 37 | Nit | FIX | The vague line is rewritten with the precise material the catalog carries. |
| Y | 38 | Nit | FIX | "They explain, render diagrams and ask." |
| Y | 39 | Nit | FIX | "a line of text above the parts". |
| Y | 40 | Nit | FIX | The Alternatives preamble is one sentence; the template shape is named once in it. |

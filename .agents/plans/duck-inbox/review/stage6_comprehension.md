# Stage 6 — Comprehension Review

Reviewer: naive reader, no repository knowledge, document only.
Target: `.agents/plans/duck-inbox/DESIGN.md`.

## Range 1 — Feature range (lines 1–888)

### What this proposes

A local-first chat app, Duck Legion, where a room holds "ducks": agents that read your code and answer with rendered material (messages and side-panel "tabs", including a freely built "canvas") instead of editing your files. One Bun process, "the core", holds all state and logic and serves it over one local socket to a React/Tamagui UI shown either in a Tauri window or a browser tab; everything concrete — model driver, file watcher, renderers, marketplace, save targets, skills — is a bundled or installed plugin that attaches through a plugin host and a named hook bus. A duck is a versioned spec document; its powers come from granted capabilities and optional plugin drivers (so a duck may be plain code), and it wakes from declared file patterns, routines, schedules, comments or messages, or when an orchestrator duck calls it; every answer is a tool call whose result becomes a message part or a surface version. The feature set adds a prompt workshop (full prompt, replay against a recorded change, history/rollback, reaction record), a catalog marketplace with skills and install-from-link, markdown/Obsidian saving, strict single-file SQLite storage with versioned documents and backed-up migrations, and two ways to run; the non-goals are all sandbox/permission machinery, background running while the window is closed, and publishing to a shared catalog.

### How the existing system works, per this document

There is no existing system. The document says "No product code exists yet" (line 891); the only prior artifacts are render mocks under `.agents/plans/duck-inbox/poc/` and one completed spike (pi-durable on Bun, line 814). Everything described is a target architecture, and the document itself records (section 13, lines 812–822) that most engine, renderer and framing assumptions are still unverified.

## Range 2 — Detailed implementation (lines 889–end)

### What this proposes

A concrete Bun workspace: four packages (`contracts`, `ui`, `core`, `engine-pi`), ten plugin folders and two apps (`web`, `desktop`), governed by a stated dependency rule (contracts imports nothing; ui imports contracts; core imports contracts; plugins import contracts and optionally ui; no plugin imports the core or a sibling). It gives a per-package file sketch — explicitly not acceptance criteria — and then an eleven-stage build order: Stage 0 settles the nine unverified claims, then stages 1–10 build the core skeleton, rooms and a model turn, the watcher and the done criterion, renderers and tabs, capabilities and triggers, the prompt workshop, skills, the marketplace, saving/file editing, and the Tauri shell. Each stage names what it builds and a check that must pass before the next stage starts.

### How the existing system works, per this document

Same as above: greenfield. The document states that only the package map, the dependency rule and the contracts are binding; the file lists are a sketch expected to drift, with a named exception for files that encode a decision (lines 933–938).

## Findings

1. **Blocker — the room watch list is never defined, and its relation to a duck's `caresAbout` is never stated.**
   Where: section 2 hook table (line 190), section 3 (line 230), section 4 "From a file save to a reaction" (lines 322–348), section 7 (lines 615–624), section 6 tab table (line 531), section 8 (line 656), detailed (lines 1028, 1082).
   What cannot be understood: The central promise — save a file, ducks react — depends on a per-room "watch list", but the document never says what a watch list is (paths? patterns?), who puts entries in it (the person, `files.watch` tools, or a duck's declared interest), or whether a pattern in `caresAbout`/a file routine also makes the room watch that path. Section 4 says the router selects ducks by matching the changed path against `caresAbout`, while section 2 says `files.changed` fires only for "the rooms whose watch list holds the file"; a newcomer cannot tell whether a duck can ever react to a path that is not already watched, or who watches it.
   Fix: Define the watch list once (per room, a set of patterns, written by the `files.watch` tools, visible in the files tab), and state explicitly whether `caresAbout`/file-routine patterns are unioned into it at resolve/edit time or are only matched against paths already on it.

2. **Major — replay is declared in two incompatible places with two different enums.**
   Where: section 3 (lines 297–300), section 5 `Tool` type (line 395), section 8 (lines 664–668).
   What cannot be understood: A capability "declares how its tools behave under replay" with `safe | recorded | refused`, while a `Tool` declares `replay: "safe" | "unsafe"` ("may it run again after a crash?"), and section 8 describes a third taxonomy (reproduce for real, recorder, refuse). The same word "safe" means two different things; a newcomer cannot tell whether the policy lives on the capability, the tool, or both, or what `unsafe` corresponds to in the three-value enum.
   Fix: Pick one declaration site and one enum, state whether crash-replay and workshop-replay are one policy or two, and map the values in a single sentence.

3. **Major — a duck is "data" in section 3 and "a plugin" in the alternatives.**
   Where: section 3 (line 216), Overview (line 29), Alternatives "A fixed, built-in core" (line 854).
   What cannot be understood: Section 3 says "A duck is a spec: one versioned document ... It is data." Line 854 says "Ducks, skills, tools, renderers, triggers, market sources and save targets are plugins that attach through hooks." Line 29 says "ducks, skills and plugins attach to it". A reader cannot tell whether a duck is a stored document, a plugin, or both, and therefore what "installing a duck" writes or loads.
   Fix: State plainly that a duck is a registry document (data) and that capabilities/drivers/tab types are the plugins; correct line 854 to name capabilities instead of ducks.

4. **Major — "turn", "run" and "conversation" are never defined, and the same rule is named two ways.**
   Where: section 1 (line 118), section 3 Bounds and resolve (lines 233, 302–318), section 4 (lines 357–359, 363–368, 382).
   What cannot be understood: The document says "one turn per duck per room" and later "the 'one run per duck' rule"; `limits.maxTurns` is "turns per run", then "maxTurns bounds a run; this bounds a conversation"; the conversation key is also duck-per-room. A newcomer cannot tell whether run, turn and conversation are three nested levels, two, or synonyms, nor which limit applies to what.
   Fix: Define the three levels and their keys in one place (e.g. conversation = duck+room, run = one wake's work, turn = one model/tool cycle), then use only those words.

5. **Major — "Three renderers" contradicts a fourth renderer value in the `Surface` type.**
   Where: Goals (lines 61, 73–76), section 6 `Surface` type (line 509), section 6 tab table (lines 525–531).
   What cannot be understood: The goals and section 6 say three renderers (json-render, OpenUI, HTML), but `Surface.renderer` also allows `"markdown"`, and markdown is listed as a tab type. A reader cannot tell whether markdown is a renderer, a tab type, a capability, or all three, and what the "three" counts.
   Fix: Either count four renderers, or say markdown is a text-only tab body outside the renderer set, and make the `renderer` union agree.

6. **Major — "blind" is glossed in a way that contradicts the decision that a blind duck remembers.**
   Where: Goals (line 69), section 3 (lines 226, 314–315), "Decisions the author made" (lines 829–830).
   What cannot be understood: Line 69 glosses blind as "one instruction in, one message out", which reads as stateless; line 829 says a blind duck has one kept conversation and "remembers its earlier turns". The reader cannot tell whether a blind turn starts from an empty context or from the duck's kept conversation, which changes how the same duck behaves between saves.
   Fix: Delete the "one instruction in, one message out" gloss and define blind only as "the turn input excludes the room and its files; conversation history is unchanged".

7. **Major — mounts are stated as unconditional in one place and capability-gated in another.**
   Where: section 3 resolve step 4 (lines 310–311), section 7 (lines 615–624, 641–643).
   What cannot be understood: Section 3 says "`/work` and `/home` always"; section 7 says "`read`, `bash` and the room's own folder come from the workspace capability" and only `/skills` is unconditional. A duck without the workspace capability therefore either has `/work` or does not, and the document says both.
   Fix: Write the mount conditions once (which mount, which grant) and have the other section point at it.

8. **Major — the router acts as a named component but is absent from the seven core parts.**
   Where: section 1 (lines 110–120), section 2 `duck.wake` (line 193), section 4 (lines 334, 363–368), detailed (line 1015).
   What cannot be understood: Section 1 says "The core has seven parts and nothing else" and lists them; the router is then given central work ("Ducks are chosen | router", "Every wake ... goes through the router, so this rule has one home"). A newcomer cannot tell whether the router is a missing eighth part, part of the duck registry, or part of the hook bus.
   Fix: Add the router to the part table or state that it is the duck registry's routing step, and use that name consistently.

9. **Major — document ownership is split in three incompatible ways.**
   Where: section 1 storage row (line 119), section 5 (lines 432, 444–470), section 12 (lines 761–770), detailed (lines 1032, 1039).
   What cannot be understood: Section 1 says storage holds "Documents and entries; the engine shares that connection under a table prefix", implying core-owned documents plus engine tables; section 5 says room-log segments, surfaces and duck documents are "engine documents" and that "only [the engine's transaction] writes entries, documents and tasks together"; section 12 says each schema migrates on its own; the detailed range has both `core/src/documents.ts` (document kinds) and `core/src/storage/documents.ts` (the document store). Section 1 also says "the core ... writes what it can commit", while section 5 says the core never constructs a transaction. A newcomer cannot say which documents live in unprefixed tables, which are engine documents, and which layer writes them.
   Fix: Add one paragraph: the core owns these tables and document kinds; the engine owns `pi_`-prefixed tables; every core document write goes through `Engine.commit`; `storage/documents.ts` is a builder over that commit.

10. **Major — "spike 5" is a dangling reference.**
    Where: section 6 HTML paragraph (line 603), section 13 (lines 812–822), detailed Stage 0 (lines 1264–1278).
    What cannot be understood: "which is what spike 5 asks for" points at no numbered list: section 13 has nine unnamed rows and Stage 0 has nine unnamed rows; counting rows gives "partial tool arguments", which is unrelated to the frame/CSP claim. The word "spike" itself is never introduced as a Stage 0 check.
    Fix: Cite the row by name ("the outside-site frame check, section 13"), number the rows if numbers are wanted, and define "spike" once.

11. **Major — tool names are inconsistent across sections.**
    Where: section 3 (line 623), section 7 (line 638), section 8 (line 665), detailed (lines 1140–1142).
    What cannot be understood: The same read ability is called `read` ("the core `read` tool") in sections 3 and 7, and `read_file` in section 8; section 8 also names `files` and `grep`, which appear nowhere else, while the detailed range gives workspace tools "list, read, write, move and delete" and `files.read` as "read and search". There is no tool inventory, so a newcomer cannot say what tools a duck actually has or whether `files`/`grep` are distinct tools.
    Fix: Add one tool-name table in section 5 or 6 and make every section use those names.

12. **Major — intermediate surface versions are written in section 5 and folded away in section 6.**
    Where: section 5 tool pipeline steps 3–4 (lines 415–418), section 6 (lines 517–521), section 12 (line 784).
    What cannot be understood: Section 5 says "A tool that builds a surface writes intermediate versions as it goes" and the view renders them during the call; section 6 says "A patch inside one turn is folded into that turn's version, so `v1, v2, v3` still means three things that happened, not one per model step", against the rule that "every write makes version N+1". A newcomer cannot tell whether a two-patch turn creates one version or three, or whether a version exists mid-turn.
    Fix: State that intermediate bodies are written and rendered but consume no version number, and are folded into the turn's single version at commit.

13. **Major — client patches are scoped to room-log segments, but the done criterion's unread mark lives outside a segment.**
    Where: section 11 (lines 743–752), section 4 step 6 (line 332), section 1 room-log row (line 117), section 12 (lines 783–797).
    What cannot be understood: The client is patched from a snapshot; section 11 says "a patch sent to a client is computed against the changed room-log segment only". Section 1 puts rooms, members, tabs and unread marks in the Room log part, and section 12 says segments plus an index document; section 4 writes the unread mark "in the same commit as step 5", which changes room/tab state, not a message segment. A newcomer cannot see how the mark, a new tab, or a roster change reaches the client.
    Fix: State the patch scope for each stored kind (segment, index/room metadata, surfaces) and how a commit that touches both produces one client update.

14. **Major — the `files` tab type has two registrants.**
    Where: section 6 tab table (line 531), detailed `plugins/watcher` (lines 1074, 1077, 1083), detailed `plugins/capabilities` (lines 1131, 1139).
    What cannot be understood: Section 6 says `files` is registered by the `files.watch` capability, the watcher manifest says it registers "the `files` tab type", and the capabilities manifest says it registers "the `markdown` and `files` tab types". A newcomer cannot tell which package owns the files tab or its view half.
    Fix: Name one owner in both the feature and detailed ranges, and remove the duplicate registration claim (and the unexplained "two bundled view halves").

15. **Major — `Preview` is used in a binding contract but never defined, and previews are described only for skills.**
    Where: section 9 (lines 684, 690–695), detailed (line 1165).
    What cannot be understood: `featured` requires `preview: Preview`, `Preview` is never defined, and the text says "The preview is a page the skill produced" while `featured` applies equally to duck and plugin entries. A newcomer cannot tell what a preview is for a duck or plugin, where it comes from, or how it is produced.
    Fix: Define `Preview` (fields and source) and say how each entry kind supplies one, or restrict previews to skills.

16. **Major — "room digest" is stored and fed to the model but never defined.**
    Where: section 8 (line 656), detailed (lines 1029, 1068), section 4 catch-up (lines 380–384).
    What cannot be understood: Change records store a "room digest"; the model driver builds turn input "from the spec, the blind setting, the room digest and watched files"; catch-up posts a digest message. The reader cannot tell whether these are one thing, what it contains, who builds it, or how it differs from the digest message.
    Fix: Define the room digest (contents, size cap, builder) and distinguish it from the catch-up digest message.

17. **Major — two different chain depths are both called "depth", with different values and only one limit field.**
    Where: section 3 Bounds (lines 233, 247), section 4 (lines 363–370).
    What cannot be understood: Wake chains are capped "past depth four" and duck-to-duck calls at "Depth three"; `limits` has only `duckCallDepth` and "depth of duck-to-duck calls"; there is no field or default for the wake-chain depth. A newcomer reads a contradiction ("four" vs "three") and cannot tell which limit applies to an orchestrator calling a duck.
    Fix: Name them separately (wake-chain depth, call depth), give each a field and a default, and say how they compose.

18. **Major — the engine and the renderer technologies are used as core vocabulary without definition or link.**
    Where: Overview (line 22), section 1 (line 118), section 2 (line 175), section 6 (line 528), section 13 (line 814).
    What cannot be understood: "the agent engine" and "pi-durable" are the substrate for conversations, durability, waits and commits, yet the document never says what pi-durable is, where it comes from, or links it; json-render, OpenUI and "OpenUI Lang" are named as the product's three renderers with no description or link. Section 13 gives a version number but no definition. A newcomer cannot form a picture of either.
    Fix: Add one sentence each (what it is, what it provides, where its docs are) at first use, and link them.

19. **Nit — `tabs.types` is a list while the renderer is described as fixed and singular.**
    Where: Overview (line 22), section 3 (line 246), section 6 (lines 280, 533–536).
    What cannot be understood: A duck may own several tabs whose types come from `types: string[]`, but "its renderer is fixed", "one renderer per duck", and the `canvas` capability "derives its renderer from that field". Nothing says which element of the list supplies the canvas renderer or whether two canvas types are forbidden.
    Fix: State the rule: at most one `canvas.*` type per duck, or name a separate `canvasType` field.

20. **Nit — the capability registration shape is never specified and disagrees with tab-type registration.**
    Where: section 2 (lines 160, 178), section 6 (lines 525–531), detailed (line 1131).
    What cannot be understood: `Capability` is only a comment ("tools + prompt section + optional tab type"), while `tabTypes` is a separate registration kind and the tab table says capabilities register tab types; the detailed range registers them via the capabilities plugin's manifest. A plugin author cannot tell how to declare a capability or where its tab type goes.
    Fix: Give the `Capability` type and say whether it may carry a tab type or must register it separately.

21. **Nit — "Nothing is dropped" contradicts the coalescing queue.**
    Where: section 4 (lines 357–359, 371–372).
    What cannot be understood: The queue is one slot that "sees the newest event and a count of the ones it missed", so individual events are in fact discarded, while the parked-duck rule says "Nothing is dropped".
    Fix: Say "no event disappears without a count" and use that phrasing in both places.

22. **Nit — "the task lane" is undefined.**
    Where: section 2 (lines 168, 206), detailed (line 1010).
    What cannot be understood: An overrunning hook "is detached to the task lane", but the only nearby concept is `TaskDefinition` ("durable work the engine runs"). A newcomer cannot tell whether the task lane is the engine's durable tasks, a core work queue, or something else.
    Fix: Define the task lane in one sentence and relate it to `TaskDefinition`.

23. **Nit — the timing promises are simultaneously a contract and not one, and the goal's wording differs.**
    Where: Goals (line 55), section 4 (lines 338–343).
    What cannot be understood: "Two promises are the contract: ... about one second ... about eight seconds", immediately followed by "The steps' durations are guidance ... not a contract ... nobody measures them"; the goal says "within a few seconds", which reads as less than eight.
    Fix: Say which two numbers are promises and which per-step numbers are guidance, and make the goal quote the same numbers.

24. **Nit — external referents are used with no gloss.**
    Where: lines 36 and 93 ("as in omp"), 81–84 ("unseel", "anatomy"), 92 ("the way pi handles extensions"), 185 ("tapable"), 292 ("MCP"), 636 ("`npx skills add`").
    What cannot be understood: Each is used to justify a design choice or a compatibility claim, but none is described or linked; a reader cannot evaluate "as in omp" or know what `npx skills add` produces.
    Fix: Add a parenthetical gloss and a link at first use, or move them to a short references list.

25. **Nit — the `DuckSpec` type omits `memories` while the field table lists it.**
    Where: section 3 (lines 227, 236–248, 269–271).
    What cannot be understood: `memories` is a documented Knowledge field but absent from the type; the explanation (a separate document) comes twenty lines later, so a reader comparing table to type sees an incomplete contract.
   Fix: Add a one-line comment in the type saying memories live in the `duck-memory/<id>` document, or move the explanation next to the table.

26. **Nit — the engine port summary omits `commit`.**
    Where: section 1 (line 118), section 5 `Engine` interface (lines 455–462).
    What cannot be understood: Section 1 lists the port as "configure, submit, signal, watch, resume"; the interface also has `commit`, which section 5 treats as the central transaction. A reader cannot tell whether `commit` is part of the port or a detail.
    Fix: Add `commit` to the section 1 list.

27. **Nit — the fan-out cap reads as if only non-model ducks count.**
    Where: section 4 (lines 360–362).
    What cannot be understood: "At most four ducks start per room per change without a model call (the number is a setting)" can be read as "only ducks that do not call a model are capped"; the intended meaning appears to be that the router enforces the cap without a model call.
    Fix: Reword: "The router starts at most four ducks per room per change; it enforces this without a model call."

28. **Nit — "the page's own manifest" is never defined.**
    Where: section 6 (lines 599–601).
    What cannot be understood: A published page's CSP is relaxed when "the page's own manifest declares otherwise"; no published-page manifest format is described anywhere.
    Fix: Define the manifest (file name, fields) or drop the exception.

29. **Nit — two core files are given the same responsibility.**
    Where: detailed (lines 1044–1049), and similarly `engine/session.ts` (line 1032) vs `engine-pi/adapter.ts` (line 1056).
    What cannot be understood: `client/connection.ts` and `client/socket.ts` are both described as "one socket per client, token check, snapshot then patches"; `engine/session.ts` "wraps the adapter behind the port" while `adapter.ts` "implements the Engine port". A reader cannot tell which file is the real one or how they divide.
    Fix: Merge the duplicates or give each a distinct responsibility in one line.

30. **Nit — "kits" appears once in the skill folder listing and is never defined.**
    Where: section 7 (line 632).
    What cannot be understood: A skill folder contains "scripts, kits and references"; references and scripts are explained, kits are not.
    Fix: Define "kit" or remove it.

31. **Nit — "so there is one" is followed by two things.**
    Where: section 6 (lines 497–499).
    What cannot be understood: The sentence argues for one stored citation but then introduces `data-source` (the rendered citation) and `refs` (addressing); a reader cannot tell whether these are one record or two, or which one a save follows.
    Fix: Say "there is one stored copy, in `data-source`; `refs` holds only identifiers".

32. **Nit — saving a surface is said to record its path "on the message".**
    Where: section 10 (line 728).
    What cannot be understood: A surface save need not have a message; the document does not say where the path is recorded then, or how the room shows it.
    Fix: Say the path is recorded on the saved record (message or surface) and shown wherever it is rendered.

33. **Nit — files above 1 MB have no stated behaviour.**
    Where: section 4 (line 330), section 11 (line 748), detailed (line 1086).
    What cannot be understood: Watcher and worker are both capped at "files up to 1 MB"; nothing says what happens to a larger file — skipped, truncated, or handled without a diff.
    Fix: State the over-limit behaviour once.

# Coding and debugging with agents in Duccs

| Author | Status | Date |
| --- | --- | --- |
| Codex, from Yuri’s requirements | Draft for review | 2026-12-24 |

## Overview

Open a C, C++, Rust or Zig project in the browser, keep the channel’s chat beside the code, and ask
a duck about the exact line you are working on. A duck is an agent in that channel. It should be able
to point to a word, discuss a compiler warning, or explain a value at a breakpoint. You should be
able to follow its answer back to the same code and the same point in the run.

Build on the existing **Files** editor, **Chat** conversation and **Pages** directory. The editor
gets the main working area. Chat, tools and pages created by ducks can share that space. A developer
can move between them without losing an unsaved edit, a draft message or a debugging session.

## The Problem

Suppose a function uses both `source.len` and `target.len`. You change the function without saving,
select the second `len` and ask, “Why is this zero?” The program paused in the debugger was built
before your edit.

Today, **Ask in chat** adds a file reference and quotes the selection. A duck that receives
“len” and a path cannot tell which occurrence you meant. Reading the file from disk misses your
edit. Even the latest saved file may differ from the code that produced the value on screen.
A plausible answer about the wrong variable or build can send you looking for a bug that is not
there.

The same gap appears in the tools. The editor can suggest words it has seen. It cannot yet tell
which fields belong to a particular type. Duccs can inspect an agent’s activity. Stepping through
your program, inspecting its memory and tracing an allocation require evidence from that program.
The developer and the duck need to work from the same evidence and know when it has expired.

Adding each tool also exposes a structural problem. A capability can already declare its tools and
settings, yet the duck editor has a separate form for page names and the app copies those names
into the duck configuration. Repeating this pattern for every language, debugger and profiler
would make the duck editor responsible for knowing how each tool works.

## Goals

The numbers refer to the original 42 requests. Each row describes an outcome a developer can check.

| Requests | Goal | How to tell it works |
| --- | --- | --- |
| 3–7, 19–20 | Work in one browser interface | Open, create, edit and save files in all four languages. Changes made on disk appear in Files. If both copies changed, keep the developer’s edits available for comparison. Move, resize and reopen panels at full and half width. Keep the same channel, conversation and duck-created pages. |
| 8, 15–17 | Understand code while editing | Use the Language Server Protocol (LSP) to get completions for the actual type, jump to definitions and find references. Open lint and build errors at their source. Distinguish results for unsaved edits from results for a build. |
| 9–12, 18 | Debug the running program | Break at a line or function, step in, over and out, switch threads and stack frames, inspect variables and watches, and read memory at an address. Show when the open file differs from the build. |
| 13–14 | Explain where memory went | Find an allocation site, see how much memory was live at the peak and what remained at the end, and open the source location. Distinguish retained memory from a reported leak. Show what the profiler could not observe. |
| 21–24 | Ask without copying context | A duck can identify the active file and selection, including unsaved changes, when the developer moves focus to chat. The developer can see what is shared. Ducks can suggest a next step when a new failure appears without repeating the same suggestion. |
| 25–27 | Discuss a precise range of code | A duck can highlight the second `len` and start one thread visible in code and chat. Replies, resolution and reopening work from either place. The thread follows edits or shows that its target is uncertain. Comments leave the source file unchanged. |
| 28–32 | Give ducks the same evidence as the developer | A duck with the relevant capability can query the same language server, lint results, build errors, stack traces, variables, memory and allocation reports. After execution resumes, an old value stays tied to the stop where it was observed. |
| 1–2, 39 | Reuse existing tools | Check which native tools and Duccs plugin interfaces cover each job. Use the existing capability SDK as the starting point. Document any gaps that require new work. |
| 33–38, 40 | Let each module own its settings | Extend the SDK so a module supplies its tools, views and settings form. Configure them together in Capabilities. Choose which capabilities a duck has separately from where their panels appear. Preserve existing page names. Adding a configurable tool must require no special fields in the duck editor. |
| 41–42 | Make the design testable | Carry the [research](reports/Agent%20coding%20in%20Duccs.md) and [interactive mockups](.agents/plans/editor-mocks/index.html) into a file-by-file plan. Verify the workflows with projects in all four languages and compare the running interface with the [desktop](.agents/plans/editor-mocks/code.png) and [half-screen](.agents/plans/editor-mocks/half.png) mockups. |

## Non-Goals

- A separate IDE application, a second conversation or a replacement for the Pages directory.
- Writing custom language servers, debuggers or heap profilers where an existing tool supplies the evidence.
- Giving a duck permission to change source code just because it can comment on a selection.
- Matching every feature of Visual Studio. The editing, debugging and inspection tasks above define the target.

## Critical User Journeys

| Given | When | Then |
| --- | --- | --- |
| A C++ file contains two occurrences of `len` and an unsaved change. | I select the second occurrence, ask a duck about it, and switch files before it answers. | The reply points to the second occurrence in the original revision. Inserting a line moves its highlight. Deleting the expression marks the thread outdated. No source bytes change because of the comment. |
| A Rust project is open in two windows with different edits. | I ask about a type error in one window and move chat below Files. | The duck sees the same diagnostic and revision I saw. The other window keeps its text. My selection, draft and undo history survive the move. |
| A Zig program is paused inside a function. | I inspect a slice, ask about its bytes and resume before the duck’s memory read finishes. | I can see the frame and build the question referred to. A late answer cannot describe the next stop. Missing symbols or unavailable memory are visible. |
| A C test allocates a known block, frees another and leaves one reachable. | I open the heap report and ask which call allocated the most. | The duck and I see the same ranked stacks, workload and units. We can open the site and distinguish the live block from a reported leak. |
| Two ducks have different Canvas page names. | I change one duck’s configuration, reload, and add a plugin with a new configurable panel. | The other duck keeps its name. The plugin supplies its own controls without a change to the duck editor, settings page or channel layout. |

## Technical Plan

### One browser interface and one local owner of the tools

Duccs already serves the browser from a local Bun process. That process will manage the tools on
the user’s machine. The browser owns the editable text and layout. The local process owns language
servers, builds, debug sessions and profile data. The developer and each duck query the same
sessions. This needs no separate IDE server. Some projects will need a local toolchain.

```text
Duccs browser
  Channel header and tabs
  ├── Files / CodeMirror        editor revisions and selections
  ├── Chat and Pages            one conversation and its threads
  └── Tool panels               Problems, Output, Debug, Memory, Heap
                 │
        existing authenticated connection
                 │
Duccs local process
  ├── Room log, watched files and duck turns
  ├── Registered web operations ─┐
  └── Granted duck tools ────────┴── Coding plugin, one set of handlers
                                       ├── Language servers
                                       ├── Build tools and debug adapter
                                       └── Allocation collectors and reports
```

Put the native integrations in one bundled plugin at `plugins/coding/` with independently assignable
capabilities. Its registration function creates the session owners once and injects them into the
web operations and duck tools. Keep shared data types in [contracts](packages/contracts/src/).
[The application](packages/app/src/compose.ts) supplies process limits and tool locations. The core
continues to load plugins and route operations without knowing which languages they implement.

A **project** here means a folder selected for a tool run. A channel may watch files from several
unrelated folders. A file can still be edited by itself. Use the matching watched project folder
when unambiguous and ask the developer to choose when targets overlap. Indexing a project may read
dependencies, build scripts or SDK files outside the channel. It does not expand what a duck can
open. Check paths against the sending channel’s watch rules, including paths returned by tools.
The current [workspace commands](packages/core/src/operations/workspace.ts) combine every channel’s
watch list. Use the existing path checks with a room-specific list for editor and duck requests.

### Reuse the editor and move the panels

Keep [App](apps/web/src/App.tsx), [ChatDock](apps/web/src/ChatDock.tsx), [Files](apps/web/src/files/FileEditor.tsx)
and [Pages](apps/web/src/Pages.tsx). Extend the existing dock. Replace just its manual splitter
with [Dockview Core](https://dockview.dev/docs/core/overview/) for panel groups, moves and sizing.
The room header, navigation rail, tabs and page directory stay in place. The current file editor
keeps its CodeMirror state, open files, disk conflict handling and undo history. The existing chat
log and composer keep their React instances.

Give each live panel one stable container. Move the container as the layout changes. Changing a
[React portal target](https://react.dev/reference/react-dom/createPortal) recreates its contents,
so keep that target fixed even during a move or reset. Close and reopen the chat panel by hiding
and revealing the existing conversation. A move can be performed by dragging or from a placement
menu with the keyboard. Reuse the room’s controls, fonts and focus behavior.

Store the panel IDs, positions, sizes and active group in the local user’s data folder, keyed by channel. Keep the layout
out of the duck’s configuration and out of the project files. Restore only registered panels.
At half width, collapse the tree first, leave the rail icons usable and group secondary tools
behind tabs. Preserve the wider arrangement for when space returns. A missing plugin or invalid
layout falls back to Files with docked chat without discarding work.

### Capability settings belong to their modules

A duck keeps its own [capability grant](packages/contracts/src/duck.ts), including its independent
configuration. The **module** defines the fields, defaults, validation, settings editor, tools,
prompt, contributed panels and any names it supplies for pages. Defaults in Settings seed a new
grant. Changing a default never rewrites existing ducks.

Extend `Capability` and [RegisteredCapability](packages/contracts/src/wire.ts) with settings groups,
panel descriptions and optional view keys. Carry browser components through the existing
[plugin view module](packages/contracts/src/view.ts). Only serializable descriptions cross the wire.
Use [SchemaForm](packages/ui/src/shell/SchemaForm.tsx) for ordinary fields. A module can provide
a custom editor when a schema cannot describe the interaction. Both Settings and the duck editor
open the same controls, with an explicit label identifying either the defaults or the selected duck.
A duck’s Capabilities area lists enabled modules, their available actions, and a Configure action.
Each edit stays in the current draft until Save. Cancel discards it.

Start with [Canvas](plugins/capabilities/src/canvas/index.ts). Each page-producing module declares
the page types it owns and how to read their titles from its grant. Move legacy `tabs.names` entries
to their unique owner. Keep an existing explicit page title. If both locations contain different
names, preserve both and show the conflict. Preserve unknown entries for disabled plugins.
Repeating the migration must produce the same result. Remove the separate tab-name fields from
[DuckSheet](packages/ui/src/shell/DuckSheet.tsx) and their translation in App once old definitions
load through this path.

### From an edit to a duck’s answer

Every result has a source. Three different times matter.

| Evidence | Identity to keep | When it stops describing the current view |
| --- | --- | --- |
| Editor text and language results | Channel, browser session, project, file, revision and selected range | The file changes, the session ends or a result has no provable version. |
| Paused program | Build, debug session, stop number, thread and frame | Execution resumes, the selected frame changes or the process exits. |
| Heap or error report | Build, run, workload, tool version and report ID | A different run is selected. The original report stays available as historical evidence. |

1. **Edit.** [The file buffer](apps/web/src/files/use-files.ts) remains authoritative for unsaved
   text. Send an initial version, then ordered changes per open file. Include the expected prior
   revision. On a gap, request the full current text. Track the last focused file and range separately
   from background tabs. Moving focus to the composer must not clear the selection. Keep independent
   browser windows separate, even when they open the same path.
2. **Ask.** Show a removable context chip with the file, selected lines, unsaved state and any
   selected stop. A normal send captures that context automatically. **Ask in chat** pins the
   selection at the moment it is invoked. Flush outstanding changes before sending. If capture fails,
   retain the draft and offer Retry or Send without context. A manually quoted selection stays visible
   as ordinary message text.
3. **Bind.** Pass a short-lived, single-use reference with the existing `message.post`. Bind it to
   the authenticated connection, channel and resulting message ID. Pin that revision while its
   turns are queued or running. Copy no full buffer into the public room log. A later file switch
   must not redirect the question. If the original snapshot is gone, report that fact.
4. **Deliver.** Use [the existing duck wake hook](packages/contracts/src/hooks.ts) to supply
   the file, range and evidence identifiers allowed for that duck. [Core dispatch](packages/core/src/core.ts)
   currently obtains the hook’s answer but passes the original instruction to the session. Honor
   the returned input, carry the originating event through the turn, and pass it to both model and
   driver calls in [ToolContext](packages/contracts/src/tools.ts). A tool resolves the snapshot
   from that turn. A duck cannot select a different window by guessing a reference.
5. **Answer.** Recheck the duck’s membership, current grants, room paths and requested revision
   before returning evidence. If the language server has already moved on, use a matching cached
   result or report that the answer is stale. Never roll back a live editor to answer an older
   question. Release snapshots after the last dependent turn, on revocation or at the configured
   lifetime limit.

The developer can enable suggestions per duck for a new diagnostic, failed build or stopped exception. Deduplicate
by channel, duck, cause and source location until the problem clears. Use the existing turn queue,
fan-out limits and silent response behavior. Cursor moves, streamed output and the duck’s own
suggestion must not trigger a new turn. A manual question always works independently.

### One discussion attached to one range

Use the [room log](packages/core/src/rooms/log.ts) and the existing `threadRoot` replies. A new
code comment creates a root message with a source range. Store the file identity, revision,
start and end offsets, and a small fingerprint of the selected text and its neighbors. Give each
independent comment its own root, even when a duck returns several in one turn. Opening a thread
from the margin or from chat leads to the same replies and resolution state.

Use [CodeMirror decorations](https://github.com/codemirror/view/blob/main/src/decoration.ts)
to paint the highlight. Map the range through the editor’s [change descriptions](https://github.com/codemirror/state/blob/main/src/change.ts).
Use zero-based UTF-16 offsets in normalized editor text. Exclude the end position from the range. Convert line endings and the language server’s negotiated position encoding at
the boundary. Cover emoji, tabs and Windows line endings in tests.

After an external edit or reload, recover only a uniquely matching target. Follow a rename when
the file identity is known. If the target disappeared, was replaced or matches twice, keep the
discussion available as outdated and offer manual reattachment. Resolve, reopen and reattach
are recorded against the root message. None of these actions calls `file.write`.

### One operation for each job

Register the browser’s operations through [commands.define](packages/contracts/src/operation.ts).
Extend [useCore](apps/web/src/connection/use-core.ts) and the [existing client](packages/client/src/index.ts)
to make the registered operations available to plugin views. Both a web operation and a duck tool
call the same plugin function after the checks for their respective callers. Keep the protocol
messages exchanged with external tools private to the plugin.

| Proposed operation family | Browser action | Duck capability |
| --- | --- | --- |
| `coding.document` and `coding.context` | Sync a revision, update focus, capture a question | Read the shared file, revision, selection and requested excerpt. |
| `coding.language` and `coding.build` | Complete, navigate, check, build, cancel or open errors | Query symbols, references, diagnostics and bounded build output. |
| `coding.review` | Start, reply to, resolve, reopen or move a thread | Highlight a validated range, comment and reply. |
| `coding.debug` | Start, set breakpoints, step, resume, stop, select a frame or evaluate an expression | Inspect a stop, stack, scopes and values. Execution stays with the developer. |
| `coding.memory` and `coding.heap` | Inspect bytes, collect or import a report and filter stacks | Read a bounded memory range or request a ranked report and individual allocation stacks under separate grants. |

The existing [connection](packages/core/src/client/connection.ts) waits for most requests in arrival
order. A build or a model turn must not block completion or cancellation. Acknowledge long jobs with
an ID, issue progress and completion only to subscribed connections, and keep independent requests
in flight under application limits. Order edits per document and debugger commands per session.
Combine identical outstanding reads for the same revision and access scope. Cancelling one reader
does not cancel another reader’s work. Discard results whose revision or stop has expired.

### Language tools and builds

The plugin owns one language session per compatible project, target, toolchain and set of unsaved
documents. Ducks reuse that session. Two windows with different text for the same file need
isolated sessions. Use Microsoft’s [language server protocol libraries](https://github.com/microsoft/vscode-languageserver-node)
for the server connection and CodeMirror’s [completion](https://github.com/codemirror/autocomplete)
and [lint](https://github.com/codemirror/lint) extensions for presentation. Keep basic word
completion available when a server is missing and label that state.

| Language | Tools to use | What the project must provide |
| --- | --- | --- |
| C and C++ | [clangd](https://clangd.llvm.org/features) with clang-tidy checks | Use [compile commands](https://clangd.llvm.org/design/compile-commands) for includes, macros, target and language standard. Show a warning when only fallback flags are available. Use the project’s build target for the executable. |
| Rust | [rust-analyzer](https://rust-analyzer.github.io/book/features.html), Cargo and [Clippy](https://doc.rust-lang.org/clippy/usage.html) | Keep package, features, profile and target together. Use [Cargo messages](https://doc.rust-lang.org/cargo/reference/external-tools.html) to identify diagnostics and the executable produced. |
| Zig | [ZLS](https://zigtools.org/zls/install/) paired with a compatible Zig toolchain | Use the project’s [build steps](https://ziglang.org/learn/build-system/). Report [check results](https://zigtools.org/zls/guides/build-on-save/) separately from whether a runnable program was produced. |

Track what each server actually supports. Apply a proposed completion and its additional edits as
one undoable change only if the request still matches the buffer. A diagnostic without a
[document version](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/language/publishDiagnostics.md)
is shown as unverified. Keep compiler output separate from live lint. For each build record the
target, arguments without secrets, tool versions, executable identity and known source versions.
If sources changed during the build or the executable came from elsewhere, mark its provenance
uncertain. Offer to save and rebuild. Never save unsaved work as a side effect of inspecting it.

### Stepping, memory and allocations

Use [LLVM’s lldb-dap](https://lldb.llvm.org/use/lldbdap.html) through the
[Debug Adapter Protocol](https://microsoft.github.io/debug-adapter-protocol/overview). The plugin
manages one session for the chosen executable. The browser controls execution. Ducks observe
through their assigned tools. Keep the existing Duccs agent inspector separate from the program
debugger.

- **Debug.** Set line and function breakpoints and show whether the adapter verified them. Support
  pause, continue, step in, over and out. Load threads, frames, scopes, locals, child values and
  watches as the developer expands them. Open a frame at its source. Show missing symbols and
  optimized-out values explicitly. Evaluation can run program code, so reading locals must never
  imply permission to evaluate a new expression.
- **Memory.** Begin with a 256-byte hex and text view at an adapter-provided memory reference.
  Page in either direction and show unreadable gaps. Enable reads only when the adapter declares
  [memory support](https://microsoft.github.io/debug-adapter-protocol/specification#Requests_ReadMemory).
  Invalidate frame, variable and memory handles on resume, restart and exit.
- **Heap.** Run an allocation collector against a chosen build or import a saved report. Use
  [DHAT](https://valgrind.org/docs/manual/dh-manual.html) for allocation sites, total bytes, bytes
  live at the global peak and bytes at exit. Use [Massif](https://valgrind.org/docs/manual/ms-manual.html)
  for a timeline and [Memcheck](https://valgrind.org/docs/manual/mc-manual.html) for classified
  leaks and invalid accesses. Keep separate runs separate. Link stacks to source, state the units
  and flag missing symbols. An arena may expose only its backing allocation. Report that limitation
  instead of inventing individual objects or treating every retained byte as a leak.

### Installation, isolation and failure behavior

[Duccs packaging](scripts/build-core.ts) already ships the Bun executable, web assets and plugins.
Use an explicitly configured tool first, then a compatible project or system installation, then an
available packaged tool for that target. Record the chosen path and version. Show missing tools
and version mismatches in the module’s settings. Verify each operating system, architecture,
language and collector combination before advertising it. The report viewer must work without
the collector installed. Editing and chat stay available if a tool is missing or crashes.

Launch children on demand using the existing process owner and [Bun process APIs](https://bun.sh/docs/runtime/child-process).
Use an executable and argument list, a project working directory and a minimal environment.
Project configuration can [execute build scripts](https://doc.rust-lang.org/cargo/reference/build-scripts.html).
Selecting code to read must not silently run an unfamiliar project. Make enabling local project
tools a visible action. Stop owned children on cancellation, plugin unload or application exit.
Detaching the last view releases idle language servers. Moving a panel never stops a run.

Keep generated HTML pages on the existing separate origin. Verify the app’s origin during
[browser socket upgrades](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
Expose new operations explicitly to the web client. No raw protocol relay, shell command or
memory dump goes to every connected client. Bound report size and parsing work, and disable
[external resources in XML](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html).

A duck’s existing shell or workspace tools may independently grant broader access. Show those
grants alongside the coding tools. The new checks limit what the coding features supply. They
cannot confine an already trusted plugin or erase a value already sent to a model. Distinguish
temporary editor state from excerpts, comments and tool results that can persist in a conversation.

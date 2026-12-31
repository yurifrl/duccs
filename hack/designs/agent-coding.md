# Coding and debugging with agents in Duccs

| Author | Status | Date |
| --- | --- | --- |
| Codex, from Yuri’s requirements | Approved scope · workspace baseline implemented · IDE integration proposed | 2026-12-25 |

## Overview

Open a C, C++, Rust or Zig project in the browser, keep the channel’s chat beside the code, and ask
a duck about the exact line you are working on. A duck is an agent in that channel. It should be able
to point to a word, discuss a compiler warning, or explain a value at a breakpoint. You should be
able to follow its answer back to the same code and the same point in the run.

Build on the existing **Files** editor, **Chat** conversation and **Pages** directory. The editor
gets the main working area. Chat, tools and pages created by ducks can share that space. A developer
can move between them without losing an unsaved edit, a draft message or a debugging session.

In a chat, open **Files** and choose **Add workspace** for a folder or **Add file** for one file.
A chat can have several of each. You can edit a file immediately. To follow changes, right-click
a file or folder and choose **Enable watch**. Use **Duck access** on the attached item to choose
what each duck can do. The IDE will use these same workspaces and controls.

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

Use each named goal and its test as the requirement. The first column preserves references to the
original discussion. Its numbered list is unavailable, so the numbers alone cannot verify coverage.

| Earlier references | Goal | How to tell it works |
| --- | --- | --- |
| 3–7, 19–20 | Work in one browser interface | Add multiple folders and individual files in Files. Open, create, edit and save in all four languages with zero watches. Show disk changes and preserve conflicting drafts for comparison. Move, resize and reopen panels at full and half width. Keep the same chat and duck-created pages. |
| 8, 15–17 | Understand code while editing | Use the Language Server Protocol (LSP) to get completions for the actual type, jump to definitions and find references. Open lint and build errors at their source. Distinguish results for unsaved edits from results for a build. |
| 9–12, 18 | Debug the running program | Break at a line or function, step in, over and out, switch threads and stack frames, inspect variables and watches, and read memory at an address. Show when the open file differs from the build. |
| 13–14 | Explain where memory went | Find an allocation site, see how much memory was live at the peak and what remained at the end, and open the source location. Distinguish retained memory from a reported leak. Show what the profiler could not observe. |
| 21–24 | Ask without copying context | A duck can identify the active file and selection, including unsaved changes, when the developer moves focus to chat. The developer can see what is shared. Ducks can suggest a next step when a new failure appears without repeating the same suggestion. |
| 25–27 | Discuss a precise range of code | A duck can highlight the second `len` and start one thread visible in code and chat. Replies, resolution and reopening work from either place. The thread follows edits or shows that its target is uncertain. Comments leave the source file unchanged. |
| 28–32 | Give ducks the same evidence as the developer | A duck with the relevant capability can query the same language server, lint results, build errors, stack traces, variables, memory and allocation reports. After execution resumes, an old value stays tied to the stop where it was observed. |
| 1–2, 39 | Reuse existing tools | Check which native tools and Duccs plugin interfaces cover each job. Use the existing capability SDK as the starting point. Document any gaps that require new work. |
| 33–38, 40 | Let each module own its settings | Extend the SDK so a module supplies its tools, views and settings form. Configure them together in Capabilities. Choose which capabilities a duck has separately from where their panels appear. Preserve existing page names. Adding a configurable tool must require no special fields in the duck editor. |
| 41–42 | Make the design testable | Carry the [research](../../reports/Agent%20coding%20in%20Duccs.md) and [interactive mockups](../../.agents/plans/editor-mocks/index.html) into a file-by-file plan. Verify the workflows with projects in all four languages and compare the running interface with the [desktop](../../.agents/plans/editor-mocks/code.png) and [half-screen](../../.agents/plans/editor-mocks/half.png) mockups. |

## Non-Goals

- A separate IDE application, a second conversation or a replacement for the Pages directory.
- Writing custom language servers, debuggers or heap profilers where an existing tool supplies the evidence.
- Giving a duck permission to change source code just because it can comment on a selection.
- Matching every feature of Visual Studio. The editing, debugging and inspection tasks above define the target.

## Critical User Journeys

| Phase | Given | When | Then |
| --- | --- | --- | --- |
| Files today | I add two folders and a loose Zig file to one chat. A second chat uses the first folder. | I enable watch on `src/`, stop watching `src/generated/` and edit an unwatched header. | Files saves the header. Watching shows the chosen subtree with its exception. The other chat keeps its own watches and duck access. The Zig file exposes no siblings. |
| Browser | A C++ buffer contains two occurrences of `len` and an unsaved change. | I select the second one, ask a duck and switch files. | Its reply still points to the selected occurrence. Inserting a line moves the highlight. Deleting the expression marks the thread outdated. Commenting leaves the source untouched. |
| Browser | I have different Rust edits in two windows. | I ask about an error, then move chat below Files. | The duck sees the diagnostic and revision from the sending window. Moving the panel preserves my undo history, selection and draft. |
| Browser | My C example builds for WebAssembly without tools installed locally. | I run it, inspect a known byte and ask about a failed run. | Both of us see the same build, output, trap location and captured bytes. If the program did not expose memory, the inspector explains why. |
| Browser | Two ducks have different Canvas page names. | I edit one grant, reload and install a module that provides a panel and a settings form. | The other duck keeps its title. I can configure and place the new panel without a change to the app shell. |
| Native | A Zig program is paused inside a function. | I select a frame, ask about a slice and resume before the duck finishes reading it. | The answer identifies the original stop or reports it expired. It cannot describe the next stop as the first. |
| Both | A C workload allocates, frees and retains known blocks. | I import a report in the browser or collect it locally in the native phase. | The duck and I see the same ranked allocation sites, units and coverage. We can distinguish retained bytes from a classified leak. |

## Technical Plan

### Run new tools in the browser first

**Phase 1** keeps the existing Duccs process for chat, ducks, disk access, opt-in watches and serving the app.
The Duccs build retrieves and verifies the tools. At startup and first use the browser loads
only installed assets from Duccs. A project build compiles the developer’s source in a worker.
Language servers, compilers, the debugger, programs and report readers use browser workers and
WebAssembly (Wasm). Phase 1 starts no native IDE processes and uploads no project to a build
service. The target stays explicit. A Wasm build can behave differently from a native
one. Show the target on the run, in the inspector and in answers that cite it.

**Phase 2** adds explicit native targets on Linux and macOS. Only then will the existing Duccs
process manage local compilers, language servers, debuggers and allocation collectors. The user
chooses the target. A native session has its own build and results.

```text
Browser window
  Existing Files, Chat and Pages ── movable panels and one CodeMirror buffer per file
       │
  Coding plugin view ──┬── language, compiler, run and report workers
       │               └── browser debug session · LLDB worker ↔ WAMR worker
       │
       ↕ existing authenticated connection, private requests and replies
       │
Duccs process
  Room log, workspace files, opt-in watches, duck turns
       │
  Coding plugin ─── checks the grant, channel, turn and requested revision
       ├── phase 1   asks the originating window for a result
       └── phase 2   can also query the selected native tool session
```

A channel is a `Room` in the contracts. A plugin registers capabilities. Each capability defines
its settings, tools and panels. A grant assigns that capability and its configuration to one duck.
A view module is the browser code that renders the registered contributions. A provider answers
a typed query for an attached project and reports the actions available for its target.

Ship one plugin in `plugins/coding/` with a browser view and independently assignable capabilities.
Use the [existing SDK](../../packages/contracts/src/plugin.ts) for registration. Define the shared
requests and results in [contracts](../../packages/contracts/src/). The same controls and duck tools
operate on either target. Keep language-specific rules in the provider for that language.

### Workspaces and file watches in Files

**Available today.** A workspace is a saved folder or a single file. A link connects it to a chat.
The [Files explorer](../../apps/web/src/files/FileExplorer.tsx) and its [picker](../../apps/web/src/files/use-workspaces.ts)
use `workspace.browse` to list one directory at a time on the machine running Duccs. The browser
can add an item with `workspace.open` and the current `roomId`, or link a saved folder through
`workspace.change`. A new link starts with empty watches and grants. Opening a file in the editor
refreshes it from disk independently of watches.

The [workspace library](../../packages/core/src/workspaces.ts) stores one `workspaces` document
(`WORKSPACE_LIBRARY`). Each entry has an ID, name, canonical root, kind (`dir` or `file`) and
channel links. Each link owns its `roomId`, `watches` and `grants`. The same folder can appear
in several chats under the same name with different rules. Roots cannot overlap within a chat.
Adding a file inside a linked folder opens it under that folder. A loose file covers exactly
one literal path, even if the name contains glob characters. Removing its last link drops the
loose file from the library. A folder stays available for reuse until explicitly forgotten.
Neither action deletes the item from disk.

Removing a duck from the room discards its grants on every link in that room. Adding it back
starts with **No access**, **Include in context** off and **Wake on change** off. Other chats
keep their own grants.

| Choice in Files | Effect in this chat |
| --- | --- |
| **All files** or **Watching** | Switch the explorer view. Both use the same links. Filtering leaves editor tabs, grants and tool inputs intact. |
| **Enable watch** or **Stop watching** | Use the eye control or context menu on a file or folder. The closest explicit choice wins. A folder covers visible descendants including future files. Hidden paths require explicit marks. A new choice on a parent replaces choices below it. |
| **Mute change cards** or **Show changes in chat** | A watched file can stay **Watching quietly**. Duccs still records changes and applies each duck’s context and wake settings. |
| **Duck access** | For each duck, set file access, **Include in context** and **Wake on change** independently. The defaults are **No access**, off and off. |
| **Remove from chat** | Disconnect this link and drop its watches and grants. Preserve files on disk and other chats’ links. Protect unsaved edits before disconnecting. |

The [workspace contract](../../packages/contracts/src/workspace.ts) stores marks relative to the
root (`.` for the root). `workspacesIn` projects the links for one room and `watchForPath` applies
the nearest mark. For example, watch `src/`, exclude `src/generated/`, then re-enable one file
inside it. A missing explicit mark can still be removed. A move through Files within a workspace
updates existing marks across its linked chats. Deleting a file or empty folder is a separate
disk operation. The library protects all saved roots, including folders saved in other chats.
Files refuses to move or delete a root or an ancestor of any root.

For a non-text file covered only by a folder watch, the watcher remembers the new snapshot
without recording a change or waking a duck. Mark the file explicitly to opt it into change
reporting. This differs from muting the chat card for an otherwise recorded change.

[File operations](../../packages/core/src/operations/workspace.ts) already require `roomId` on
`file.read` and `file.write`. Resolve the room’s current scope, then apply
[`workspacePath`](../../packages/contracts/src/watch-paths.ts) to workspace paths. Reject traversal
outside the item, paths through links and the private Duccs data folder. A picker listing gives
a duck no access. For tools to read saved files, a duck needs read or write access on that link
and the `files.read` or `workspace` capability. Writing requires write access and `workspace`.
These rights cover the attached item, including unwatched files. **Include in context** lets a
non-blind duck receive watched file content. **Wake on change** can start a turn for a watched
change. Neither switch grants a file tool or access to an unsaved buffer.

Watched text shares a [65,536-byte limit](../../packages/contracts/src/limits.ts) per turn.
Each file contributes its entire text if available and within the remaining budget, otherwise
its path. The default fan-out limit starts at most four eligible ducks per save in routing order.

[Previous watches](../../packages/core/src/rooms/watch.ts) remain compatible. An overlapping
`room-watch` rule pauses while the workspace is linked and can resume after removal. Other rules
continue independently. [Older workspace documents](../../packages/contracts/src/documents.ts)
load their `files` as individual marks, map `notify: false` to quiet files and retain grants.
The next edit saves the current format.

### Selecting inputs for browser tools

**Proposed.** Choose one linked item and a target in Files. A coding attachment is a temporary
session for the authenticated window, room, existing `workspaceId` and target. It ends on close,
disconnect, unlink, explicit detach or target change. Relinking the same folder requires a fresh
attachment. Moving a panel, focusing Chat, muting a card or changing a watch preserves the session.
Recheck the live link and the relevant permissions on every request. The workspace link controls
disk scope. The context chip and coding capabilities control which editor evidence reaches a duck.

Show the relative paths selected for the project. Validate each input and each path a tool returns
against this one item, even when the room has other workspaces. A loose file supports single-file
actions only. If a required include falls outside the selection, identify it and mark the affected
action unavailable. Attaching a folder triggers no recursive import or watch.

Read selected project files through Files with bounded concurrency. Include unwatched dependencies.
Overlay unsaved buffers in the sending room and window, including inactive tabs. Hash the ordered
relative paths and contents with the effective language flags, target, sysroot and provider versions.
Recheck saved inputs against disk and editor revisions against the buffers before accepting a capture.
A watch cursor cannot prove that an unwatched header stayed unchanged. Retry a changed capture once,
then report stale input. Use the immutable input for analysis, builds and questions. Keep each
displayed diagnostic with its input. Changing only a header changes the input even if `main.cpp`
is identical.

Build the worker filesystem from this selection and the packaged toolchain. Keep writes there until
an explicit Files save. Never mount the home folder, pass host credentials or expose a network import
to a guest.

### Reuse the editor and move the panels

Keep [App](../../apps/web/src/App.tsx), [ChatDock](../../apps/web/src/ChatDock.tsx), [Files](../../apps/web/src/files/FileEditor.tsx)
and [Pages](../../apps/web/src/Pages.tsx). Extend the existing dock. Replace just its manual splitter
with [Dockview Core](https://dockview.dev/docs/core/overview/) for panel groups, moves and sizing.
The room header, navigation rail, tabs and page directory stay in place. The current file editor
keeps its CodeMirror state, open files, disk conflict handling and undo history. The existing chat
log and composer keep their React instances.

Give each live panel one stable container. Move the container as the layout changes. Changing a
[React portal target](https://react.dev/reference/react-dom/createPortal) recreates its contents,
so keep that target fixed even during a move or reset. Collapse chat to its icon and restore the existing conversation
from the same control. The sidebar collapses to an icon rail. A move can be performed by dragging or from a placement
menu with the keyboard. Reuse the room’s controls, fonts and focus behavior.

Store panel IDs, group positions, sizes, collapse states and the active group with the room in
the local data folder. Keep layout out of duck configuration and project files. Restore only
registered panels. Window-local buffers, selected frames and active files never enter this record.
At half width, collapse the tree first, leave the rail icons usable and group secondary tools
behind tabs. Preserve the wider arrangement for when space returns. A missing plugin or invalid
layout falls back to Files with docked chat without discarding work.

### Capability settings belong to their modules

A duck keeps its own [capability grant](../../packages/contracts/src/duck.ts). Its capability owns
the schema, defaults, validation, controls, tools, prompt, panels and page titles. Settings seeds
a new grant with the configured defaults. Later changes leave existing ducks untouched. Reset
restores the capability’s declared defaults in the current draft. Only Save writes that draft.
Keep [Duck access](../../apps/web/src/files/Workspaces.tsx) in Files. Its per-chat permissions
belong to the workspace link and stay out of capability defaults and duck settings. Resetting a
coding grant cannot change which files the duck can read on disk.

Extend `Capability` and [RegisteredCapability](../../packages/contracts/src/wire.ts) with settings groups,
panel descriptions and optional view keys. Carry browser components through the existing
[plugin view module](../../packages/contracts/src/view.ts). [Core discovery](../../packages/core/src/core.ts) currently skips views with no tab types.
Include modules that offer only a settings editor, a panel or an editor extension.
Only serializable descriptions cross the wire.
Use [SchemaForm](../../packages/ui/src/shell/SchemaForm.tsx) for ordinary fields. A module can provide
a custom editor when a schema cannot describe the interaction. Both Settings and the duck editor
open the same controls, with an explicit label identifying either the defaults or the selected duck.
The duck editor lists enabled capabilities, their actions and Configure. The same editor in Settings
changes defaults for future grants. Cancel discards the draft. The host never interprets individual
fields such as a Canvas title.

Start with [Canvas](../../plugins/capabilities/src/canvas/index.ts). Each page-producing module declares
the page types it owns and how to read their titles from its grant. Move legacy `tabs.names` entries
to their unique owner. Keep an existing explicit page title. If both locations contain different
names, preserve both and show the conflict. HTML and Website can both produce the same page
type. Leave ambiguous entries in place until their owner is known. Preserve unknown entries for
disabled plugins.
Repeating the migration must produce the same result. Remove the separate tab-name fields from
[DuckSheet](../../packages/ui/src/shell/DuckSheet.tsx) and their translation in App once old definitions
load through this path.

### From an edit to a duck’s answer

Record which revision, stop or run each result describes and when it becomes historical.

| Evidence | Identity to keep | When it stops describing the current view |
| --- | --- | --- |
| Editor text and language results | Channel, window, workspace ID, attachment, project input, target, file, revision and selected range | Any input changes, the provider restarts or a result has no provable version. |
| Program state | Build, run, stop number and available thread and frame | Execution resumes or exits. Changing frame changes the selection. Saved captures keep their original identity. |
| Heap or error report | Report ID and format. Include build, run, workload and collector version only when verified. | A different run is selected. An unlinked import remains independent. |

1. **Edit.** [The file buffer](../../apps/web/src/files/use-files.ts) remains authoritative for unsaved
   text. Send the language worker an initial version, then ordered changes with the prior
   revision. On a gap, request the full current text. Track the last focused file and range separately
   from background tabs. Moving focus to the composer must not clear the selection. Keep independent
   browser windows separate, even when they open the same path.
2. **Ask.** Show a removable context chip with the file, selected lines, unsaved state and any
   selected stop. When sent, the visible chip shares that context automatically with the listed
   eligible ducks. **Ask in chat** pins the selection as soon as it is invoked. Flush pending edits
   before capturing. If capture fails, retain the draft and offer Retry or Send without context.
   A manually quoted selection remains visible as ordinary message text.
3. **Bind.** Attach a short-lived reference to `message.post`. Bind it to the authenticated
   connection, room, coding attachment and committed message. Keep source in the sending window.
   A matching path in another chat, folder or window cannot replace the pinned input. Keep the
   draft until the log confirms acceptance.
4. **Deliver.** A wake selects a duck for a turn, one execution against one event. [Core dispatch](../../packages/core/src/core.ts)
   must honor replacement text from the [wake hook](../../packages/contracts/src/hooks.ts). Carry
   the original event separately in [ToolContext](../../packages/contracts/src/tools.ts). At
   dequeue and on each retry, the host validates live membership, winning grants, consent,
   the room’s link to this workspace, file scope, connection and expiry **before** giving protected
   input to the model or driver. A timed-out hook cannot authorize access. Missing context produces
   a visible failure.
5. **Answer.** Repeat the checks before a tool reads and before its answer is delivered. Match
   the exact input or return stale. Never roll back a live editor to answer an older question.
   Release a capture when its last dependent turn settles, at expiry or on revocation.

| Situation | Effective input and audience |
| --- | --- |
| Context chip and context grant | Preview the file, range, unsaved status, optional stop, recipient ducks and retention before sending. Each additional query needs its own grant. |
| Removed chip or missing context grant | Send no editor ticket to that duck. A non-blind duck still receives ordinary chat and any saved context permitted by the room’s current marks and grants or active previous watches. Show independent file, workspace and shell access beside the chip. |
| Blind duck | Preserve the existing blind wake text. No quotes, automatic excerpts, implicit ticket, tool query from this event or automatic suggestion. |
| Public content | Quotes, messages, published change cards, explicit comments and text in a reply are visible in the room. Muting future cards or removing a grant cannot recall prior disclosures. |
| Private query | Only the issuing window and selected turn handle the requested evidence. Persist a typed summary of the operation and outcome. Keep raw excerpts, arguments, bytes and values out of progress broadcasts, logs, history, the agent inspector, CLI output and replay. |
| Opted-in suggestion | A new failure can authorize a limited query for the enabled duck and attachment. Suggestions start off. A file watch or **Wake on change** alone cannot authorize a coding query. |

Replay means rebuilding a turn from stored history. It can show the redacted summary but never
reissue a live query. A later ordinary reply can discuss the published text. Fresh evidence
requires a new authorized capture. A manual question is independent of suggestion suppression.

### One discussion attached to one range

Use the [room log](../../packages/core/src/rooms/log.ts). One comment creates one root message
with a range and a fingerprint, even if another comment came from the same turn. Set `threadRoot`
on each reply, resolution and reattachment to that root message’s `id`. Both the margin and
chat open the same thread. The host keeps its root when waking a duck to answer a follow-up.

Use [CodeMirror decorations](https://github.com/codemirror/view/blob/main/src/decoration.ts)
to paint the highlight. Map the range through the editor’s [change descriptions](https://github.com/codemirror/state/blob/main/src/change.ts).
Use zero-based UTF-16 offsets in normalized editor text. Exclude the end position from the range. Convert
line endings and the language server’s negotiated position encoding at the boundary.
Cover emoji, tabs and Windows line endings in tests.

After an external edit or reload, recover only a uniquely matching target. Follow a rename when
the file identity is known. If the target disappeared, was replaced or matches twice, keep the
discussion available as outdated and offer manual reattachment. Resolve, reopen and reattach
are recorded against the root message. None of these actions calls `file.write`.

### How a duck queries a browser tool

The browser view calls the active provider directly for a completion or a memory read. A duck
uses the same provider through the coding plugin. Register private operations with
[commands.define](../../packages/contracts/src/services.ts#L164-L165) and expose them to trusted views through
[useCore](../../apps/web/src/connection/use-core.ts) and the [client](../../packages/client/src/index.ts).
Keep raw language and debugger protocols inside their providers.

1. The view registers the available actions for its project and sends a context reference with a
   question. Duccs derives the window identity from the authenticated connection.
2. The duck requests a bounded result. The plugin checks its grants and the turn’s reference. It
   sends one typed request to that window with an ID, expected revision or stop, and deadline.
3. The window verifies the reference, reads the matching state and replies through a registered
   operation. The plugin checks the sender, ID, result schema, size and current permissions before
   completing the tool call. Reject late, duplicate and wrong-window replies. Closing the window,
   revoking a grant or timing out ends pending reads. A disconnected window means “unavailable.”
4. In phase 2 the same request can resolve directly against the selected native session. There
   is no automatic retry on another target.

| Capability | Developer controls | What a granted duck can do |
| --- | --- | --- |
| Context | Include or remove a file, selection and run | Read the shared range and bounded excerpts at that revision. |
| Language and build | Complete, navigate, check, build, run and cancel | Query symbols, references, diagnostics, errors, output and trap locations. |
| Review | Start, reply, resolve, reopen or move a thread | Highlight a validated range, comment and reply. |
| Debug | Choose breakpoints, step, resume, stop, select a frame or evaluate an expression where supported | Inspect the captured stop, stack, scopes and values. Execution stays with the developer. |
| Memory and heap | Inspect bytes, collect or import reports and filter stacks | Read a bounded range or query allocation sites and stacks under separate grants. |

The [connection](../../packages/core/src/client/connection.ts) currently waits for most requests in arrival
order. If posting a message waits for a duck and its reply waits behind that post, both hang.
Let authenticated replies and cancellation proceed while a turn is running. Keep independent jobs
in flight under application limits. Order changes per document and controls per debug session.
Cancel a reader without interrupting other readers. Never broadcast a worker request or its data.

### Phase 1 · Editing, building and running in the browser

Keep CodeMirror 6 and its [completion](https://github.com/codemirror/autocomplete) and
[lint](https://github.com/codemirror/lint) extensions. Use [CodeMirror’s LSP client](https://github.com/codemirror/lsp-client)
over worker messages. Use one [CodeMirror workspace](https://github.com/codemirror/lsp-client/blob/main/src/workspace.ts)
per coding attachment and language. Isolate the room, window, workspace and target even when
two sessions share an absolute path. Files owns all editor states. Removing a view leaves its
unsaved buffer available to the client. Only that client issues LSP document changes. The worker
hosts the language server. A server restart invalidates pending results.
Test each server’s advertised actions. Apply a completion and its additional edits as one undoable
change only if the buffer still matches. Mark diagnostics without a
[document version](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/language/publishDiagnostics.md)
unverified. Keep word suggestions available and clearly labeled if semantic completion is unavailable.

Start with C and C++ to prove the entire path from a type-aware completion to a question about a
failed run. The [browser support matrix](../../reports/Agent%20coding%20in%20Duccs.md#browser-support-matrix)
separates results from standalone trials and requirements for Files. Test each operation on the
project, tool versions, target and browser to be shipped. Successful compilation says nothing
about the availability of completion, a debugger or an allocator probe.

| Language | Browser components to test | First project to test and known limits |
| --- | --- | --- |
| C and C++ | Start with the matched [Clang, LLD and clangd assets](https://github.com/seo-rii/wasm-llvm) used by the browser debugger. Compare [YoWASP](https://www.npmjs.com/package/%40yowasp/clang?activeTab=versions) and the [standalone clangd build](https://github.com/guyutongxue/clangd-in-browser) during testing. | Build a small program with a local header and the packaged Wasm libraries. Match the server’s includes, macros and standard to the compiler. Flag incompatible host headers and build commands. |
| Zig | The [wasm-idle Zig compiler profile](https://raw.githubusercontent.com/seo-rii/wasm-idle/d302d1bcd893cca4062441c09434cccd9568abc7/wasm-zig/runtime-build.json) compiled the sibling project. The [Zigtools playground](https://github.com/zigtools/playground/blob/main/build.zig) supplied a separately tested ZLS worker. | Pin a compatible pair from reproducible builds and verify the standard library, version and target. Sibling navigation worked in the trial. Require separate evidence for diagnostics, custom build steps and clean debugger exit. |
| Rust | The [browser rustc build](https://github.com/seo-rii/wasm-idle#browser-lldb-debug-runtime) ran one self-contained `wasm32-wasip1` source. Evaluate [Rubrc’s analyzer](https://github.com/oligamiq/rubrc) independently. | The tested interface supplies a single source string. Gate each project shape. A compiler diagnostic can populate Problems. Semantic completion and navigation require an analyzer on the same inputs. Keep Cargo graphs, external dependencies and procedural macros unavailable until proven. |

Record the exact input versions, target, safe arguments, tool versions and output identity for
each build. Keep live diagnostics separate from build errors. Never save edits to start a build.
If the source changes, keep results on their original revision and offer to rebuild.

Run the output in a fresh worker. The [browser WASI shim](https://github.com/bjorn3/browser_wasi_shim)
implements a subset of the system interface used by these programs. Check imports before launch,
allow only tested calls, and supply explicit input, output and temporary files. Capture bounded
stdout, stderr, exit status and traps. Resolve frames against the matching symbols. If resolution
fails, show the function index and byte offset when available, or the original error alone.

### Phase 1 · What the inspector can show

- **Run and Debug.** Start, cancel and rerun a program. Try the existing
  [browser LLDB and WebAssembly Micro Runtime (WAMR) integration](https://github.com/seo-rii/wasm-idle#browser-lldb-debug-runtime)
  first. Debug starts a fresh run with source information. A separate LLDB worker handles
  breakpoints, stepping, frames and variables for the WAMR target. Enable each action only after
  real project tests pass. The developer and an authorized duck must see the same stop.
- **Checkpoints.** If a supported project still needs a simpler execution trace, test
  [Binaryen’s execution log](https://github.com/WebAssembly/binaryen/blob/main/src/passes/LogExecution.cpp)
  with [WebAssembly promise integration](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Suspending)
  on an optional instrumented build. Label its checkpoints explicitly. Keep source debugging a
  separate action. Use [Chrome DevTools](https://developer.chrome.com/docs/devtools/wasm) for comparison.
- **Memory.** Read up to 256 bytes at a time and show hex, text and unreadable gaps. At a debug
  stop use the adapter’s reported memory reference when supported. For an ordinary run, inspect
  only the program’s exported or imported [linear memory](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory/buffer)
  at a verified pause, trap or completion. Check bounds and reacquire the buffer after
  [growth](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory/grow).
  Label the run, offset and capture time. Release live handles on resume or disposal.
- **Allocations.** Linear memory includes code data, stack and unused space. Its capacity cannot
  measure live allocations. The [C heap experiment](../../reports/Agent%20coding%20in%20Duccs.md#heap-snapshots)
  recovered live bytes and named sites at six checkpoints using [wasm-memprof](https://github.com/kateinoigakukun/wasm-memprof).
  Label the sampling rate, timestamp and allocator coverage. An empty sample does not establish
  zero live bytes. Never infer a continuous peak, leak or per-object count from a sample.
- **Saved reports.** Read supported DHAT, Massif and Memcheck reports in a worker even when no
  collector is installed. Preserve the original run, format, units, stack locations and recorded
  metrics. Display an unavailable metric as unknown. A private arena may expose only its backing
  allocation. Keep reports from different runs separate.

Give each import an immutable report ID from its format and content digest. Show unverified
workload, build, run, version and time as unknown. Imports can be read without a collector.
Link to current source only when the build record and source digest match. Otherwise show
the recorded path, line and past build, with an explicit way to open a verified older revision.

Use the same query for the panel and duck. Group stacks by report, metric, normalized source
location and inline call path. Sum like units only. Default to live bytes at a recorded global
peak, live bytes at the selected snapshot, retained bytes at exit, then total bytes allocated.
Use only metrics that the format reports. Identify which snapshot was selected, defaulting
to the last one. Sort descending, break ties by file, line and stack ID and put missing values
last. Label samples, units and coverage. Never infer a leak from retained bytes or sum per-site maxima.

**Session control.** A browser debug run belongs to its launching window. Other windows require
their own run. The launching developer controls execution. Authorized ducks can inspect only the
captured stop and frame. Each viewer selects a frame independently. In phase 2 a native session
can admit observers after the controller invites them. A controller can hand off to one named
attached window. Require its acceptance, invalidate the old control lease in the same operation
and reject pending commands from the old lease. Disconnect without handoff stops the owned target.
On resume, reject pending reads for the old stop. Continue to label earlier completed captures
with their original stop number.

### Phase 2 · Native projects on Linux and macOS

Offer native tools when the developer needs the project’s own target, dependencies or build
scripts. Run them from the existing process. Keep compiler output tied to the saved versions and
executable actually used. If the executable came from elsewhere or the inputs changed during the
build, mark its source uncertain. Offer to save and rebuild. Preserve unsaved editor revisions for
language queries. Connect the CodeMirror client from group 8 through the same provider using
[Microsoft’s language server libraries](https://github.com/microsoft/vscode-languageserver-node).

| Language | Tools to use | What the project must provide |
| --- | --- | --- |
| C and C++ | [clangd](https://clangd.llvm.org/features) with clang-tidy checks | Use [compile commands](https://clangd.llvm.org/design/compile-commands) for includes, macros, target and language standard. Show a warning when only fallback flags are available. Use the project’s build target for the executable. |
| Rust | [rust-analyzer](https://rust-analyzer.github.io/book/features.html), Cargo and [Clippy](https://doc.rust-lang.org/clippy/usage.html) | Keep package, features, profile and target together. Use [Cargo messages](https://doc.rust-lang.org/cargo/reference/external-tools.html) to identify diagnostics and the executable produced. |
| Zig | [ZLS](https://zigtools.org/zls/install/) paired with a compatible Zig toolchain | Use the project’s [build steps](https://ziglang.org/learn/build-system/). Report [check results](https://zigtools.org/zls/guides/build-on-save/) separately from whether a runnable program was produced. |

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
- **Linux allocations.** Use [DHAT](https://valgrind.org/docs/manual/dh-manual.html) for allocation
  sites, total allocated bytes, live bytes at the global peak and bytes at exit. Use
  [Massif](https://valgrind.org/docs/manual/ms-manual.html) for a timeline and
  [Memcheck](https://valgrind.org/docs/manual/mc-manual.html) for classified leaks and invalid
  accesses. Each collector runs a separate workload.
- **macOS allocations.** [Valgrind’s published platforms](https://valgrind.org/info/platforms.html)
  exclude Apple silicon macOS. Use Apple’s [malloc stack logging and malloc_history](https://developer.apple.com/library/archive/documentation/Performance/Conceptual/ManagingMemory/Articles/FindingPatterns.html)
  and [heap and leaks tools](https://developer.apple.com/videos/play/wwdc2024/10173/).
  Record snapshots at known points before the process exits. Label a sampled high point as such.
  Expose only the metrics confirmed on the installed tool version.

### Installation, isolation and failure behavior

Use [Duccs packaging](../../scripts/build-core.ts) to serve the versioned tools and their libraries.
The build resolves pinned versions, retrieves missing assets, checks their integrity and bundles
redistribution notices. Startup and first use require no external tool downloads. Load the
selected language’s installed assets into the browser only when needed. A missing package is
a build or installation problem. Explain it in the module’s settings.

Set limits in [the application](../../packages/app/src/compose.ts). The following are proposed
initial policy values. The packaged verification run must measure and enforce them. The local
test established example costs only. Use stricter existing contract limits where applicable.

| Resource and owner | Initial limit | At capacity or expiry |
| --- | --- | --- |
| Core turn queue | Existing room limit, 16 pending manual turns per conversation and one pending suggestion | Refuse another manual wake visibly. Replace only redundant automatic work. Other rooms progress independently. |
| Host tool reads | 8 per connection, 64 in the process, 30 seconds from admission | Return busy or timed out. An answer or cancellation settles an admitted call without another slot. |
| Host tickets and window snapshots | 8 per window, 32 MiB unique input bytes total, 30 seconds to claim and 5 minutes maximum lifetime from capture | Refuse a new capture at the limit. Never evict an in-use input to admit a later question. Release on last dependent, clear, revocation, expiry or disconnect. |
| Project mirror in a window | 512 text files, 16 MiB total, existing 1 MiB per editable file | Report the first excluded file. Prevent a build or answer that would silently omit it. Installed tool assets have a separate budget. |
| Browser workers | 4 heavy workers per window, 8 across attached windows per Duccs process. Reserve 2 together for LLDB and WAMR. One active debug session per window. | The host leases worker slots. Queue at most one replacement per project for 10 seconds. Release on disposal or connection loss. Keep the newest edit and mark displaced analyses stale. |
| Worker work | 20 seconds per semantic request, 60 seconds to compile or initialize debug, 10 seconds per ordinary run, 30 seconds per inspection | Abort on deadline. Terminate a worker still active 1 second after cancellation. Paused time is outside the run deadline. |
| Memory and output | 256 MiB guest linear memory, 1 GiB measured peak memory per tool worker, excluding uncommitted address space, 1 MiB combined stdout and stderr per run | Reject a guest module without an enforceable cap in a path requiring one. Stop on overflow and report truncation. A tool whose memory is unobservable needs separate measurement before release. |
| Private operations | 64 KiB UTF-8 request metadata, 96 KiB answer envelope including JSON, existing `MAX_TOOL_OUTPUT_BYTES` for decoded output and 256 bytes per memory read | Check the input before dispatch, the typed result after decoding and the rendered excerpt before delivery. Refuse oversize without retaining a partial answer. |
| Report reader | 32 MiB file, 128 MiB expanded, 100,000 stacks, 256 frames per stack, 15 seconds | Stream and stop at the first excess, terminate the reader and discard partial tables. Never resolve external entities. |

Take measurements both at the limit and one unit above it. An active shared read retains one
slot until its last subscriber leaves. A failed initialization returns every reservation.
Apply the same accounting to closing panels, changing language and replacing a plugin.

Some threaded tools require [cross-origin isolation](https://web.dev/articles/coop-coep).
Test the app with `COOP: same-origin` and `COEP: require-corp`, including workers, embedded
pages and their resources. Check [crossOriginIsolated](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated)
at runtime. If that setup breaks Pages, leave the current headers in place and mark affected
tools unavailable until the conflict is resolved. Keep editing, chat and compatible tools usable.

For phase 2, resolve a configured executable first, then a compatible project or system tool,
then a compatible packaged tool. Display canonical paths, versions, arguments, working directory
and target before launch. [Project builds can execute code](https://doc.rust-lang.org/cargo/reference/build-scripts.html).
Keep consent in memory for the controlling window, room, workspace ID and canonical root,
target, tool path and digest, exact arguments and build configuration digest. Require a fresh
decision if any of them changes, the workspace is unlinked, control transfers, the session
detaches, consent is revoked or Duccs restarts. Watch settings and panel layout have no effect
on permission to run native tools. Evaluation always requires a separate developer action.

Use [Bun’s process APIs](https://bun.sh/docs/runtime/child-process) with a vector of arguments,
the selected working directory and only the environment keys explicitly shown at approval.
No shell interpolation or project-selected executable runs during discovery. On cancellation,
revocation, unload or shutdown, refuse new work, cancel reads, request DAP disconnect and stop
the owned process group. Allow 2 seconds to exit, then force termination and await child exit.
Report surviving children as a failure. A synchronous unsubscribe initiates cleanup. The app
awaits registered cleanup promises before accepting a replacement or completing shutdown.

Keep generated HTML pages on their existing separate origin. Verify the app’s origin during
[browser socket upgrades](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
Expose new operations explicitly to the web client. No raw protocol relay, shell command or
memory dump goes to every connected client. Bound report size and parsing work, and disable
[external resources in XML](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html).

A duck’s existing shell or workspace tools may independently grant broader access. Show those
grants alongside the coding tools. The new checks limit what the coding features supply. They
cannot confine an already trusted plugin or erase a value already sent to a model. Distinguish
a protected turn from a public post. Quoted text, published comments and ordinary tool history
can persist. Group 4 specifies the separate lifetime of protected tool results.

## Alternatives Considered

### Who owns the workspace

The [earlier research](../../reports/Agent%20coding%20in%20Duccs.md) proposed Theia because it
provides debug panels that Duccs would have to integrate. Keeping CodeMirror preserves Files,
the mounted conversation and duck-created pages. No comparative integration benchmark was run.

| Alternative | What it saves | Why we chose a different approach |
| --- | --- | --- |
| [Eclipse Theia](https://theia-ide.org/docs/architecture/) as the main application | Provides a workspace, editor and [debug views](https://github.com/eclipse-theia/theia/tree/master/packages/debug) together. | Even in browser-only mode, Duccs would have to move its channels, chat and pages into that workspace or keep two layout systems in sync. Its standard backend would also add a Node.js runtime. |
| [Code OSS](https://github.com/microsoft/vscode) with chat in a [webview](https://code.visualstudio.com/api/extension-guides/webview) | Supplies the editor, debug views and extension host. | A webview puts chat behind a separate document and message bridge. A deeper integration would require maintaining a custom editor distribution and porting the room lifecycle. |
| [Monaco](https://github.com/microsoft/monaco-editor) with [VS Code services](https://github.com/CodinGame/monaco-vscode-api) | Reuses editor behavior and some extension services while keeping the Duccs shell. | Replaces the current buffer, history and selection integration. We would still need to share each window’s workers and the later native sessions with ducks. |
| Use the chat’s watch list as the project | Reuses the watcher’s list of changed files. | An unwatched header can change the type at the cursor. Stopping change notifications would alter the build. Selecting a linked workspace keeps project inputs independent of notifications. |
| Combine every linked item into one project | Avoids choosing a project when the chat has several folders. | Two projects can both contain `record.hpp`. Resolving an include against the wrong folder can give a convincing answer for the wrong program. The selected item sets an explicit boundary. |

**Cost of keeping CodeMirror.** Duccs must integrate the debugger views, keyboard actions and
language results. Use the repeated-word and paused-program journeys to test that cost early.
Revisit Theia if the team needs a general extension host or cannot deliver these interactions
through public editor, worker and adapter interfaces. Replacing the working channel UI would require
a separate decision.

### Where the tools run

Start with browser workers and add native providers for Linux and macOS in the next phase.
The deciding test for the first phase is whether a developer can build an example and ask about
its failure on a machine with only Duccs and a browser.

| Alternative | What it saves | Why we chose a different approach |
| --- | --- | --- |
| Start with local tools managed by Duccs | Reuses project build commands, native LLDB and installed allocation collectors. | A new user may need a compiler, SDK, debugger and profiler before trying the workflow. Keep this route for phase 2, where its fidelity matters. |
| Commit to WebAssembly for every project | Keeps a single execution environment and avoids managing native processes. | A Wasm build can use different libraries, pointer sizes and allocation paths. It cannot establish what happened in a native process. Some [Rust projects](https://github.com/oligamiq/rubrc) also exceed the browser toolchain’s current support. |
| Rely on [Chrome DevTools](https://developer.chrome.com/docs/devtools/wasm) for all debugging | Gives developers source-level inspection of supported Wasm builds. | This workflow supplies no shared Duccs stop or frame handle for a duck. Use it to check results during development. |
| Build in a project service in the cloud | Standardizes tools and moves indexing off the developer’s machine. | It would require another copy of the project and its unsaved edits. A remote run also cannot directly explain a local process. |
| Bundle every native compiler and SDK into Duccs | Offers known versions and offline startup. | That makes every installation carry every target and still leaves projects that require other versions. Package tested browser assets by language and discover compatible native tools later. |

**Cost of starting in the browser.** Tool downloads, worker startup and memory use can dominate
a small project. Threaded tools can also conflict with embedded pages. Measure the first useful
completion and first build on a clean installation. Review those results with the relevant
language’s project tests. Keep unproven actions unavailable and explain the missing requirement.

### How agents get context and leave comments

| Alternative | Benefit | Failure that rules it out |
| --- | --- | --- |
| Send the file path and reread it when the duck runs | Uses the existing file tools alone. | The disk can be behind the editor or ahead of the executable. A path also loses the selected occurrence. |
| Send all buffers and tool output to every duck | Makes follow-up questions possible after a window closes. | Unrelated source, logs and memory would outlive the task and reach ducks without the relevant grant. A scoped request keeps the developer in control, at the cost of losing live queries on disconnect. |
| Give each duck its own language server and debugger | Each duck controls its own session. | Each server indexes again. Two debuggers cannot be assumed to observe the same process at the same stop. Sharing the developer’s session preserves the meaning of “this value.” |
| Store a line number, search for the quoted word, or write a source comment | Requires no range tracking across edits. | Insertions move lines, repeated words make search ambiguous, and source comments change the project. A mapped range and one chat thread meet all three checks. |
| Treat process memory as the heap report | Shows bytes immediately at a breakpoint. | Bytes alone do not establish which call allocated them, when they were freed or how high usage peaked. A collector can supply that evidence, at the cost of an instrumented run. |

### Who owns a capability’s settings

| Alternative | Benefit | Why it was rejected |
| --- | --- | --- |
| One shared configuration for all ducks | Update one place. | Changing a tutor’s preferences could also change a reviewer’s tools or page titles. |
| Named configurations referenced by ducks | Reuse a setup across several ducks. | Shared edits need impact previews, copying and deletion rules. The user chose independent settings for each duck. |
| Add fields to the duck editor for each module | Keeps all controls visible in one known place. | It repeats the page-name problem. Every new module would require changes to the host. |

Independent grants can drift apart. Show the effective values, where each default came from and
the scope of Reset before accepting an edit.

## Detailed Implementation Plan

**First working example.** In a chat, use **Files → Add workspace** for the
[measured C++ example](../../reports/Agent%20coding%20in%20Duccs.md#browser-experiment).
Leave every watch off. Select this workspace for the browser target and open `main.cpp` and
`record.hpp`. Move Chat beside Files. Replace only the header with the second version without
saving. Return to `main.cpp` and select the second `len` on line 8. The duck must see
`unsigned short`, link its comment to that occurrence and identify `local = 42` at the line 10
stop. Prove all three in a packaged Duccs window without saving or watching the header.

**Evidence so far.** In [standalone browser trials](../../reports/Agent%20coding%20in%20Duccs.md#browser-support-matrix),
all four programs printed `43`. LLDB and WAMR reached verified line and function stops, stepped
into and out of `increment`, read `local = 42` and returned `44 55 43 43`. Each intentional fault
had a source frame. The trials also exposed stale C and C++ answers, a C++ completion crash,
a Rust watch that closed the adapter and an extra Zig stop on successful exit. The proposed
Duccs integration, agent access, upgrade and packaged release still need the tests below.

**Two release decisions.** Fetch and verify tool packages at build time. First use reads only
the installed assets. For debugging, try the existing browser LLDB and WAMR integration before
any checkpoint experiment. Release actions individually as the real-project tests pass.

### Buildable checkpoints

The [workspace and watch controls](#workspaces-and-file-watches-in-files) are already in Files.
Keep this baseline working with the coding plugin disabled. The numbered groups assign file
ownership. The table gives the build order. At each checkpoint run `bun run typecheck`,
`bun run check:operations` and the affected suites. Commands introduced below belong to the
checkpoint that first uses them.

| Checkpoint | Work that must exist together | Passing result |
| --- | --- | --- |
| A · Browser experiment | Independently of B, use the C++ fixture in group 10 and providers from 8 and 9 with the verified package set in 1. Use an isolated test build before shipping the plugin. | `bun run check:coding:web --provider cpp` reproduces the type change, output, breakpoint and exact values below without a native tool. Keep a failed action disabled. |
| B · SDK and migration | Groups 2 and 3, including test contributions and fixtures. Render the panel in a test host before the dock exists. | `bun test packages/contracts/test packages/core/src/plugins packages/core/src/ducks packages/ui/src/shell` preserves old tabs and round-trips each grant in both editors. |
| C · Host and dock | After B, build 4 and 5 independently against the contracts. Use two windows, two chats and multiple linked items. Join them with 6 and 7. | `bun run check:coding:web --fixture` orders two posts, revokes one grant, moves a live conversation and preserves a single thread. Unlinking one workspace revokes only its attachments in that chat. |
| D · Packaged C++ | After A and C, include the plugin manifest and entries from 6, the verified browser providers and fixture driver. Exercise the real end-to-end path. | The offline check in group 1 and the first working example pass with zero watches. The selected workspace supplies every source input. |
| E · Additional coverage | Run C, Rust and Zig independently through 8–10. Compare the supported allocation formats and run the full verification plan. | `bun run check:coding:web` emits a result per language and action. Apply the release matrix in group 10. |
| F · Native | Group 11 has its own consent and platform trials after phase 1. | Each OS passes its independent debugger and collector checks. No native dependency is needed by A–E. |

### Target Files to Create/Modify

Paths start at the repository root. A file appears once, under the change that owns it. The
tables cover source, configuration, test inputs and documentation. No source file needs deletion.
Remove replaced code in its owner. Generated bundles, local caches and screenshots are outputs.

Write each test and its fixture with the behavior it checks. A package can compile against an
optional registration before there is a provider. Never ship a visible action until its test passes.

#### 1. Manage tool packages during the build

**No toolchain download at startup or first use.** Keep registry dependencies in the existing
[Bun workspace lockfile](https://bun.sh/docs/pm/lockfile). Use a small build command for the Wasm
binaries, system headers, libraries and debug assets that upstream ships separately. Reuse
[npm’s content-addressed cache](https://github.com/npm/cacache) for these bytes. A package is a
versioned set of compatible assets. Shared dependencies have one entry. There is no dependency
solver or installer running in the app.

| Build command | Behavior |
| --- | --- |
| `bun run toolchains list` | Show each package’s pinned version, target, size, source, license, local status and dependents without network access. |
| `bun run toolchains update <id> <version>` | Maintainer action. Read the named release’s upstream manifest and checksums and propose a reviewable lock change. Never resolve “latest” during a normal build. |
| `bun run toolchains sync` | Build action. Fetch only missing locked bytes in parallel under a limit. Verify expected digests, sizes and file names before staging. With `--offline`, require local bytes. |
| `bun run toolchains verify` | Recheck the staged index and files against the lock with networking disabled. Reject stale, incomplete or mixed releases. |

Install JavaScript dependencies with [Bun’s frozen lockfile mode](https://bun.sh/docs/pm/cli/install).
For the experiment pin `@wasm-idle/llvm-core`, `@wasm-idle/lsp` and their `@wasm-idle/core`
dependency at `1.8.0`, and `@codemirror/lsp-client` at `6.3.2`. Use the existing editor and the
low-level debugger export. The experiment needed no alternative editor or debugger UI.
Start the shell integration with `dockview-core@8.11.1` and `@codemirror/lint@6.9.8`. Treat
those two as integration candidates until the existing editor and move tests pass.

**Binary inputs.** Start with the [measured C and C++ asset set](../../reports/Agent%20coding%20in%20Duccs.md#verified-assets)
from its immutable upstream revision. Pin [additional providers](../../reports/Agent%20coding%20in%20Duccs.md#additional-build-inputs)
independently. A cached playground file is evidence for a trial. A release needs reproducible
provenance and permission to redistribute each component. Store `format = 1` and a map keyed by
package ID in `plugins/coding/toolchains.lock.json`. Each record has `version`, `target`, `profiles`,
dependency IDs, license paths, producer revision and a list of `{path, url, bytes, sha256, encoding,
expandedBytes, expandedSha256, output, serveAs}`. Hash the transport bytes and decoded file
independently. Specify `identity` or `gzip` and whether to stage stored or decoded bytes.
For example, Rust’s `.js.gz.bin` modules become decoded `.js` files while the compiler consumes
`.wasm.gz` itself. Never infer the encoding from the final suffix. Validate the locked
manifest before following any path inside it. Reject absolute paths, parent traversal, duplicate or
case-colliding names, links, unknown entries, cycles and decompression beyond the locked size.
Use at most four concurrent downloads. In a normal build, a checksum failure stops the build.
Changing source requires an explicit reviewed lock update. Do not fall back to another mirror.

**Publication.** `bun run build:web` runs sync, bundles the view and workers and verifies a
complete stage. `bun run build:desktop` consumes that same verified release before compiling
the core. `bun run dev` and `dev:web` must perform no sync. Use cached verified assets if present.
Otherwise start the current app and show that browser tools have not been built. The running app
never repairs a missing package.

1. Write Vite, shared imports, compiled plugin views, workers and tool assets to a fresh sibling
   of the destination. Use a release ID computed from the sorted runtime path, size and digest list.
   Keep immutable output under `releases/<id>/`. Include only named runtime files, the minimal
   public index and redistribution notices. Omit build receipts, source URLs, credentials and caches.
2. Resolve the entry page, shared imports, registered plugin URLs and worker assets through the
   same release record. Give the host one current release pointer. Write its new value to a sibling
   file and rename it on the same filesystem only after verification. Bind an open window to its
   selected release until reload. Serve only the indexed files for that release. Retain the previous
   verified set and any generations still in use. User-installed plugins keep their own lifecycle.
3. Build the desktop core into a fresh `DUCK_CORE_OUT` sibling, including that release and its
   server plugin entry. Fail a missing or unbundleable required entry. Do not clear the active
   destination or publish copied TypeScript as a fallback. Select a complete versioned directory
   through the same release pointer before packaging. Failure leaves the prior pointer unchanged.
   Rollback selects that prior verified set and reloads the window.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `package.json` | Expose toolchain and browser checks. Prepare one web release for both builds. Remove download-capable builds from dev startup. |
| Modify | `bun.lock` | Lock the new workspace and exact JavaScript dependencies. Keep external binary receipts in their own manifest. |
| Create | `plugins/coding/toolchains.lock.json` | Pin producer revisions, dependency IDs, asset URLs, sizes, integrity values, supported profiles and redistribution notices. |
| Create | `plugins/coding/scripts/toolchains.ts` | Implement list, update, sync and verify. Reuse upstream manifests, reject unsafe archive paths and stage only declared assets. |
| Create | `plugins/coding/scripts/toolchains.test.ts` | Cover cache hits, interrupted fetches, damaged files, offline rebuilds, duplicate assets and rollback to a complete set. |
| Create | `plugins/coding/scripts/build.ts` | Build the trusted view and worker entries against the shared imports. Generate the local asset index and include upstream notices. |
| Modify | `apps/web/scripts/build-shared.ts` | Accept the stage root used by Vite and validate every shared import there before publishing. |
| Create | `plugins/coding/src/browser/assets.ts` | Resolve only packaged paths, report missing versions and verify runtime support before constructing a worker. |
| Modify | `scripts/build-core.ts` | Check the web and plugin builds before replacing an existing bundle. Copy the verified output once and reject missing runtime files. |
| Modify | `plugins/web-host/src/server.ts` | Serve workers and Wasm with the right media types. Check browser socket origins, preserve separate page origins and test headers per profile. |
| Modify | `plugins/web-host/src/server.test.ts` | Verify app, page and preview isolation, rejected origins, plugin paths, worker responses and compatibility with existing socket clients. |
| Modify | `apps/web/vite.config.ts` | Match production’s plugin paths and permitted browser origin during development. Keep the existing WebSocket proxy. |

**Acceptance check**

At checkpoint A, compare the empty-cache and offline digests. Mutate one cached asset and
require rejection. At D, block external networking, launch a new browser profile against the
packaged core with isolated configuration and run the first example. Inspect the network and
process tree. Fail any external tool request or new native IDE process. Use the local test
duck from group 10. Break the plugin entry and the shared import map in separate staged builds.
Each failure must leave the last working app able to load all assets. Repeat for every shipped
language at E.

#### 2. Extend the capability SDK in place

Keep `Capability.id` and existing grant semantics. For each capability publish optional
`actions`, `groups`, `settingsEditor`, `panels` and `editorExtensions`. Each field group
lists schema property names. Validate them against the capability’s own schema. Resolve
contributions by plugin, capability and key. Each key is unique within that capability and
kind. Reject collisions and missing exports together before making a registration visible.

For example, a plugin with no page tabs can register `coding.language` with
`actions = ["hover", "definition", "references", "diagnostics"]`, group `analysis` containing
`enabled`, `settingsEditor = "language"` and a panel with `id = "problems"`, title
`Problems` and `view = "problems"`. Only descriptions cross the wire. The module exports
`settings.language` and `panels.problems`. A settings-only capability omits `panels`.

| Existing contract | Extension and lifetime |
| --- | --- |
| `PluginViewModule` | Keep the current `default(view)` for declared tab types. Require it only for tab renderers. Optional named export maps `settings` and `panels` render one component for each declared key. An `editorExtensions` factory returns CodeMirror extensions for its mounted editor. |
| Settings component | Receive `{scope, duckId?, value, defaults, errors, onChange}`. Scope is grant or defaults. Emit the new draft through `onChange(value)`. Render schema failures at the field path. The host owns Save, Cancel and Reset. Use `SchemaForm` when no custom editor is registered. |
| Panel component | Receive the existing view’s room, ducks, plugin ID, command and subscription functions plus `invoke`, `panelId`, room-scoped editor access and an abort signal. No fabricated tab. Dispose of subscriptions with that signal. |
| Registration snapshot | Add an owner generation and optional contribution lists to existing descriptions. Missing lists are empty. A committed load, unload or bundled fallback publishes a new complete registration header to connected clients. Room snapshots and document patches preserve the latest header. |
| Loader | Reuse `PluginTab` imports keyed by owner, release, path and generation. Swap after validating the whole replacement. Abort and unmount only the retiring owner’s views. Drop late imports. Rebuild the panel list and show an unavailable state for missing exports. |

The host owns generation numbers, including a bundled plugin that returns under the same ID.
Use separate headers for the two simulated connections over one shared server store. Cover
unload while the settings draft is dirty and a panel request is pending. Preserve unknown
grant values and unsaved work in unrelated components.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/contracts/src/duck.ts` | Declare module-owned settings and title rules. Accept absent legacy tabs, keep unreadable names, and store each duck’s values only in its grants. |
| Modify | `packages/contracts/src/view.ts` | Add optional settings, panel and editor contributions to `PluginViewModule`. Keep existing default tab renderers valid. |
| Modify | `packages/contracts/src/wire.ts` | Extend registration snapshots and add a typed private request event so views and ducks can share a session. |
| Modify | `packages/contracts/src/plugin.ts` | Keep `workspaces.forDuck` for saved-file tool access. Expose host checks for the current coding attachment through the existing SDK, alongside scoped context, thread operations and limits. |
| Modify | `packages/contracts/src/services.ts` | Define the narrow service methods, cancellation and turn lifetimes. Let an authorized view bind to one room link and observe its removal without exposing the workspace library, database or socket to a duck. |
| Create | `packages/contracts/src/coding.ts` | Reuse the existing workspace ID. Define attachments, source revisions, ranges, supported actions, job and stop identities, typed reads, report units and failure results once. |
| Modify | `packages/contracts/src/index.ts` | Export the added contracts from the existing browser-safe entry point. |
| Modify | `packages/core/src/plugins/registrations.ts` | Validate duplicate contribution IDs and missing view keys before publishing a module. Remove its contributions when it unloads. |
| Modify | `packages/client/src/store.ts` | Accept a newer registration header without losing documents. Reject stale headers and keep room updates independent. |
| Modify | `packages/core/src/plugins/host.ts` | Bind session services to the registering plugin and release pending requests and resources on replacement or unload. |
| Modify | `packages/core/src/core.ts` | Wire attachment checks and unlink notifications to the workspace store. Publish views even without tab types and use the input returned by `duck.wake`. Propagate the source event through fan-out. |
| Modify | `packages/ui/src/shell/PluginTab.tsx` | Share the existing module URL and import path with every contribution. Validate requested exports and handle a missing view locally. |
| Create | `packages/ui/src/shell/CapabilitySettings.tsx` | Share the module list, actions, Configure, Reset and validation feedback between both settings locations. |
| Modify | `packages/ui/src/shell/SchemaForm.tsx` | Render the module’s field groups and errors with the current controls. Preserve omitted and unknown values when editing. |
| Modify | `packages/ui/src/shell/SettingsPane.tsx` | Replace the separate configuration list with the shared form bound to grant defaults. |
| Modify | `packages/ui/src/shell/DuckSheet.tsx` | Bind that form to one duck’s draft. Remove the “Its tabs” block, flattened title fields and duplicate form logic. |
| Modify | `packages/ui/src/index.ts` | Export the shared controls and loader so plugin views and the web app use the same instances. |
| Modify | `packages/contracts/test/plugin.test.ts` | Check tab-only, panel-only and settings-only plugins and reject conflicting IDs. |
| Modify | `packages/contracts/test/wire.test.ts` | Round-trip optional registrations and private events. Verify old snapshots still load. |
| Modify | `packages/core/src/plugins/host.test.ts` | Reject invalid registrations atomically and verify uninstall removes only the owner’s contributions. |
| Modify | `packages/ui/src/shell/PluginTab.test.tsx` | Test shared imports, missing exports, view cleanup and loading a plugin that contributes no tabs. |
| Modify | `packages/ui/src/shell/DuckSheet.test.tsx` | Exercise two ducks, Save, Cancel and the removal of global page-name controls. |
| Create | `packages/ui/src/shell/CapabilitySettings.test.tsx` | Mount the same schema and a custom editor in both locations and check reset and invalid input. |
| Modify | `packages/core/src/testing.ts` | Provide the new required host operations and lifecycle hooks to existing fixtures. |
| Modify | `plugins/driver-model/src/index.test.ts` | Supply the host service fields and exercise a revoked query at driver dispatch. |
| Modify | `packages/contracts/test/tools.test.ts` | Exercise host-issued context, grant owner and cancellation. |

**Acceptance check**

At B, install a plugin with no tabs. Its controls must work in both forms. Render its panel
with the actual loader. At C, move it, replace it under the same ID, trigger bundled fallback
and remove it without reloading. Verify the original tab renderer still loads. Disabling a
panel leaves both ducks’ independent grants unchanged.

#### 3. Move existing page names without losing them

Keep `tabs.names` as a legacy input. Resolve it once in `grantsFor` using declarations from
the granted modules. The server supplies the same normalized view for the registry, import,
snapshot, patch, draft, tool call and rollback. This matters because `snapshotOf` currently
returns raw documents and `App.draftOf` builds the form directly from them. Neither goes
through the runtime grant lookup. Preserve the source document until an explicit save.

| Legacy key | Grant and setting | Example after migration |
| --- | --- | --- |
| `canvas.json-render` | `canvas.config.titles["json-render"]` | The tutor keeps `renderer: json-render` and `exercise`. The Canvas duck keeps `walkthrough`. |
| `canvas.openui` | `canvas.config.titles.openui` | Switching the renderer leaves the other title intact. |
| `markdown` | `markdown.config.pageTitle` | The explainer keeps `notes`. |
| `html` | `html.config.pageTitle` or `website.config.pageTitle` | The HTML duck keeps `sketch`. Two possible grants require a choice. Website’s path titles stay intact. |

For the C++ tutor, the resulting grant is
`{"id":"canvas","config":{"renderer":"json-render","titles":{"json-render":"exercise"}}}`.
Trim a proposed name. Empty means no default. For a unique owner copy a nonempty legacy value
only into an unset field. On equal values remove the old key at Save. On conflicting values
use the configured grant for new pages and show both in its editor until the user resolves it.
On ambiguous ownership keep the key and preserve existing pages. Do not guess the title for a
new producer. A missing plugin, unknown field or disabled grant round-trips unchanged. A
deliberate Reset of a migrated field records the cleared choice so Save cannot import it again.
Validate changed fields and preserve untouched opaque settings. Cancel writes nothing.

Record `producerId` from the winning grant and `titleOrigin` on the tab and its versioned
surface where one exists. An explicit rename or explicit tool title wins on creation. Otherwise
use the current grant, then the producer’s normal fallback. Permit omission in the new-page
schemas and resolve before rejecting a missing required title. Keep each writer’s existing
missing-title error if it has no valid fallback. Keep an inline title independent of tab naming.

An update preserves the page title unless explicitly renamed. Recompute only grant or fallback
titles on a grant save or rollback. Skip `pinned === true`, manually named pages, unknown title
origins and ambiguous producers. Preserve an existing title if its default disappears and no
fallback exists. An old record without origin remains unchanged until the user elects to use
its grant. Never rewrite a historical version. Recheck the tab version before updating to avoid
overwriting a concurrent rename. Markdown writes its tab directly, so both paths use the same
title decision.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/contracts/src/surface.ts` | Permit an omitted Canvas title, retain producer and title origin on new surface versions and preserve older records. |
| Modify | `packages/contracts/src/room.ts` | Retain tab producer and title origin. Give the room one optional versioned panel layout. |
| Create | `packages/core/src/ducks/grants.ts` | Extract the existing `grantsFor` logic here. Apply the same validation, legacy title rules and conflict handling on load, edit, import and restore. |
| Modify | `packages/core/src/ducks/registry.ts` | Apply these rules without writing during loads. Store the next version on Save and preserve existing history. |
| Modify | `packages/core/src/ducks/resolve.ts` | Use the extracted resolver for tool permissions and prompts. Keep `toolSources` as the authoritative map from a tool to its grant. |
| Modify | `packages/core/src/operations/ducks.ts` | Apply the same title resolver after save and rollback, skipping explicit, pinned or ambiguous titles. |
| Modify | `packages/core/src/operations/providers.ts` | Validate changed capability defaults before writing Settings so invalid defaults never seed new grants. |
| Modify | `packages/core/src/rooms/surfaces.ts` | Keep the producer and title origin across versions. Use the resolver when creating a page tab. |
| Modify | `plugins/capabilities/src/canvas/index.ts` | Register the module’s extended config and its two renderer-specific legacy keys. |
| Create | `plugins/capabilities/src/canvas/config.ts` | Extend the existing renderer schema with the two optional titles here, keeping all new settings in Canvas. |
| Modify | `plugins/capabilities/src/canvas/prompt.ts` | Use Canvas’s schema for prompt generation so the module reads a grant consistently. |
| Modify | `plugins/capabilities/src/canvas/renderer.ts` | Read the same validated grant when selecting the renderer. |
| Modify | `plugins/capabilities/src/canvas/canvas.test.ts` | Verify both names survive validation and switching renderers preserves the other name. |
| Modify | `plugins/capabilities/src/canvas/create.ts` | Resolve an omitted title through the grant before creation. Report the title actually written. |
| Modify | `plugins/capabilities/src/canvas/write.ts` | Pass the actual producing grant into the existing surface writer. |
| Modify | `plugins/capabilities/src/html/index.ts` | Own the HTML page title and expose it through the registered configuration. |
| Modify | `plugins/capabilities/src/html/surface.ts` | Pass the actual producer through this shared writer so an HTML-shaped page retains its origin. |
| Modify | `plugins/capabilities/src/markdown/index.ts` | Register the Markdown title in its module’s schema. |
| Modify | `plugins/capabilities/src/markdown/tab.ts` | Apply the same decision before the current title check and include the origin in the direct tab commit. |
| Modify | `plugins/capabilities/src/website/show-page.ts` | Use the Website title before declining a tab with an omitted title. Preserve inline path naming. |
| Modify | `plugins/capabilities/src/website/show-page.test.ts` | Create both inline and tab pages with explicit titles and defaults. Verify the producer through the shared HTML path. |
| Modify | `plugins/capabilities/src/test-support.ts` | Supply the scoped grant and shared title decision to real tool fixtures. |
| Modify | `plugins/capabilities/src/html/testing.ts` | Exercise both HTML producers with the same host service and distinct settings. |
| Modify | `plugins/capabilities/src/website/config.ts` | Add an optional default page title alongside existing site settings. |
| Modify | `plugins/capabilities/src/website/index.ts` | Declare Website’s title rule without claiming every legacy HTML title. |
| Modify | `plugins/market/definitions/ducks/canvas.yaml` | Move “walkthrough” to the Canvas grant. |
| Modify | `plugins/market/definitions/ducks/cpp-tutor.yaml` | Move “exercise” to the Canvas grant’s `titles["json-render"]` field. Keep the renderer and tutor instructions. |
| Modify | `plugins/market/definitions/ducks/explainer.yaml` | Move “notes” to the Markdown grant. |
| Modify | `plugins/market/definitions/ducks/html.yaml` | Move “sketch” to the HTML grant. |
| Modify | `packages/contracts/test/duck.test.ts` | Accept old definitions, new grants and unknown modules without relaxing strict top-level validation. |
| Modify | `packages/core/src/ducks/ducks.test.ts` | Cover repeated migration, conflicting names, removal, reinstall, invalid values and rollback. |
| Modify | `packages/core/src/rooms/surfaces.test.ts` | Exercise two producers of the same type, pinned titles, explicit titles and historical versions. |
| Modify | `plugins/market/src/definitions/definitions.test.ts` | Load all four bundled definitions and legacy equivalents through the real importer. |

**Acceptance check**

Load the four bundled ducks and their old definitions without writes. Create actual Pages with
an omitted title and an explicit one. Check that `pinned: false` permits updating an automatic
title. Rename a second page, pin a third, clear the default and switch renderer. Compare the
directory, open tab, version history, tool response and both forms after Save, restart, rollback
and a second migration. Test HTML and Website together, then remove and reinstall one plugin.
Changing global defaults must leave both existing grants untouched.

#### 4. Route questions to the window that owns the work

**Trust the connection.** Authenticate as today. The host marks a socket as eligible only
on the app listener after an exact Origin match, including scheme, host and port, and a valid
app session token. Allow the configured development app origin only in development. Reject
missing or null origins for coding, Pages, previews, mismatched origins and non-web clients.
A legacy socket may still use permitted non-coding operations. A pipe, CLI or MCP caller
cannot negotiate a browser identity by setting `surface: "web"` or omitting the field.
Origin verifies a browser boundary. It does not protect against a local process that has
stolen the app token or an untrusted plugin running inside the app. Only trusted views may
run on that origin.

Extend `InvocationContext` with host-issued connection identity, transport and the existing
connection-local `send`. Extend [the operation contracts](../../packages/contracts/src/operation.ts)
and register plugin operations with `commands.define`, exposure `web`. Version 1 uses the existing
`OperationResult<T>` success `{ok:true,payload:T}` or failure `{ok:false,error:{code,message}}`.
Strictly validate both directions. IDs below are opaque. A connection is one live socket.
`workspaceId` is the saved `Workspace.id`. An `attachmentId` belongs to one connection, room,
workspace link and target for the duration of the session. A capture fixes its exact inputs.

Use the host’s existing workspace store to resolve the link by room and ID. Refuse a missing
link even if the path is readable through a different chat or an active previous watch. Invalidate
attachments at unlink so a rapid remove and re-add cannot revive an earlier ticket. Recheck the
selected item’s canonical identity and kind when accessing files. Keep saved-file tools on their
existing `workspaces.forDuck` permission path. A developer can share a specific selection with
an eligible duck without giving it general disk access.

| Exchange in order | Request and successful result | Required checks |
| --- | --- | --- |
| `coding.connect` | `{version:1,roomId,workspaceId,target,actions}` → `{attachmentId,actions,limits,logEpoch}` | Resolve the live room link, bind its canonical item to this connection and intersect the advertised and registered actions. Issue a new attachment on reconnect. |
| `coding.capture` | `{attachmentId,inputId,fileId,revision,range,stop?,reportId?,recipients}` → `{ticket,contextId,claimBy,expiresAt,recipients}` | Verify the file belongs to this attachment and input. Check range and permitted recipients. Keep immutable buffers and results in the window. Store only identities, expiry and the consent snapshot in the host. |
| `message.post` | Add optional `{sendId,logEpoch,contextId?,ticket?}` to the existing text, refs, room and optional thread root. A negotiated send returns `{messageId,logEpoch}`. Older posts still return `null`. | Check an existing receipt first. Otherwise reserve the unused ticket against this send before appending. A send without context omits both context fields. A receipt retry may omit the secret. A ticket cannot authorize a second send. |
| `plugin.request` | Host sends `{version:1,requestId,attachmentId,ticket,turnId,action,expected,args,deadline}` only to the owner. | One unguessable request ID per read. The host derives the event, duck, winning grants and permitted action. The window matches the exact pinned input, stop or report and checks the deadline. |
| `coding.answer` | `{requestId,attachmentId,expected,result}` → `null` | Match sender, active request and identity. Parse the per-action result, validate paths and sizes, recheck access and settle once. A wrong sender cannot consume another window’s pending request. |
| `coding.cancel` | Owner sends `{requestId}` → `null` or host sends the same cancellation in a private event. | Abort one subscription. Abort the shared operation on its last subscriber. Late answers are discarded. A repeated cancel by the owner is harmless. |
| `coding.changed` | `{attachmentId,eventId,kind,inputId,runId?,diagnosticId,cause}` → `{accepted}` | Apply group 6’s consent and identity rules. Issue a separate expiring grant to read that event. No source or raw values in the notification. |

Use `upgrade_required` for incompatible versions, `forbidden` for
a bad sender, grant or path, `invalid` for malformed input, `too_large` for size, `busy` for
admission, `conflict` for reused IDs with different content, `stale` for mismatched revisions,
`expired` for lifetimes, `unavailable` for unsupported features or disconnect, `cancelled` for
an abort and `timeout` for a missed deadline. Never echo rejected evidence in an error.
Reserve dispatch for answers and cancellations even when all read and turn slots are full.
An identical read may share work only for the same connection, capture, grant, action,
arguments and evidence identity. Replies are checked independently for each subscriber.

**Exactly one post.** The composer creates a UUID `sendId` per deliberate send and keeps it
with the draft until acknowledged. A retry reuses it. A deliberate repeat creates a new ID.
In the existing per-room log operation, key a receipt by local author, room, log epoch and
send ID. The host supplies the author. Store the key, a digest of the ordered public payload
and context identity, and the message ID with the append in the same commit. Rebuild the
lookup from log records at restart. Persist no ticket secret or excerpt. A receipt lookup
after reconnect may return the matching public message, never its access. The client retains
the same non-secret context identity on retry. A new context requires a new send. A receipt-only retry with no matching append returns `unavailable`.

Before commit, failure releases the reservation and keeps the draft. After commit, return
the saved receipt even if the acknowledgement was lost, the ticket expired or the app
restarted. Never wake twice. On a matching receipt, clear only the acknowledged draft version.
Show later wake errors against that message. Clearing a room advances its log epoch in the
same commit and retires earlier receipts. Refuse any late packet from the old epoch.
A previous public message without a completion after restart shows interrupted. No recovery
path may reconstruct private evidence or replay a side effect.

**Every accepted question has an outcome.** Persist the selected recipients and an initial
pending status alongside a negotiated post. Route after commit in log order per conversation.
Settle each recipient once with its public reply ID or a reason such as silent, blocked, busy,
revoked, interrupted or failed. Commit reply and outcome together in the existing log. Keep
detailed private failure data out of these statuses. Never hold the log writer across a hook,
turn or browser request. Resolve independent ducks under the existing room budget.

Replace the single pending callback in `createTurnQueue` with a bounded first-in, first-out
manual queue per conversation. Preserve unrelated routine policy in its own lane. Allow one
pending automatic suggestion. Consume manual entries first. Repeated equivalent notifications
may merge. A distinct one at capacity receives busy. Refusing a wake leaves the posted message
intact. Drain, drop and shutdown must settle every queued promise and release every subscription.

**Permission at use.** Keep the trusted event on `TurnRef`, separate from the hook’s replacement
text. Build the public instruction with normal blind and watch rules. Never send protected
material to a wake hook or automatically extend the ticket to a hook-added recipient. On
dequeue, before each model submission or driver run, on retry, at query and before delivery,
resolve the current spec and `grantOf` with its first-grant-wins order. Compare the winning
owner, config version, module generation, membership, consent, live workspace link, attachment,
target and expiry with the capture. Abort affected work on revocation. Refuse a replaced source
identity or an invalidated attachment. Focus, watch and quiet changes alone preserve a coding
ticket. Apply current marks and grants separately to saved context, wake events and file tools.
Release on all exits including silent turns, rejected admissions, timeout, unload, detach and
room clear.

The current engine saves [submissions and tool answers](../../packages/engine-pi/src/adapter.ts)
and the [inspector](../../packages/core/src/operations/rooms.ts) reads those entries. Hiding a
socket event alone would still expose the values. For protected turns, use the existing
engine with disposable in-memory storage injected by the app. A [local adapter test](../../reports/Agent%20coding%20in%20Duccs.md#private-turn-experiment)
verified the storage lifetime with a scripted model. The integration still needs a disclosure test. Supply bounded public
history and the authorized excerpt only there. Use that same engine for the turn’s calls,
signals, retries and reads. Never attach its span to a persistent message. Write only a
sanitized action, outcome and explicitly published text or review actions through the real
room log. Close the temporary handle on every exit. Keep ordinary turns on their existing
engine. A driver must support the same transient contract, including its own logs and resume
state. Disable private queries on an incompatible driver or storage backend.

Reject persistent tool side effects from that private context except explicit publication
through the room or review contract. Apply the rule before progress, hooks, tool commits,
traces or provider-error logging. The chosen model provider necessarily receives authorized
input. Show that destination before consent and never promise deletion at a remote provider.
Test that a unique marker reaches the chosen turn but cannot be found in stored entries,
steps, logs, replay, a new window or another duck unless included in published content.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/contracts/src/operation.ts` | Keep the current room-scoped Files requests. Type the one-use context on `message.post`, the private sender and a web-only `room.layout.set`. |
| Modify | `packages/contracts/src/documents.ts` | Include the log epoch, receipt and delivery state in existing versioned log schemas. Keep legacy indexes readable. |
| Modify | `packages/contracts/src/engine.ts` | Define the optional transient turn lifetime and typed access to its engine through the existing port. |
| Modify | `packages/engine-pi/src/adapter.test.ts` | Prove submissions, parked tools, answer signals and results stay off disk when the same adapter uses memory storage. |
| Modify | `packages/app/src/pipe.ts` | Identify the local transport at attachment. Never grant it a browser sender. |
| Modify | `packages/contracts/src/hooks.ts` | Pass the validated origin through wake and settlement hooks so a module can contribute and release context. |
| Modify | `packages/contracts/src/tools.ts` | Give `ToolContext` a host-provided turn origin, granting capability ID and abort signal. Keep these out of model arguments. |
| Modify | `packages/contracts/src/limits.ts` | Use existing transfer and turn limits first. Define missing ceilings for concurrent requests, retained revisions, output and report size. |
| Modify | `packages/core/src/client/commands.ts` | Carry the scoped sender and execution policy through validation. Default existing commands to ordered execution. |
| Modify | `packages/core/src/client/connection.ts` | Keep authentication ordered. Dispatch independent reads, replies and cancellation under host limits. Abort open work on close. |
| Modify | `packages/core/src/operations/rooms.ts` | Register layout saves. Claim context before message append, bind it to the result and release it on failure or after dependent turns finish. |
| Modify | `packages/core/src/workspaces.ts` | Resolve a selected ID through `connected(roomId)`. Signal the removal of a link at commit so its coding sessions expire even when the same item is immediately relinked. |
| Modify | `packages/core/src/operations/workspace.ts` | Supply the existing `watch.scope(roomId)` and `fileAccess` resolution to the save operation for revalidation. Keep room identity mandatory. |
| Modify | `packages/core/src/files.ts` | Serialize writes to the same target and validate permissions, identity and expected contents inside the operation. Reuse the existing `workspacePath` checks for linked items. |
| Modify | `packages/core/src/ducks/input.ts` | Suppress the competing saved copy when a granted turn has the selected revision. Preserve blind mode and apply the existing `watchPermissions` checks to saved context. |
| Modify | `packages/core/src/ducks/parts.ts` | Carry the originating event on the existing `TurnRef` so interleaved requests remain distinct. |
| Modify | `packages/core/src/ducks/session.ts` | Bind the origin to both model and driver runs, including retries. Clear it on every exit, including silent turns. |
| Modify | `packages/core/src/ducks/ports.ts` | Use the existing turn queue for suggestions and carry their origin. Keep unrelated routines and delegated calls isolated. |
| Modify | `packages/core/src/ducks/queue.ts` | Replace the single overwriteable callback with ordered manual admission and bounded automatic work. |
| Modify | `packages/core/src/ducks/router.test.ts` | Cover full lanes, priority, independent rooms, drain, cancellation and admission failure. |
| Modify | `packages/core/src/ducks/tool-pipeline.ts` | Pass the source grant and origin to both call paths. Recheck access before delivery. Expire live requests on replay. |
| Modify | `packages/client/src/socket.ts` | Expose the existing operation client through the web link and propagate an abort to the matching remote request. |
| Modify | `apps/web/src/connection/use-core.ts` | Expose `invoke` to trusted views. Route private events to their subscribers without entering the chat stream or snapshot. |
| Modify | `apps/web/src/connection/mock.ts` | Implement the same handshake and cancellation for fixtures so tests exercise the real client paths. |
| Modify | `apps/web/src/connection/fixture.ts` | Include deterministic grants, plugin registrations and two windows with different revisions for repeatable integration tests. |
| Modify | `apps/web/src/connection/socket.test.ts` | Check compatible older peers, dropped connections, cancellation and late replies. |
| Modify | `packages/core/src/client/connection.test.ts` | Hold a chat post open, answer a tool request on that connection and verify the turn completes under load. |
| Modify | `packages/core/src/client/commands.test.ts` | Refuse requests from unapproved surfaces and validate result limits before delivery. |
| Modify | `packages/core/src/files.test.ts` | Check unwatched saves, single-file boundaries, link removal during a save, symlinks, expected content and size. Retain coverage for active previous watches. |
| Modify | `packages/core/src/ducks/input.test.ts` | Put different values on disk and in a selection. Check the prompt and blind-mode behavior. |
| Modify | `packages/core/src/ducks/tool-pipeline.test.ts` | Run the same grant and origin checks with a model call, a driver call and an interrupted turn. |
| Modify | `packages/core/src/core.test.ts` | Check queued sends, revocation, fan-out, hook changes, ordinary messages and missing capabilities. Use a shared folder in two rooms and test a rapid unlink and relink. |

**Acceptance check**

Use two windows with different unsaved headers and two chats linked to the same folder.
Change focus while a question waits. Only the original owner may answer. Unlink and relink
the folder in one chat during a read. Reject its old ticket and keep the other chat’s session
usable. A resumed previous watch cannot restore a ticket. Muting cards or stopping a watch
changes only the relevant watcher behavior. Check saved tools, context and wake independently.

Test disconnect, clear, expiry, reordered grants, removed membership, hook timeout and revocation
before dispatch and during a read separately. Require failure for lost authorization and no
protected input to a denied model or driver. Saturate all read slots. Deliver a wrong-window
answer, cancel one subscriber, finish the others and reject late duplicates. Deny source paths
outside the selected item, including a sibling of a loose file, a symlink and a valid path in
another workspace of this same room.

While the duck is busy, submit two questions and a suggestion. Lose one acknowledgement,
retry before and after restart, then intentionally repeat the question. Check one message
and at most one wake per logical send per duck, ordered manual responses, distinct outcomes
and zero retained tickets. Inject failures on both sides of the append and after wake.

#### 5. Refactor the current workspace around the existing panels

**Layout.** Keep room metadata as the single durable owner. Plugin state currently lives
in a process-local map. Persist `{schema:1,revision,groups,activeGroup,collapsed}`. A group
has an ID, ordered panel keys, active key, dock edge, relative size and order on that edge.
Use the existing shell keys for Chat, Files and Pages and the qualified module keys for
contributions. Accept left, right, bottom and center. Reject duplicate IDs, repeated panels,
missing active keys, non-finite or nonpositive sizes and unsupported schema versions. Validate
before saving. Restore available panels and report unavailable ones. Use the default layout
on unreadable data. Only a deliberate Reset replaces invalid saved data.

Keep one portal target per live panel for the life of a room. Preserve that target through
dragging, keyboard moves, resizing, regrouping and collapse. Store only deliberate placement,
size and collapse changes to the wide arrangement. Derive narrow layouts without saving
them. A collapsed chat, sidebar or file tree retains a labeled, keyboard-accessible icon.
Focus that icon if the hidden panel contained focus and restore the previous focus on reopen.
Pages retains its directory, live page subscriptions and selected version. Keep the active
file, draft text, buffers, frame and temporary consents local to the window. Workspace links,
marks and duck permissions persist in the existing workspace library independently of layout.
Share the existing React and CodeMirror modules through the import map. Bundle worker imports
separately.

**Room and grant saves.** `room.layout.set({roomId,expectedRevision,layout})` applies just
the layout to the latest room. Move the read, comparison and write into one keyed document
operation used by roster changes and every room writer. Check the layout revision inside it.
A concurrent roster change merges, a competing layout change conflicts. Return the committed
revision and keep a losing draft available to compare. Use the same operation with a duck’s
expected document version for grant saves, imports and rollback. Check tab versions on
automatic retitles and retry from the winning grant only while the page is still automatic.
Order multi-document changes by stable key. Keep independent document preparation concurrent.

**Disk saves.** Keep [`writeWatchedFile`](../../packages/core/src/files.ts) for every Files
save. It already accepts an unwatched file inside a linked workspace. Keep the existing
expected-content and exclusive-create checks. Strengthen the ordering of concurrent writes.

Derive keys from the canonical path and, when available, device and inode. For a new file use
the nearest real ancestor and remaining components. Normalize aliases according to the volume.
Acquire overlapping keys in stable order. Inside that operation recheck the sending room’s
current link, path, file identity, size and expected bytes. For an existing legacy entry use
its active room rule. A queued write must fail if its original authorization disappears, even
when another rule now covers the path. Restart validation if the identity changed. Require
the last observed content for an update and `null` for exclusive creation. Refuse a blind
overwrite from Files. A changed or truncated base yields conflict with the unsaved draft intact.
Finalize using the same checked target. Recheck external changes on completion and expose the
observed disk version to other windows.

Older clients can still omit `expected` from `file.write`. This compatibility path participates in
the same write ordering and authorization checks but can overwrite a newer version because the
caller supplied no base to compare. The Files editor always sends its base or an explicit `null`.

This orders Duccs writers. An unrelated editor can still change a file between comparison
and write. Never promise an atomic compare-and-swap with arbitrary external tools. Preserve
the draft and surface external changes seen during open, refresh or save. Keep the existing
active-file refresh on focus and while open. Use watch events as hints for marked dependencies.
Revalidate every selected input at capture, including inactive, unwatched headers.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/core/src/rooms/rooms.ts` | Merge a validated layout into the latest room under its existing identity. Reject stale layout revisions and preserve membership. |
| Modify | `packages/core/src/storage/documents.ts` | Add a keyed mutation to the existing document store so the latest read, version check and commit run together. |
| Modify | `apps/web/package.json` | Pin Dockview Core, CodeMirror’s LSP client and lint extension. Keep a single copy of the editor packages. |
| Modify | `apps/web/index.html` | Map the CodeMirror imports used by plugin views to the shared modules so extensions work on the existing editor. |
| Modify | `apps/web/src/shared.ts` | Share the same CodeMirror state, view, language, autocomplete, lint and LSP instances as the app through the existing import map. |
| Modify | `apps/web/src/App.tsx` | Supply the current conversation, Files and Pages to their slots. Bind the shared chip and access status, normalized grants and receipt-aware drafts. Retire duplicate tab-name serialization. |
| Modify | `apps/web/src/ChatDock.tsx` | Replace manual sizing with Dockview and stable containers. Support drag, keyboard moves, resize, collapse to icons and reset. |
| Modify | `apps/web/src/Pages.tsx` | Open the same directory entries in the assigned panel. Retain live updates, version badges, rename and pinning. |
| Modify | `apps/web/src/workspace.css` | Replace obsolete splitter rules and consolidate tabs, popovers and controls under the shared font tokens. Keep the tree drawer and compact tool groups. |
| Modify | `apps/web/src/files/FileExplorer.tsx` | Offer project selection on linked items in the existing tree. Keep Add workspace, Add file, the watch menu, the filters and Duck access available with the plugin disabled. |
| Modify | `apps/web/src/files/use-workspaces.ts` | Use the current room’s linked items for project selection. Drop the selection when its link goes away. Keep one picker and one source of workspace identity. |
| Modify | `apps/web/src/files/FileEditor.tsx` | Keep the mounted editor. Bind registered actions and decorations to it. Pass the linked workspace and exact range to Ask in chat. Preserve the tree icon and watch control. |
| Modify | `apps/web/src/files/code.ts` | Add replaceable CodeMirror extensions to the current state builder, preserving history, language mode, read-only previews and word completion. |
| Modify | `apps/web/src/files/use-files.ts` | Extend the current room-scoped buffers with workspace ID, file identity and revision. Expose included inactive drafts for capture and retain expected-content and conflict handling. |
| Modify | `packages/ui/src/theme.ts` | Make the mock’s type scale, system UI font, Liberation Mono and dock colors available from the shared theme. |
| Modify | `packages/ui/src/shell/RoomHeader.tsx` | Extend the existing `PanelToggle` to show the dock edge and expose the same icon, tooltip and expanded state everywhere. |
| Modify | `packages/ui/src/shell/Sidebar.tsx` | Preserve a focusable icon list for collapsed navigation. Keep names available to assistive technology. |
| Modify | `packages/ui/src/shell/Composer.tsx` | Display the removable context chip, pinned range, unsaved status and retry option in the current composer. |
| Modify | `apps/web/src/App.test.tsx` | Keep a reference to the chat log, composer, editor and directory across moves. Test switching rooms, failed sends and live page updates. |
| Create | `apps/web/src/ChatDock.test.tsx` | Restore after restart, reset a damaged layout, remove a plugin and exercise keyboard moves at both widths. |
| Modify | `apps/web/src/files/use-files.test.ts` | Check concurrent disk edits, renamed or deleted files, stale saves, truncation, undo and inactive unwatched drafts. |
| Modify | `apps/web/src/files/explorer.test.ts` | Check project selection across linked roots, loose files, filter changes and removal. Keep existing watch inheritance and exclusion tests. |
| Modify | `packages/ui/src/shell/Sidebar.test.tsx` | Check icon-only navigation, accessible labels and focus restoration when expanded. |

**Acceptance check**

In Files add two folders and one loose file. Edit and save with no watches. Enable a folder
watch, exclude a child, re-enable one nested file and mute its cards. Create files on disk
inside and outside coverage. Verify the tree, recorded changes, cards, duck context and wakes
separately. Toggle **Watching** and confirm the project inputs and pending question stay fixed.
Repeat in another chat linked to the first folder with different grants. Check that disconnecting
one link preserves the other and that a paused previous watch resumes only where applicable.

Start in Files with chat on the right. Move chat left and then below, collapse the two side
panels, restore them and reopen a page a duck just created. Assert one conversation, one
composer and the same editor state. Compare the visible controls with the reference screens.
Capture the live nodes and component mount counts before the move. Check retained focus,
undo and draft after removing a plugin and after returning from half width. Race two saves
from the same base, including a path alias, and two exclusive creates. Exactly one succeeds
in each race. Race a roster edit with a layout change and verify both after restart. Submit
two grant edits with the same base. Keep the second draft on conflict.

#### 6. Connect the coding plugin to the existing application

A new duck has none of these grants. Grant configuration, tools and validation belong to
each capability. The browser view supplies the controls. Use one typed query for panel and
duck, with a separate authorization decision. A duck needs `coding.context` plus the listed
grant and an event authorizing that exact evidence. Intersect the negotiated actions and live
grants. The developer uses the attached project directly. Neither a saved-file permission nor
a watch authorizes editor evidence. A coding grant cannot add watches or expand disk access.

| Grant | Queries and required evidence | Result |
| --- | --- | --- |
| `coding.context` | Selected file ID, revision, input and range | Bounded excerpt and normalized range |
| `coding.language` | Hover, definition, references or diagnostics at the captured input | Typed symbol, locations or versioned problems |
| `coding.build` | Diagnostics, output or trap for the captured build and run | Bounded messages, links or mapped frames |
| `coding.review` | Start a thread at a captured range or reply to its root | Committed room message ID |
| `coding.debug` | Stack, frame, scopes and children at a captured stop | Paged frames or values with stop-scoped references |
| `coding.memory` | Memory reference at that stop or an explicitly shared run capture | Up to 256 bytes and unreadable ranges |
| `coding.heap` | Metric and stack page for one shared report | Ranked sites with units, coverage and provenance |

Validate arguments and results against the corresponding contract in `coding.ts`. Never accept
a raw protocol message, arbitrary path, expression, target-control request or write as a query.
Mark each action available, denied, stale or unsupported with a reason. The existing composer
shows recipients and access. The Problems contribution registers both Problems and Output.
Keep build output beside its job and show active target, job state and cancellation there.

**Automatic suggestions.** Require an explicit opt-in per window, attachment, target, event
kind and duck. Keep this separate from **Wake on change** in Files. Start off and reset on detach
or connection loss. Bind each event to its input or run and the active analysis generation.
The host verifies opt-in, the live workspace link, grant ownership
and membership before enqueue, on dispatch and before publication. The window answers only
about the matching failure and its diagnostic span or trap, within the normal ticket lifetime.
Memory, unrelated source, review writes and controls are excluded. Silent or blind targets,
late generations and events caused by a duck’s own output cannot trigger suggestions.

Group related failures for 500 ms. Keep one primary error and its related notes. Deduplicate
by attachment, duck, tool, stable diagnostic code or trap kind, normalized message, relative
file and enclosing symbol or mapped range. Exclude shifted line numbers. Within a run or
diagnostic episode, repeated delivery of an event ID is a no-op. Keep an active cause quiet
across revisions until a complete successful check clears it. A deliberate new run starts a
new run episode. A cancelled check never clears a cause. Bound to 128 active causes per
attachment. Suppress further causes at capacity and show the count until recovery. If a
failure recovers while queued, cancel the pending suggestion. Manual questions stay independent.

| Action | File | Change and reason |
| --- | --- | --- |
| Create | `plugins/coding/package.json` | Declare a workspace plugin with pinned browser, protocol and report dependencies. Separate its browser build from native dependencies. |
| Create | `plugins/coding/plugin.json` | Declare the entry’s version, minimum compatible Duccs version and prebuilt view path. |
| Create | `plugins/coding/tsconfig.json` | Use the repo’s strict TypeScript settings and isolate worker globals from the app. |
| Create | `plugins/coding/src/index.ts` | Register the module contributions and private operations explicitly. Inject readers and cancellation into tools and tear them down on unload. |
| Create | `plugins/coding/src/view.tsx` | Wire the existing editor and composer to the registered contributions. Assemble the panels from shared UI components. |
| Create | `plugins/coding/src/views/Problems.tsx` | Register Problems and Output. Separate live diagnostics, build results and bounded output. Show target, status and cancellation. |
| Create | `plugins/coding/src/views/Debug.tsx` | Render stack, frames, stops, breakpoints, variables and watches from advertised actions, separate from the existing agent inspector. |
| Create | `plugins/coding/src/views/Memory.tsx` | Page through the selected reference and mark unreadable gaps, stop changes and historical captures. |
| Create | `plugins/coding/src/views/Heap.tsx` | Show the report’s workload, units, allocation stacks, timeline where present and known blind spots. |
| Create | `plugins/coding/src/context.ts` | Own the context grant, one-use captures, expiry, access checks and pending requests by connection, room, attachment and turn. Consume workspace checks from the host. |
| Create | `plugins/coding/src/suggestions.ts` | Own opt-in, event validation, grouping, recovery and limited evidence for one authorized suggestion. |
| Create | `plugins/coding/src/context.test.ts` | Race two windows, overlapping turns, cancellation, replay, grant changes and disconnection. Assert no cross-delivery. |
| Create | `plugins/coding/src/suggestions.test.ts` | Verify repeated diagnostics stay quiet, a recurring failure can trigger again, and suggestions cannot trigger themselves. |
| Create | `plugins/coding/src/view.test.tsx` | Test an absent provider, disabled actions with explanations, target changes and loss of a worker while chat stays usable. |
| Modify | `packages/app/src/compose.ts` | Provide scheduling and resource limits. Keep tool policy here and pass host services down through the existing plugin loader. |
| Modify | `packages/app/src/manifests.test.ts` | Check the bundled manifest, version range, entry and browser artifacts in a clean checkout and packaged build. |
| Modify | `packages/app/src/operations.test.ts` | Include registered web-only operations when checking discovery. Verify CLI and MCP cannot invoke private replies or execution. |

**Acceptance check**

Use a deterministic test provider to prove context and one query end to end without loading
a compiler. Remove it from the production build. Reject unknown actions, invalid response sizes,
replayed tickets and replies received after a grant was removed.
Move a failing line, replay a cascade, fix it and reintroduce the error. Expect one suggestion
in each episode. Repeat in a second window, revoke opt-in during admission and prove no
automatic action displaces a user question.

#### 7. Attach discussion to code without writing to the file

**One identity.** A successful `coding.review` start appends one message with its own ID
and no `threadRoot`. The host derives author, room and duck from the authenticated action or
tool turn. A reply, resolve, reopen or reattach sets `threadRoot` to that first ID. Validate
the root against the current room and log epoch on every path, including `message.post`.
Carry the root through dispatch to the existing `session.postParts`. A reply to a reply uses
the same root. An expired capture permits an ordinary reply to public text. It confers no
fresh source access.

**One anchor.** Store the room and workspace ID, file identity, input and file revision,
`[from,to)`, selection length and digests of the selection and up to 32 UTF-16 code units of
neighboring text on each side.
Include both neighbor lengths. Use the editor’s LF-normalized document. Reject empty or
out-of-bounds selections and endpoints splitting a surrogate pair. Tabs count once. Keep
the original line endings for writing and map LSP positions at the negotiated encoding.
The anchor holds no source excerpt. Preview any public path and comment before publication.

1. In a local transaction, inspect the changed ranges first. Deleting, replacing or inserting
   inside the target marks it outdated. Otherwise call [`mapPos`](https://codemirror.net/docs/ref/#state.ChangeDesc.mapPos)
   with `MapMode.TrackDel`, association `+1` for the start and `-1` for the end. Boundary
   insertions stay outside. Check the resulting selection digest. Undo can restore the verified
   original revision and its original range.
2. On reload, trust the original offsets only on the same file revision. After an external
   change search the verified file for the entire fingerprint. Require exactly one match.
   Follow a rename only with a confirmed Files move or a matching stable file identity within
   the same linked workspace and room. After unlink, keep the public thread available without
   reopening the file. Never substitute a same-named file from another workspace. Duplicates,
   deletion and uncertain moves require manual selection. Reattachment creates a new anchor
   version. It never rewrites source or past messages.
3. The existing ordered log owns the root revision, initially zero. Check the retry key before
   the expected revision inside the same append. A user action has one UUID. A tool action
   uses the committed origin, duck, logical tool call and action ordinal, preserved on transport
   retry. Two deliberate starts in one turn have distinct keys. A duplicate with changed
   content conflicts. Replies preserve the revision. Each lifecycle change advances it once.
   A stale lifecycle edit returns the winning state. A simultaneous reply still attaches to
   that root. Reconstruct the state by folding valid events in log order after restart.

Only the developer can resolve, reopen or manually reattach. A duck needs a live review grant
and the original scoped input to create an anchor. A new range after a stale result requires
new authorization. Log clear closes all roots and rejects earlier action keys.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/contracts/src/message.ts` | Allow a typed range or review action on a message. Keep older messages and ordinary file references unchanged. |
| Modify | `packages/contracts/test/message.test.ts` | Round-trip start, reply, resolve, reopen and reattach. Reject malformed ranges. |
| Modify | `packages/core/src/rooms/log.ts` | Expose a narrow append path with an expected root version. Use the existing per-room ordering, segment writes and unread tracking. |
| Modify | `packages/core/src/rooms/log.test.ts` | Test competing replies, repeated actions, a cleared log, segment boundaries and restart. |
| Create | `plugins/coding/src/review.ts` | Declare the review grant. Validate room, file and revision, derive the author and supply a retry key per logical action. |
| Create | `plugins/coding/src/anchors.ts` | Decorate the existing CodeMirror view, map UTF-16 ranges through edits and reattach only on a unique match after reload or rename. |
| Create | `plugins/coding/src/review.test.ts` | Assert that two comments from one turn get two roots and that no path through this grant can save source. |
| Create | `plugins/coding/src/anchors.test.ts` | Check the second identical word, emoji, tabs, CRLF, undo, deletion, replacement, ambiguous external edits and the same relative filename in another workspace. |
| Modify | `packages/ui/src/shell/Message.tsx` | Expose the source location and current attachment state on a message using the existing thread action. |
| Modify | `packages/ui/src/shell/ThreadPanel.tsx` | Show resolve, reopen and reattach controls for an anchored root. Keep the regular reply field and thread behavior. |
| Create | `packages/ui/src/shell/ThreadPanel.test.tsx` | Open from chat and from the editor margin. Check that both show the same replies after a reload. |

**Acceptance check**

Mark initiators from the server’s user or tool context. Keep a small target fingerprint
and offsets in the log. Text in a comment remains visible to the channel. Compare the file’s
contents and modification time before and after a full review cycle.
Race a reply with reattachment and two competing resolutions. Repeat the winning action after
restart and then after clear. Check a quoted reply with expired context. Compare the root and
reply IDs shown from each view.

#### 8. Prove language intelligence and builds one language at a time

Start with a single project window and one C++ header. After it passes, run the C, Zig and Rust
cases independently. Start tools only for the selected language and target. A project can support
editing and navigation while compilation is unavailable. Report those results separately.

**One client owns synchronization.** Use `@codemirror/lsp-client` with a `Workspace` backed
by Files buffers, including an unmounted document’s `Text`, version and changes. Flush
`syncFiles` before a query. Adapt the worker reader and writer to the client transport.
Only that client emits open, change and close. Give the server the complete
[selected input](#selecting-inputs-for-browser-tools), including unwatched dependencies and
inactive overlays. Map project locations back through the attachment’s source IDs. Keep packaged
headers separate. Reject unknown paths before opening a file or returning a location to a duck.
Check the negotiated range encoding, input ID, worker generation and document version on every
result. Reject a lost version or unverified diagnostic for a duck. On a version gap resynchronize
from the full current input.

**Reproduce the stale header.** The [browser experiment](../../reports/Agent%20coding%20in%20Duccs.md#browser-experiment)
found that an edited header could produce the new reference location while hover, completion and
definition still described the old declaration. Even reopening the source left stale answers.
For this pinned clangd version, immediately invalidate semantic results on a dependency, flag
or file-set change. Cancel that generation, combine edits for 300 ms and start a new worker
with the complete overlays. An explicit query flushes the delay. Keep ordinary active source
changes incremental when dependency inputs are unchanged. If dependency tracking is uncertain,
restart. Never report a stale result while waiting. Prove incremental parity against the fresh
worker before relaxing this rule.

**Handle individual failures.** In the [standard library trial](../../reports/Agent%20coding%20in%20Duccs.md#standard-library-check),
hover and definition for `std::vector<unsigned>::front` worked. Completion alone aborted clangd.
The server logged an LLVM allocation failure. It requested 2 GiB of linear capacity for itself.
The guest program’s 256 MiB limit is independent. Never raise it in response to a server failure.
Keep that completion profile disabled until a pinned replacement passes both cases. On a
worker abort, reject its in-flight queries, discard that generation and show the failing action.
The duck receives the same unavailable result. Reopen current overlays for other supported
queries at most once for that input. On a second failure, require an explicit restart.
Never replay the crashing request automatically. Test that a late answer cannot clear a newer
error and that the editor and Chat remain usable.

For Zig, test a sibling edit with both documents open, then with the dependency closed and a
different unsaved entry point. Advertise `textDocument.publishDiagnostics` and check the negotiated encoding.
In the trial ZLS returned an unversioned syntax hint, while the compiler located the missing
field. Keep unverified hints out of duck replies. Check both tools against identical libraries.
For Rust, require a separately verified adapter for semantic features. Do not turn a compiler
check into a completion claim or silently concatenate a multi-file crate.

| Action | File | Change and reason |
| --- | --- | --- |
| Create | `plugins/coding/src/language.ts` | Own the CodeMirror workspace and LSP transport. Bind grant queries to the same versioned session used by completion. |
| Create | `plugins/coding/src/builds.ts` | Own the build evidence grant and record immutable inputs, diagnostics, output, target and tool identity. Generate links to the matching version. |
| Create | `plugins/coding/src/browser/project.ts` | Mirror selected files from one linked item and the packaged headers. Revalidate unwatched inputs, map safe relative paths to source IDs and overlay the originating window’s drafts. |
| Create | `plugins/coding/src/browser/language.worker.ts` | Bootstrap a provider only if it lacks its own browser worker. For clangd bundle the upstream worker directly and omit this entry. |
| Create | `plugins/coding/src/browser/build.worker.ts` | Compile and link an immutable snapshot. Keep compiler output and artifacts scoped to its job and discard cancelled results. |
| Create | `plugins/coding/src/browser/clang.ts` | Use the Clang, LLD and clangd set matching the debugger assets. Share flags and headers across C and C++. Use YoWASP as a comparison during testing. |
| Create | `plugins/coding/src/browser/zig.ts` | Pair Zig and ZLS by version. Verify sibling imports and check whether the emitted debug artifact loads in WAMR. |
| Create | `plugins/coding/src/browser/rust.ts` | Test the supported rustc debug build and a browser analyzer against identical files. Detect unsupported crates, macros and mismatched versions. |
| Create | `plugins/coding/src/language.test.ts` | Test completion, definition, references, overlapping unsaved files, cancellation, stale diagnostics and applying additional edits with one undo. |
| Create | `plugins/coding/src/builds.test.ts` | Compare compiler and editor versions, invalid include paths, changed inputs, missing libraries and non-runnable output. |
| Create | `plugins/coding/src/browser/project.test.ts` | Cover an unwatched header race, duplicate names across linked items, a loose file’s sibling and cross-room paths. Reject path escapes. Confirm virtual writes cannot modify a real file or read credentials. |

**Acceptance check**

Ask for members that exist only on the selected type. Rename one without saving and repeat.
Go to its definition, find a second reference, introduce a type error and compare what the duck
and Problems show. Then build the changed code. Check that a later edit cannot relabel this build.

#### 9. Debug in the browser with LLDB and WAMR first

Try [wasm-idle’s browser LLDB integration](https://github.com/seo-rii/wasm-idle#browser-lldb-debug-runtime)
before the optional checkpoint experiment in the Technical Plan. Reuse only its worker and
protocol APIs. Keep the existing Duccs controls and CodeMirror editor. The
[compiler and debugger assets](https://github.com/seo-rii/wasm-llvm) ship separately from
[the JavaScript package](https://www.npmjs.com/package/%40wasm-idle/llvm-core).
Pin a matching set during the build. Ship one compiler per supported language and target.

For the verified C and C++ profiles use `createClangdLanguageServer` from
`@wasm-idle/lsp/clangd` with its `dist/clangd/worker.js` entry. For project builds use
`createClangCompiler` from `@wasm-idle/llvm-core/clang`, `language: "C"` or `"CPP"`, C17 or
C++20, one entry path, the mirrored headers and the packaged `wasm32-wasi` profile. Set
`debugMode` to `none` for `executeBrowserClangArtifact` and `lldb` for embedded DWARF 4
with optimization disabled. Bind the module digest and the source table to the launch.

Use `parseDebugRuntimeManifest` and `createBrowserLldbSession` from
`@wasm-idle/llvm-core/debug`. Resolve the private manifest under the same installed release.
Its `message-port-jspi-v1` transport uses `workerFactory(kind)` to start the upstream
`dist/debug/src/worker/lldb-worker.js` and `target-worker.js` entries, bundled separately.
Pass the DWARF module, its digest, normalized source paths, initial breakpoints and launch
record. Treat package-internal paths as version-specific build inputs. A broken import, changed
transport or unverified breakpoint fails the associated test.

1. **Run** starts a fresh instance in the browser’s Wasm engine. **Debug** compiles a separate,
   unoptimized WASI Preview 1 artifact with embedded DWARF source and variable information.
   It starts a new single-threaded WebAssembly Micro Runtime (WAMR) instance. Never claim to have
   attached to a previous run.
2. Prefer the private-memory worker profile where the browser supports WebAssembly JavaScript
   Promise Integration (JSPI). Verify the exact package and host combination. Enable a shared
   memory profile only after isolation and Pages tests pass. Start with one active debug session
   per window. Ask before replacing a live session.
3. Adapt the LLDB worker’s Debug Adapter Protocol (DAP) client to the stop and value types in group 2.
   Apply breakpoints by file before allowing the program to run. Query scopes lazily, check watches
   and byte reads separately, and end a failing session with its error. A trace cannot satisfy a
   source-debugging test. Test optional checkpoints only for a remaining gap.
4. Test C and C++ first, then self-contained Rust and Zig separately. Upstream’s documented
   release tests cover a narrower set of targets than its language list. Verify each toolchain
   against Duccs’s own project fixtures before exposing its controls.

The [additional debugger trials](../../reports/Agent%20coding%20in%20Duccs.md#rust-and-zig) add
four checks for the inspector.

- Expand a field using `variablesReference`. In Rust the debugger supplied `row->len` and returned
  `37`. Typing `row.len` closed the transport. Keep arbitrary Rust watches disabled. Never
  synthesize expression text or issue an evaluation on a duck’s behalf. A lost transport ends
  the session, invalidates all references and preserves the last labeled snapshot.
- Read the Zig slice through its `ptr` child and the element’s memory reference. Reading the
  descriptor returns pointer metadata. Bound the requested length by the slice and read policy.
- A Zig run paused with `Exception: wasi proc exit` before a later exit event reported code 0.
  Preserve the stop and let the developer continue. Require the final status before claiming
  success. Compare with real traps and nonzero exits. Never auto-continue by message text.
- Page through frames after a fault. The Rust panic had runtime frames above the application.
  Show the original stack and highlight the first frame matching the captured project. Treat
  toolchain paths and synthetic disassembly labels as external. A basename match cannot
  authorize opening a file.

Keep profiling separate from debugging. Follow [wasm-memprof’s limitations](https://github.com/kateinoigakukun/wasm-memprof#limitations).
Probe V8 stack capture and debug names for the allocation paths in use, including `malloc`,
`free`, `calloc`, `realloc`, `posix_memalign` and `aligned_alloc`. Verify callbacks using known
allocations. Mark wrappers and private arenas outside coverage. Record the sampling setting,
including `sampleRate: 1` for the unsampled check, and label a sampled result. Missing symbols
disable collection for that path. They cannot disable an unrelated report import.

Read pprof with the [browser-compatible decoder](https://github.com/DataDog/pprof-format).
Offer only metrics actually present. Preserve sample types, units and period. Do not compare a
sample count with bytes. Reject unknown encodings. Query the same immutable report from a panel
and an authorized duck, returning only the requested page. For `inuse_space` take a timestamped
snapshot at a supported stop or exit. Keep an empty sampled profile distinct from a measured
zero. A profile cannot supply the allocation history before its first observation.

| Action | File | Change and reason |
| --- | --- | --- |
| Create | `plugins/coding/src/browser/run.worker.ts` | Check imports, start the WASI guest with explicit inputs, bound output, capture traps and retain only the selected run’s accessible memory. |
| Create | `plugins/coding/src/browser/lldb.ts` | Adapt the existing LLDB and WAMR workers. Own launch, stop, restart and disposal, keeping debugger messages separate from program output. |
| Create | `plugins/coding/src/browser/lldb.test.ts` | Require a verified source stop and expected local value. Reject trace substitution, mismatched assets, late events and orphaned workers. |
| Create | `plugins/coding/src/browser/allocations.ts` | Use wasm-memprof on compatible builds. Record its sampling mode and recognized allocators and reject unsupported results. |
| Create | `plugins/coding/src/debug.ts` | Own stop, stack and value queries. Bind reads to a run, invalidate live handles and expose only verified controls. |
| Create | `plugins/coding/src/memory.ts` | Own the byte-read grant and share the offset, length, gap and stop checks for the hex and text views. |
| Create | `plugins/coding/src/heap.ts` | Own the report grant. Rank sites and return only requested metrics and bounded stack pages for one run. |
| Create | `plugins/coding/src/browser/report.worker.ts` | Detect and parse pprof, DHAT, Massif and Memcheck with size and time limits. Reject XML entities, external resources and malformed counts. |
| Create | `plugins/coding/src/browser/run.test.ts` | Check expected output, a trap, unsupported imports, timeout, cancellation, nested calls, growth and stopping a loop. |
| Create | `plugins/coding/src/inspection.test.ts` | Check bytes across a page boundary, an unavailable range, stop expiry, missing symbols and denied memory access. |
| Create | `plugins/coding/src/reports.test.ts` | Compare imported stacks, peaks, retained bytes and leak classes with reference reports. Cover oversized, truncated and mixed-unit inputs. |

**Acceptance check**

Pause in a nested call, check a local and a known byte pattern, and ask a duck at that stop.
Step in, over and out. Resume during a pending read. An answer from the earlier stop must stay
historical. Verify function breakpoints and recursive frames separately. Report unsupported
actions individually. Simulate a missing debugger and verify ordinary runs remain usable.

#### 10. Write the project fixtures and integration tests

Run the [C++ fixture and its C variant](../../reports/Agent%20coding%20in%20Duccs.md#browser-experiment)
without changing whitespace. LSP positions here are zero-based, with an exclusive end. Debugger
line numbers are one-based. Preserve the measured pair as a baseline. Add pointer, recursion
and fault cases as separate variants so their line numbers cannot invalidate the baseline.

| Project | Expected evidence |
| --- | --- |
| C++20 | `main.cpp` uses `len` at `(6,25)–(6,28)` and `(7,23)–(7,26)`. Select the second, LF offsets `[190,193)`. Its definition in `record.hpp` moves from `[25,28)` to `[31,34)` on line 0. Completion and hover change from `unsigned int` to `unsigned short` and `more` appears. |
| C17 | `main.c` uses `record.h`. Same two line positions. Its typedef moves the definition from `[33,36)` to `[39,42)`. Expect the same new field and types. |
| Both Clang profiles | Replace the second field with `typo`. A missing member spans `(7,23)–(7,27)`. Restore it. Expect stdout `43\n`, empty stderr and exit 0. Break at `measure` line 10 above `main` line 15. Check `earlier = 37`, `local = 42`, `row.len = 37`, edited `row.more = 0` and bytes `44 55 43 43`. Step in, over and out through lines 3, 4 and 10. Separately verify `increment` by name and stop on line 4. A fault variant inserts `__builtin_trap()` before the return on line 11. Expect a trap in `measure` for that build. |
| C++20 standard library | Run the [vector variant](../../reports/Agent%20coding%20in%20Duccs.md#standard-library-check) separately. Require hover, a definition in `vector.h` and `front` in the completion list. Reproduce a worker failure with a pending duck query and prove recovery without repeating the failed action. |
| Rust 2021 | Use the [recorded program](../../reports/Agent%20coding%20in%20Duccs.md#rust-and-zig). Complete `len`, navigate to its declaration and both reads. Change the second read to `typo` and require `E0609` at `(9,20)`. At line 12 expect `local = 42`, `depth = 0` and three `measure` frames at 12, 8 and 8. Step through 3, 4 and 12. A named `increment` stop lands on 4. Check the four bytes and stdout `43\n` with exit 0. A separate `panic!("fixture")` must identify `main.rs` line 13. |
| Zig | Import `Record` from `values.zig`. Locate `len` at `(0,28)`, both reads and the initializer. Change only that file to offer `len: u16` and `fresh: u32`. Restore it. Changing the second read to `typo` must report `(7,22)`. At `measure` line 10 inspect the slice `44 55 43 43` and `local = 42`. Step through 3, 4 and 10. A named `increment` stop lands on 3. Verify `43\n` and confirmed exit 0. Compare the separate `@trap()` at line 11. |

**Allocation workload.** At marked sites allocate A = 64 and B = 128 bytes, free A, allocate
C = 32, leave B reachable and deliberately lose C at exit. Touch the blocks and prevent
optimization. Exclude unrelated runtime allocations by fixture stack. The requested-byte
timeline is 64, 192, 128, 160. Total allocated is 224 bytes across three allocations. Peak
live is 192 with B ahead of A. At exit 160 remain, B ahead of C. A leak classification must
come from the collector. The controlled Memcheck report should classify the 32-byte C block
as definitely lost and B as still reachable. Keep invalid access in a separate case.

Use exact counts only when the reference format provides them. For Massif compare the
recorded snapshot times and useful-heap bytes separately from overhead. For DHAT compare
bytes at global peak and exit. For sampled pprof check the supplied sample weights and symbols.
Repeat the [browser allocation workload](../../reports/Agent%20coding%20in%20Duccs.md#heap-snapshots)
in plain and DWARF builds. With `sampleRate: 1` require the six recorded snapshots and their named
sites, including A disappearing after free. At 2048, check that an empty sample stays unknown.
The checkpoint import belongs only to the fixture. Test unmodified programs separately.
Include tied sites, a truncated file, an unknown allocator and a checkout with changed source.
Compare ranking and unavailable metrics between the panel and the duck.

**Release decisions.** The reference browser for the first experiment was Chrome
159.0.8154.107 on Linux x86-64, Intel i7-8650U, 8 logical CPUs and about 39 GiB RAM.
For each candidate rerun on that class of Linux machine and on an Apple silicon Mac with
16 GiB using stable Chrome. Record exact OS, browser and hardware. Test the default Pages
profile and any proposed isolated profile with a live duck-created Page and its subresources.
A broken Pages profile cannot ship. Exercise ordinary editing, navigation and explicit
unsupported states in Firefox and Safari before claiming compatibility there.

| Scope | Must pass | What a failure means |
| --- | --- | --- |
| C++ experiment | One actual changed header, a correct semantic result, successful run and real LLDB stop with the known local. | Investigate that provider. A passing standalone test allows integration to start. |
| Packaged C++ preview | Experiment plus the existing shell, an unwatched project isolated from a second linked folder, disk refresh and conflicts, module settings, private reads, exact anchored reply, step controls, memory and offline checks. | Hold the preview until it passes. A demonstration using a mocked compiler cannot qualify. |
| Full browser IDE | For each of C, C++, Rust and Zig require create, save, live refresh, semantic completion, definition, references, diagnostic, build, run, controlled fault and an authorized question. Require the C and C++ debug sequence, report imports, layout, Pages, security and resource checks. | Keep the narrower preview label if any required action fails. Publish the measured support matrix. |
| Additional actions | Rust and Zig source stops, watches, thread selection, browser allocation collection and any checkpoint must pass individually for each claimed profile. | Display unsupported with a reason. Keep these goals open until verified. No checkpoint counts as stepping. |
| Native | Verify each language, OS, debugger and collector independently under explicit consent. | Do not infer cross-platform support. Leave failing integrations disabled. |

| Action | File | Change and reason |
| --- | --- | --- |
| Create | `plugins/coding/fixtures/c/main.c` | Exercise includes, a named function, a known byte sequence and a controlled fault. |
| Create | `plugins/coding/fixtures/c/record.h` | Supply the measured C typedef and its changed variant. |
| Create | `plugins/coding/fixtures/cpp/main.cpp` | Select the second identical field, expand a pointer and compare two versions of a header. |
| Create | `plugins/coding/fixtures/cpp/record.hpp` | Provide the shared type for completion, references and edits outside the active file. |
| Create | `plugins/coding/fixtures/rust/Cargo.toml` | Define a dependency-free program that also builds under native Cargo. |
| Create | `plugins/coding/fixtures/rust/src/main.rs` | Check a structure, recursion and a panic, including a terminal stop without locals. |
| Create | `plugins/coding/fixtures/zig/main.zig` | Import a sibling declaration and inspect a slice during a nested call. |
| Create | `plugins/coding/fixtures/zig/values.zig` | Provide a second source path for ZLS navigation and breakpoint tests. |
| Create | `plugins/coding/fixtures/allocations.c` | Provide distinct sites with known allocation, free, retained and lost blocks so each collector can be checked independently. |
| Create | `plugins/coding/fixtures/reports/dhat.json` | Preserve a small report with known peak and exit totals. |
| Create | `plugins/coding/fixtures/reports/massif.out` | Preserve a timeline including units and an allocation stack. |
| Create | `plugins/coding/fixtures/reports/memcheck.xml` | Preserve a classified leak and an invalid access for comparison with the source tool. |
| Create | `plugins/coding/fixtures/reports/wasm.pb` | Preserve a small pprof sample with known symbol and sampling data. |
| Modify | `packages/app/src/e2e.test.ts` | Run registered operations with a deterministic duck. Verify window, grant, room, workspace, attachment, source, build, stop and report identities. |
| Create | `packages/app/scripts/drive-coding.ts` | Drive the four projects in dev Chrome with agent-browser against the running app. Capture the rendered screens and metrics using a local test duck. |
| Modify | `README.md` | Explain installation, the offline launch path and the boundary between the two phases. |
| Modify | `docs/plugin-authoring.md` | Document module-owned settings, panel registration without a tab, private operations and teardown. |
| Modify | `docs/duck-files.md` | Explain independent grants, legacy page titles and a safe round-trip through an older definition. |
| Create | `docs/coding.md` | Explain how to select a workspace and share evidence independently of watches. Publish the tested support matrix, build commands, package update procedure, error recovery and native prerequisites. |

**Acceptance check**

The test driver accepts `--provider cpp`, `--fixture` or `--packaged <directory>`. It creates a
temporary project, data directory, configuration and Chrome profile. The packaged path uses
the following procedure.

1. Set `DUCK_CORE_OUT` to a fresh absolute directory under the test root. The current
   [build script](../../scripts/build-core.ts) clears its output. Never point it at a live install.
   Run `bun scripts/build-core.ts` after the verified web build. Fail if there is no single
   executable matching `duck-core-<triple>`.
2. In the test data folder only, install a deterministic driver plugin in
   `$DUCK_DATA_DIR/plugins/` using the existing installed-plugin loader. Register a test duck
   with the specified grants. Supply no provider credentials. Keep that fixture out of normal
   packages. Use the existing scripted engine in the application suite to cover model turns
   separately. The test driver never simulates an LSP, compiler, debugger or report.
3. Start the packaged executable without arguments. Set `DUCK_CORE_ROOT` to
   `<output>/share/duck/root`, point `DUCK_DATA_DIR` and `DUCK_CONFIG_DIR` at the fresh
   folders and exclude native IDE tools from its path. Read the launch URL in memory from
   `WIRE_LAUNCH_PREFIX`. Keep the launcher connected until the test ends. Do not log its token.
4. Use agent-browser with dev Chrome. From **Files → Add workspace**, link the C++ fixture
   and a second folder containing a different `record.hpp`. Use **Add file** for a loose file.
   Leave watches empty. Select the first folder and reproduce the unsaved header edit in the
   first working example. Verify the input manifest contains only the selected project sources
   and approved packaged dependencies. Check that capture and build leave the disk copy intact.
5. The duck calls context, hover and definition, checks the edited field, then starts one review
   on the second occurrence. At the captured stop it requests the stack, the selected frame,
   `local` and the four bytes. Require the published answer to link the same thread, input,
   run and stop. Repeat without memory permission and assert denial before browser dispatch.
   Capture an operation transcript with IDs and outcomes only. Inspect the on-disk data for
   private markers.
6. Clear the draft deliberately in the fixture. Change the inactive header on disk during a
   capture. Require a fresh input or a stale result. Select the loose file and verify a sibling
   include is unavailable. Neither action may create a watch. Unlink the project during a read,
   relink it and prove the old ticket stays invalid. Restore the fixture for restart checks.
7. Record images, timings, delivered asset digests and the support matrix outside the source
   tree. Close the test window and launcher and await exit. Reopen the same isolated install
   to verify the granted settings, anchored comments, layout and release. Reuse the test folder
   only for explicit restart and rollback cases.

#### 11. Add native providers in phase 2

Keep these integrations outside the first release. Add an explicit, per-project native target
inside the existing plugin on Linux and macOS. Use the same panels, queries and stop identities.
Only a developer can choose a target, enable local tools, launch, pause or evaluate. Launch the
selected build with an argument list. Keep project launch choices out of duck settings.
Follow the consent lifetime and two-second shutdown rule from the Technical Plan. The owner
must approve a change of executable, arguments or project code that runs during indexing.
An invited observer can select a frame independently. A transfer requires fresh consent from
the recipient. Test a simultaneous takeover, disconnect, expired approval and stop during a
pending read. Verify the entire owned process group exits on Linux and macOS.

Use [LLDB’s adapter](https://lldb.llvm.org/use/lldbdap.html) and the
[standard protocol types](https://github.com/microsoft/vscode-debugadapter-node/tree/main/protocol).
Test the [standalone DAP client](https://www.npmjs.com/package/%40hy-sde-org/dsh-dap)
against Bun, Duccs process ownership and both operating systems before adopting it. Require
cancellation, controlled launch arguments and complete teardown. Keep its agent integration,
arbitrary protocol commands and memory writes outside the exposed operations.
Admit that client only if initialize, launch, cancellation, thread and frame IDs, memory
references, transport closure and forced teardown pass against a real adapter on each OS.
If it fails, test a direct client using the same maintained protocol library and its transport
support. Keep native debugging disabled until a client passes. Never silently switch the target.

| Action | File | Change and reason |
| --- | --- | --- |
| Create | `plugins/coding/src/native/index.ts` | Register operations for an approved native project. Bind language, build and debug actions to the same provider contract and unload them together. |
| Create | `plugins/coding/src/native/processes.ts` | Resolve approved executable paths, check versions and own child lifetimes. Enforce project trust before indexing or executing build scripts. |
| Create | `plugins/coding/src/native/language.ts` | Connect native clangd, rust-analyzer or ZLS to the existing language session. Reuse protocol libraries for transport and cancellation. |
| Create | `plugins/coding/src/native/clang.ts` | Read compile commands, map clang-tidy diagnostics and run the developer’s selected build target for C or C++. |
| Create | `plugins/coding/src/native/rust.ts` | Capture Cargo package, target, features and profile. Match structured build and Clippy messages to the actual executable. |
| Create | `plugins/coding/src/native/zig.ts` | Match Zig and ZLS versions, resolve project steps and keep check results distinct from executable output. |
| Create | `plugins/coding/src/native/lldb.ts` | Launch the adapter, negotiate capabilities and route verified breakpoints, step controls, frames, lazy scopes, watches and bounded reads. |
| Create | `plugins/coding/src/native/linux.ts` | Run DHAT, Massif or Memcheck independently against a recorded workload. Route their results to the existing report reader. |
| Create | `plugins/coding/src/native/macos.ts` | Start with malloc logging enabled, collect heap snapshots, allocation histories and leak evidence while the target exists and label sampled values. |
| Create | `plugins/coding/src/native/processes.test.ts` | Test a missing executable, disabled project, unsafe arguments, worker failure, cancellation and shutdown with no remaining child. |
| Create | `plugins/coding/src/native/lldb.test.ts` | Check verified breakpoints, recursive frames, thread changes, stepping in, over and out, resume, exit and unreadable bytes. |
| Create | `plugins/coding/src/native/collectors.test.ts` | Check each platform’s output against its own tool version. Separate unreachable, retained and unobserved memory. |

**Acceptance check**

Run the same four projects on Linux and macOS. Stop inside a nested function, expand a
pointer or slice, read bytes and ask a duck before resuming. Change the source without rebuilding.
The session must identify the earlier build. Record actual platform and tool versions for each
pass. A skipped test cannot establish support.

### Verification Plan

| Check | Evidence required before release |
| --- | --- |
| Build and test | Run `bun install --frozen-lockfile`, `bun run build:web`, `bun run typecheck`, `bun run check:operations` and `bun test`. Build the packaged core in an isolated output. Run `bun run build:desktop` on each supported packaging host against the same verified release. Reject missing imports or notices. |
| Existing app | Compare the app bundle, shared imports, view, workers and tool assets served by the running Duccs instance with their release digests. Use that instance for visual review. Use disposable data for failure injection. |
| Files and workspaces | With the coding plugin disabled, add folders and loose files in the browser. Check zero-watch edits, folder exceptions, quiet files, independent grants, previous watches and unlinking across two chats. With the plugin enabled, record the selected input IDs, prove an unwatched header changes the next capture and reject cross-workspace reads. |
| Browser tools | Use `bun run check:coding:web --packaged "$DUCK_CORE_OUT"`. Record the browser, OS, language, packages, target and result per action. Deny external traffic and exclude native IDE tools from the host path. Require real semantic results, actual output and verified source stops. |
| Sharing and load | Use two authenticated windows with different unsaved text and a third without permission. Issue 100 requests concurrently across rooms. Record accepted, refused, timed out and cancelled counts and verify their sum. Saturate per-connection and process slots separately. Cancel one subscriber without disturbing another. Verify manual admission order and progress in unrelated rooms. |
| Resource use | Check policy limits at the boundary and one unit beyond. Repeat open, debug, stop and close ten times. Within 2 seconds of each close require zero remaining run workers, pending calls, controller leases and context pins from that cycle. Verify with worker targets and host counters. A call to `terminate` alone is insufficient. |
| Failure and recovery | Corrupt one cached file, omit a plugin, fail an import, deny JSPI, revoke a grant and restart in separate trials. Check precise failures and continued editing. Launch the previous complete release. Verify grants, page titles, saved data, chat and an already open window. |
| Phase 2 | On Linux and macOS compare frames and bytes directly with LLDB and collector results with the corresponding source report. Require no child before consent and no surviving child after teardown. |

**Proposed release budgets.** Measure these on both reference machines. Use a fresh profile
and empty browser cache for a cold run, the same project and resident server for a warm one.
Run ten cold starts and twenty warm queries per language. Record all samples, median and
nearest-rank 95th percentile. Report the hardware, target and release ID alongside every result.

- Before opening a language, transfer zero tool bytes. Count installed and transferred bytes
  separately. The C/C++ tool set including its workers and notices should stay within 80 MiB
  installed and 80 MiB transferred on a complete cold exercise. Report shared assets once.
  Treat an unmeasured language size or missing budget as pending before packaging it.
- Start the semantic clock on opening the project and stop on the expected member and type.
  Target 8 seconds cold and 500 ms warm at the 95th percentile. Measure the full header
  refresh separately with a 5-second target, including the debounce.
- Measure Build to a runnable artifact within 10 seconds, Debug to the verified first stop
  within 12 seconds including compilation, and Cancel to a released slot within 1 second.
  Measure keydown to visible editor update during a build across 100 edits, targeting 100 ms
  at the 95th percentile. Record worker memory separately from guest linear capacity and
  browser process memory. Record each tool’s initial, maximum and observed linear capacity
  alongside peak memory actually used. Compare only the measured worker peak with the 1 GiB
  policy. If attribution is unavailable, record an unresolved budget. In particular, clangd’s
  2 GiB addressable capacity by itself cannot establish a pass or failure for that policy.
- Record over-budget results as release findings. Resolve them or explicitly revisit the
  proposed budget with evidence. Never report an unmeasured budget as a pass.

**Early warning.** In one [Zig trial](../../reports/Agent%20coding%20in%20Duccs.md#rust-and-zig)
the first stop took 17,969 ms from navigation, including the debug build. This exceeds the
proposed 12-second target in that trial. Measure the separate compiler, linker and debugger
intervals on both reference machines before enabling that profile. The standalone timings and
[build input totals](../../reports/Agent%20coding%20in%20Duccs.md#additional-build-inputs) do not
establish a release percentile, installed size or peak memory use.

### Visual and interaction checks

Use agent-browser with dev Chrome. Compare the running app side by side with the reference
at its actual size after each panel or typography change. Have a second reviewer inspect the
same images. The desktop Editor reference governs the shared shell, navigation, header, fonts
and conversation. Half screen governs the compact arrangement. Use the other references for
their individual panels and content. Do not copy a second header, rail or theme from them.
The later icon-collapse requirement applies at every width.

| Size | Reference screens | Inspect |
| --- | --- | --- |
| 1440 × 900 | [Editor](../../.agents/plans/editor-mocks/code.png), [Capabilities](../../.agents/plans/editor-mocks/modules.png), [Memory](../../.agents/plans/editor-mocks/memory.png), [Heap](../../.agents/plans/editor-mocks/heap.png) | A single header and conversation. Match the reference type scale, tab baselines, roster menu, spacing, focus and selected states. Use system UI text and Liberation Mono for code. No default browser serif controls. |
| 720 × 820 | [Half screen](../../.agents/plans/editor-mocks/half.png), [Pages](../../.agents/plans/editor-mocks/pages.png), [Debug](../../.agents/plans/editor-mocks/debug.png) | Type and send with code visible. Collapse and restore sidebar, tree and chat by icon. Reach Add workspace, Add file, the watch menu, Duck access, composer, stack, page directory and duck-created pages without page-wide horizontal scrolling. |
| 390 × 844 | Basic usability check | Open Files, switch to Chat, send a draft and return without losing edits. Keep half-screen usability the priority. |

Compare the same room before and after a move, a narrow-to-wide round trip and a plugin
removal. Check computed family, size, weight and line height for tabs, roster, popover,
context chip and controls. Check the collapse icons, keyboard focus, scroll, selection, undo,
unread counts, draft, thread and active stop. Pair images with the mount checks in group 5.

*Drafted with EGM*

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

| Phase | Given | When | Then |
| --- | --- | --- | --- |
| Browser | A C++ buffer contains two occurrences of `len` and an unsaved change. | I select the second one, ask a duck and switch files. | Its reply still points to the selected occurrence. Inserting a line moves the highlight. Deleting the expression marks the thread outdated. Commenting leaves the source untouched. |
| Browser | I have different Rust edits in two windows. | I ask about an error, then move chat below Files. | The duck sees the diagnostic and revision from the sending window. Moving the panel preserves my undo history, selection and draft. |
| Browser | My C example builds for WebAssembly without tools installed locally. | I run it, inspect a known byte and ask about a failed run. | Both of us see the same build, output, trap location and captured bytes. If the program did not expose memory, the inspector explains why. |
| Browser | Two ducks have different Canvas page names. | I edit one grant, reload and install a module that provides a panel and a settings form. | The other duck keeps its title. I can configure and place the new panel without a change to the app shell. |
| Native | A Zig program is paused inside a function. | I select a frame, ask about a slice and resume before the duck finishes reading it. | The answer identifies the original stop or reports it expired. It cannot describe the next stop as the first. |
| Both | A C workload allocates, frees and retains known blocks. | I import a report in the browser or collect it locally in the native phase. | The duck and I see the same ranked allocation sites, units and coverage. We can distinguish retained bytes from a classified leak. |

## Technical Plan

### Run new tools in the browser first

**Phase 1** keeps the existing Duccs process for chat, ducks, watched files and serving the app.
The build fetches, verifies and packages the tools. The browser loads them from Duccs when needed.
Language servers, compilers, the debugger, programs and report readers run in browser workers
using WebAssembly (Wasm) where needed. No IDE operation starts a local tool, uploads a project to
a build service or silently changes target. A Wasm build can behave differently from a native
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
  Room log, watched files, duck turns
       │
  Coding plugin ─── checks the grant, channel, turn and requested revision
       ├── phase 1   asks the originating window for a result
       └── phase 2   can also query the selected native tool session
```

Ship one plugin in `plugins/coding/` with a browser view and independently assignable capabilities.
Use the [existing SDK](packages/contracts/src/plugin.ts) for registration. Define the shared
requests and results in [contracts](packages/contracts/src/). The same controls and duck tools
operate on either target. The provider reports which actions the current session supports and why
others are unavailable. Keep language-specific rules inside each module.

A project is a folder chosen from the channel’s watched paths. When folders overlap, let the
developer choose the root. A loose file stays editable. The current [workspace commands](packages/core/src/operations/workspace.ts)
combine all channels’ watch lists. Use the sending channel’s rules for Files and every coding
request, including resolved links and paths returned by tools. Build a temporary filesystem in
the worker from selected, allowed inputs, overlay open buffers and record their revisions.
Do not mount the home folder, supply host credentials or give a guest network access. Keep writes
in the worker until a developer explicitly saves through Files.

### Reuse the editor and move the panels

Keep [App](apps/web/src/App.tsx), [ChatDock](apps/web/src/ChatDock.tsx), [Files](apps/web/src/files/FileEditor.tsx)
and [Pages](apps/web/src/Pages.tsx). Extend the existing dock. Replace just its manual splitter
with [Dockview Core](https://dockview.dev/docs/core/overview/) for panel groups, moves and sizing.
The room header, navigation rail, tabs and page directory stay in place. The current file editor
keeps its CodeMirror state, open files, disk conflict handling and undo history. The existing chat
log and composer keep their React instances.

Give each live panel one stable container. Move the container as the layout changes. Changing a
[React portal target](https://react.dev/reference/react-dom/createPortal) recreates its contents,
so keep that target fixed even during a move or reset. Collapse chat to its icon and restore the existing conversation
from the same control. The sidebar collapses to an icon rail. A move can be performed by dragging or from a placement
menu with the keyboard. Reuse the room’s controls, fonts and focus behavior.

Store panel IDs, positions, sizes and the active group in the local user’s data folder, keyed
by channel. Keep layout out of duck configuration and project files. Restore only registered panels.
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
[plugin view module](packages/contracts/src/view.ts). [Core discovery](packages/core/src/core.ts) currently skips views with no tab types.
Include modules that offer only a settings editor, a panel or an editor extension.
Only serializable descriptions cross the wire.
Use [SchemaForm](packages/ui/src/shell/SchemaForm.tsx) for ordinary fields. A module can provide
a custom editor when a schema cannot describe the interaction. Both Settings and the duck editor
open the same controls, with an explicit label identifying either the defaults or the selected duck.
A duck’s Capabilities area lists enabled modules, their available actions, and a Configure action.
Each edit stays in the current draft until Save. Cancel discards it.

Start with [Canvas](plugins/capabilities/src/canvas/index.ts). Each page-producing module declares
the page types it owns and how to read their titles from its grant. Move legacy `tabs.names` entries
to their unique owner. Keep an existing explicit page title. If both locations contain different
names, preserve both and show the conflict. HTML and Website can both produce the same page
type. Leave ambiguous entries in place until their owner is known. Preserve unknown entries for
disabled plugins.
Repeating the migration must produce the same result. Remove the separate tab-name fields from
[DuckSheet](packages/ui/src/shell/DuckSheet.tsx) and their translation in App once old definitions
load through this path.

### From an edit to a duck’s answer

Every result has a source. Three different times matter.

| Evidence | Identity to keep | When it stops describing the current view |
| --- | --- | --- |
| Editor text and language results | Channel, window, project, target, file, revision and selected range | The file changes, the session ends or a result has no provable version. |
| Program state | Build, run, stop number and available thread and frame | Execution resumes or exits. Changing frame changes the selection. Saved captures keep their original identity. |
| Heap or error report | Build, run, workload, tool version and report ID | A different run is selected. The original report stays available as historical evidence. |

1. **Edit.** [The file buffer](apps/web/src/files/use-files.ts) remains authoritative for unsaved
   text. Send the language worker an initial version, then ordered changes with the prior
   revision. On a gap, request the full current text. Track the last focused file and range separately
   from background tabs. Moving focus to the composer must not clear the selection. Keep independent
   browser windows separate, even when they open the same path.
2. **Ask.** Show a removable context chip with the file, selected lines, unsaved state and any
   selected stop. A normal send captures that context automatically. **Ask in chat** pins the
   selection at the moment it is invoked. Flush outstanding changes before sending. If capture fails,
   retain the draft and offer Retry or Send without context. A manually quoted selection stays visible
   as ordinary message text.
3. **Bind.** Pass a short-lived, single-use reference with the existing `message.post`. Bind it to
   the authenticated connection, channel and resulting message ID. Pin that revision in the
   sending window while its turns are queued or running. Keep the full buffer out of the room log. A later file switch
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

The developer can enable suggestions per duck for a new diagnostic, failed build or stopped
exception. Deduplicate by channel, duck, cause and source location until the problem clears. Use the existing turn queue,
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
[commands.define](packages/contracts/src/operation.ts) and expose them to plugin views through
[useCore](apps/web/src/connection/use-core.ts) and the [client](packages/client/src/index.ts).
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

The [connection](packages/core/src/client/connection.ts) currently waits for most requests in arrival
order. If posting a message waits for a duck and its reply waits behind that post, both hang.
Let authenticated replies and cancellation proceed while a turn is running. Keep independent jobs
in flight under application limits. Order changes per document and controls per debug session.
Cancel a reader without interrupting other readers. Never broadcast a worker request or its data.

### Phase 1 · Editing, building and running in the browser

Keep CodeMirror 6 and its [completion](https://github.com/codemirror/autocomplete) and
[lint](https://github.com/codemirror/lint) extensions. Use [CodeMirror’s LSP client](https://github.com/codemirror/lsp-client)
over worker messages. Share one connection across compatible files in a window and project.
Test each server’s advertised actions. Apply a completion and its additional edits as one undoable
change only if the buffer still matches. Mark diagnostics without a
[document version](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/language/publishDiagnostics.md)
unverified. Keep word suggestions available and clearly labeled if semantic completion is unavailable.

Start with C and C++ to prove the entire path from a type-aware completion to a question about a
failed run. Test Zig and Rust independently. These are upstream candidates. A demo establishes
which component to try. Only a passing Duccs project test establishes support.

| Language | Browser components to test | First supported project and limits |
| --- | --- | --- |
| C and C++ | Start with the matched [Clang, LLD and clangd assets](https://github.com/seo-rii/wasm-llvm) used by the browser debugger. Compare [YoWASP](https://www.npmjs.com/package/%40yowasp/clang?activeTab=versions) and the [standalone clangd build](https://github.com/guyutongxue/clangd-in-browser) during testing. | Build a small program with a local header and the packaged Wasm libraries. Match the server’s includes, macros and standard to the compiler. Flag incompatible host headers and build commands. |
| Zig | Reuse the [Zigtools playground build](https://github.com/zigtools/playground/blob/main/build.zig) for a matched Zig compiler and ZLS. | Compile a program using a sibling source file. Check completion and diagnostics against those files. Verify the debug artifact separately. Custom build steps require their own tests. |
| Rust | Test a [browser rustc build with debug support](https://github.com/seo-rii/wasm-idle#browser-lldb-debug-runtime) and [Rubrc’s browser analyzer](https://github.com/oligamiq/rubrc) against identical inputs. | Start with a self-contained `wasm32-wasip1` example. Rubrc lists external dependencies and procedural macros as unsupported. Check analysis, execution and source stepping independently. |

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
  measure live allocations. Test [wasm-memprof](https://github.com/kateinoigakukun/wasm-memprof)
  on V8 with named allocator functions. Label sampling and uncovered allocators. Verify the
  allocation stacks against a known workload before enabling collection. Never infer an exact
  peak, leak or per-object count from a sample.
- **Saved reports.** Read supported DHAT, Massif and Memcheck reports in a worker even when no
  collector is installed. Preserve the original run, format, units, stack locations and recorded
  metrics. Display an unavailable metric as unknown. A private arena may expose only its backing
  allocation. Keep reports from different runs separate.

### Phase 2 · Native projects on Linux and macOS

Offer native tools when the developer needs the project’s own target, dependencies or build
scripts. Run them from the existing process. Keep compiler output tied to the saved versions and
executable actually used. If the executable came from elsewhere or the inputs changed during the
build, mark its source uncertain. Offer to save and rebuild. Preserve unsaved editor revisions for
language queries. Connect the existing LSP client through the selected provider using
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

Use [Duccs packaging](scripts/build-core.ts) to serve the versioned tools and their libraries.
The build resolves pinned versions, retrieves missing assets, checks their integrity and bundles
redistribution notices. Startup and first use require no external tool downloads. Load the
selected language’s installed assets into the browser only when needed. A missing package is
a build or installation problem. Explain it in the module’s settings.

Set limits in [the application](packages/app/src/compose.ts) for worker count, input size, memory,
runtime, output and report parsing. Terminate an unresponsive worker without losing the editor,
conversation or other projects. A panel move never ends a session.

Some threaded tools require [cross-origin isolation](https://web.dev/articles/coop-coep).
Test the app with `COOP: same-origin` and `COEP: require-corp`, including workers, embedded
pages and their resources. Check [crossOriginIsolated](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated)
at runtime. If that setup breaks Pages, leave the current headers in place and mark affected
tools unavailable until the conflict is resolved. Keep editing, chat and compatible tools usable.

In phase 2, use a configured tool first, then a compatible project or system installation, then a
compatible packaged tool. Show the selected path, version and missing requirements. An unfamiliar
project may [execute build scripts](https://doc.rust-lang.org/cargo/reference/build-scripts.html).
Require a visible decision to enable native tools for that project. Start owned processes using
[Bun’s process APIs](https://bun.sh/docs/runtime/child-process) with an executable, argument list,
working directory and minimal environment. Stop them on cancellation, plugin unload or application
exit. Release idle sessions after the last view detaches.

Keep generated HTML pages on their existing separate origin. Verify the app’s origin during
[browser socket upgrades](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
Expose new operations explicitly to the web client. No raw protocol relay, shell command or
memory dump goes to every connected client. Bound report size and parsing work, and disable
[external resources in XML](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html).

A duck’s existing shell or workspace tools may independently grant broader access. Show those
grants alongside the coding tools. The new checks limit what the coding features supply. They
cannot confine an already trusted plugin or erase a value already sent to a model. Distinguish
temporary editor state from excerpts, comments and tool results that can persist in a conversation.

## Alternatives Considered

### Who owns the workspace

The [earlier research](reports/Agent%20coding%20in%20Duccs.md) favored a trial of Theia because
it would save the most work on debugging panels. That remains the strongest argument against
keeping CodeMirror. The choice changed when we accounted for the working Files editor, the
requirement to keep one mounted conversation, and the choice to start with tools in the browser.

| Alternative | What it saves | Why we chose a different approach |
| --- | --- | --- |
| [Eclipse Theia](https://theia-ide.org/docs/architecture/) as the main application | Provides a workspace, editor and [debug views](https://github.com/eclipse-theia/theia/tree/master/packages/debug) together. | Even in browser-only mode, Duccs would have to move its channels, chat and pages into that workspace or keep two layout systems in sync. Its standard backend would also add a Node.js runtime. |
| [Code OSS](https://github.com/microsoft/vscode) with chat in a [webview](https://code.visualstudio.com/api/extension-guides/webview) | Provides mature editing, debugging and extension support. | A webview puts chat behind a separate document and message bridge. A deeper integration would require maintaining a custom editor distribution and porting the room lifecycle. |
| [Monaco](https://github.com/microsoft/monaco-editor) with [VS Code services](https://github.com/CodinGame/monaco-vscode-api) | Reuses editor behavior and some extension services while keeping the Duccs shell. | Replaces the current buffer, history and selection integration. We would still need to share each window’s workers and the later native sessions with ducks. |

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
| Start with local tools managed by Duccs | Gives the fastest route to real project builds, native source stepping and heap collection. | A new user may need a compiler, SDK, debugger and profiler before trying the workflow. Keep this route for phase 2, where its fidelity matters. |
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
| Give each duck its own language server and debugger | Isolates requests with little coordination. | Each server indexes again. Two debuggers cannot be assumed to observe the same process at the same stop. Sharing the developer’s session preserves the meaning of “this value.” |
| Store a line number, search for the quoted word, or write a source comment | Easy to implement and easy to find in simple files. | Insertions move lines, repeated words make search ambiguous, and source comments change the project. A mapped range and one chat thread meet all three checks. |
| Treat process memory as the heap report | Shows bytes immediately at a breakpoint. | Bytes alone do not establish which call allocated them, when they were freed or how high usage peaked. A collector can supply that evidence, at the cost of an instrumented run. |

### Who owns a capability’s settings

| Alternative | Benefit | Why it was rejected |
| --- | --- | --- |
| One shared configuration for all ducks | Update one place. | Changing a tutor’s preferences could also change a reviewer’s tools or page titles. |
| Named configurations referenced by ducks | Reuse a setup across several ducks. | Shared edits need impact previews, copying and deletion rules. The user chose independent settings for each duck. |
| Add fields to the duck editor for each module | Keeps all controls visible in one known place. | It repeats the page-name problem. Every new module would require changes to the host. |

Independent grants can drift apart. Show each duck’s effective settings and offer an explicit
reset to the module’s defaults. Keep that reset local to the selected duck.

## Detailed Implementation Plan

**First working example.** In the current Files editor, open a two-file C++ example, move Chat
beside it and edit a field without saving. Ask a duck about the second occurrence of that field.
The duck should retrieve the correct type, open a thread there and explain a local value when
the developer pauses a debug run. Prove this with the packaged app before expanding the matrix.

**Two release decisions.** Fetch and verify tool packages at build time. First use reads only
the installed assets. For debugging, try the existing browser LLDB and WAMR integration before
any checkpoint experiment. Release actions individually as the real-project tests pass.

### Target Files to Create/Modify

Paths start at the repository root. A file appears once, under the change that owns it. The
tables cover source, configuration, test inputs and documentation. No source file needs deletion.
Remove replaced code in its owner. Generated bundles, local caches and screenshots are outputs.

Start the package build and debugger proof alongside the SDK work. Use the contracts to connect
the dock, room operations and plugin. Write each fixture with the feature it checks. Keep the
native work in the last group out of phase 1.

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

Install JS dependencies with [Bun’s frozen lockfile mode](https://bun.sh/docs/pm/cli/install).
`bun run build:web` runs sync, builds the plugin view and workers and verifies the selected
packages. Promote a complete verified directory in one operation. Keep the previous output on
failure. At runtime a worker loads the needed bytes from the Duccs origin. The download URLs
and build credentials stay out of the runtime index. Reject undeclared archives and links
outside staging. If the build is offline and a package is missing, name the missing asset and
stop the build. A running installation never tries to repair itself by fetching a replacement.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `package.json` | Expose toolchain and browser test commands. Make both release builds prepare web assets. Keep dev startup local-only. |
| Modify | `bun.lock` | Lock the new workspace and exact JavaScript dependencies. Keep external binary receipts in their own manifest. |
| Create | `plugins/coding/toolchains.lock.json` | Pin producer revisions, dependency IDs, asset URLs, sizes, integrity values, supported profiles and redistribution notices. |
| Create | `plugins/coding/scripts/toolchains.ts` | Implement list, update, sync and verify. Reuse upstream manifests, reject unsafe archive paths and stage only declared assets. |
| Create | `plugins/coding/scripts/toolchains.test.ts` | Cover cache hits, interrupted fetches, damaged files, offline rebuilds, duplicate assets and rollback to a complete set. |
| Create | `plugins/coding/scripts/build.ts` | Build the trusted view and worker entries against the shared imports. Generate the local asset index and include upstream notices. |
| Create | `plugins/coding/src/browser/assets.ts` | Resolve only packaged paths, report missing versions and verify runtime support before constructing a worker. |
| Modify | `scripts/build-core.ts` | Check the web and plugin builds before replacing an existing bundle. Copy the verified output once and reject missing runtime files. |
| Modify | `plugins/web-host/src/server.ts` | Serve workers and Wasm with the right media types. Check browser socket origins, preserve separate page origins and test headers per profile. |
| Modify | `plugins/web-host/src/server.test.ts` | Verify app, page and preview isolation, rejected origins, plugin paths, worker responses and compatibility with existing socket clients. |
| Modify | `apps/web/vite.config.ts` | Match production’s plugin paths and permitted browser origin during development. Keep the existing WebSocket proxy. |

**Acceptance check**

Build once from an empty cache and again offline. Compare package digests. With external
network access blocked, start the packaged app with a fresh browser profile, open every shipped
language and run its first example. Capture requests and child processes. Fail for any external
asset request or newly spawned IDE service. The existing chat provider has a separate network
policy. Use a local test duck for this check.

#### 2. Extend the capability SDK in place

The SDK already has grants, tools, configuration schemas, prompts, view modules and operations.
Give each capability a stable ID, its public actions, field groups, optional editor key and panel
descriptions. A plugin can supply several capabilities. Panel placement belongs to the user.
A grant determines what a duck can do. Treat missing new fields as empty on older modules.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/contracts/src/duck.ts` | Declare module-owned settings and title rules. Accept absent legacy tabs, keep unreadable names, and store each duck’s values only in its grants. |
| Modify | `packages/contracts/src/view.ts` | Add optional settings, panel and editor contributions to `PluginViewModule`. Keep existing default tab renderers valid. |
| Modify | `packages/contracts/src/wire.ts` | Extend registration snapshots and add a typed private request event so views and ducks can share a session. |
| Modify | `packages/contracts/src/plugin.ts` | Let the plugin use the existing host services for scoped context, thread operations and application limits. |
| Modify | `packages/contracts/src/services.ts` | Define the narrow service methods, cancellation and turn lifetimes so a plugin needs no direct access to a database or socket. |
| Create | `packages/contracts/src/coding.ts` | Define source revisions, ranges, supported actions, job and stop identities, typed reads, report units and failure results once. |
| Modify | `packages/contracts/src/index.ts` | Export the added contracts from the existing browser-safe entry point. |
| Modify | `packages/core/src/plugins/registrations.ts` | Validate duplicate contribution IDs and missing view keys before publishing a module. Remove its contributions when it unloads. |
| Modify | `packages/core/src/plugins/host.ts` | Bind session services to the registering plugin and release pending requests and resources on replacement or unload. |
| Modify | `packages/core/src/core.ts` | Wire the services, publish views even without tab types and use the input returned by `duck.wake`. Propagate the source event through fan-out. |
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

**Acceptance check**

Install a test plugin with no tabs. Its settings must appear in both forms. Its panel must be
placeable without changing the host. Disabling that panel must leave a duck’s grants unchanged.

#### 3. Move existing page names without losing them

Use each grant’s own settings for page names. Canvas can name each renderer separately. HTML,
Markdown and Website each have a single default title. Record the producing capability when a
new page is created. Resolve an existing page by that ID or by a unique matching grant. Keep
explicit or pinned titles ahead of grant defaults. Let a module propose a title only when its
field is filled. Otherwise retain the page’s own title.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/contracts/src/surface.ts` | Add optional producer identity to surface input and stored versions. Keep the existing renderer schema usable by older plugins. |
| Modify | `packages/contracts/src/room.ts` | Retain the page producer on tab records. Give the local room one optional, versioned panel layout so it survives restarts. |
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
| Modify | `plugins/capabilities/src/canvas/write.ts` | Pass the actual producing grant into the existing surface writer. |
| Modify | `plugins/capabilities/src/html/index.ts` | Own the HTML page title and expose it through the registered configuration. |
| Modify | `plugins/capabilities/src/html/surface.ts` | Pass the actual producer through this shared writer so an HTML-shaped page retains its origin. |
| Modify | `plugins/capabilities/src/markdown/index.ts` | Register the Markdown title in its module’s schema. |
| Modify | `plugins/capabilities/src/website/config.ts` | Add an optional default page title alongside existing site settings. |
| Modify | `plugins/capabilities/src/website/index.ts` | Declare Website’s title rule without claiming every legacy HTML title. |
| Modify | `plugins/market/definitions/ducks/canvas.yaml` | Move “walkthrough” to the Canvas grant. |
| Modify | `plugins/market/definitions/ducks/cpp-tutor.yaml` | Move “exercise” to the existing JSON renderer grant without changing the tutor’s instructions. |
| Modify | `plugins/market/definitions/ducks/explainer.yaml` | Move “notes” to the Markdown grant. |
| Modify | `plugins/market/definitions/ducks/html.yaml` | Move “sketch” to the HTML grant. |
| Modify | `packages/contracts/test/duck.test.ts` | Accept old definitions, new grants and unknown modules without relaxing strict top-level validation. |
| Modify | `packages/core/src/ducks/ducks.test.ts` | Cover repeated migration, conflicting names, removal, reinstall, invalid values and rollback. |
| Modify | `packages/core/src/rooms/surfaces.test.ts` | Exercise two producers of the same type, pinned titles, explicit titles and historical versions. |
| Modify | `plugins/market/src/definitions/definitions.test.ts` | Load all four bundled definitions and legacy equivalents through the real importer. |

**Acceptance check**

Read old data without writing it. On explicit save, remove only names migrated without conflict.
Keep disputed or unknown values available for resolution. Apply the migration twice and compare
the results. Changing a global default must leave both existing ducks unchanged.

#### 4. Route questions to the window that owns the work

Register web-only `coding.connect`, `coding.capture`, `coding.answer`, `coding.cancel` and
`coding.changed` with `commands.define`. The first call negotiates supported actions and protocol
version. The last call announces an eligible change to the suggestion policy. Send a private
`plugin.request` event only after negotiation. The connection ID comes from the host. A message ID,
operation ID and turn ID have different lifetimes. Never use one as a substitute for another.

Use the room’s normal turn budget. Schedule independent projects under the app’s worker budget.
Serialize only edits to a single document and control commands for the same live session.
Coalesce identical reads only within the same access scope. Release pins when all subscribers
finish. Keep tool excerpts within `MAX_TOOL_OUTPUT_BYTES` and the existing edit and turn limits.
Return a specific reason for missing permission, unavailable target, stale revision or timeout.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/contracts/src/operation.ts` | Type scoped file operations, the one-use context on `message.post`, the private sender and a web-only `room.layout.set`. |
| Modify | `packages/contracts/src/hooks.ts` | Pass the validated origin through wake and settlement hooks so a module can contribute and release context. |
| Modify | `packages/contracts/src/tools.ts` | Give `ToolContext` a host-provided turn origin, granting capability ID and abort signal. Keep these out of model arguments. |
| Modify | `packages/contracts/src/limits.ts` | Use existing transfer and turn limits first. Define missing ceilings for concurrent requests, retained revisions, output and report size. |
| Modify | `packages/core/src/client/commands.ts` | Carry the scoped sender and execution policy through validation. Default existing commands to ordered execution. |
| Modify | `packages/core/src/client/connection.ts` | Keep authentication ordered. Dispatch independent reads, replies and cancellation under host limits. Abort open work on close. |
| Modify | `packages/core/src/operations/rooms.ts` | Register layout saves. Claim context before message append, bind it to the result and release it on failure or after dependent turns finish. |
| Modify | `packages/core/src/operations/workspace.ts` | Derive the watched paths from the requested channel. Preserve the existing policy for older callers without a channel. |
| Modify | `packages/core/src/rooms/watch.ts` | Expose one room’s compiled rules to file operations and plugin services, reusing the existing path validator. |
| Modify | `packages/core/src/ducks/input.ts` | Suppress the competing saved copy when a granted turn has the selected revision. Preserve blind mode and ordinary watched-file behavior. |
| Modify | `packages/core/src/ducks/parts.ts` | Carry the originating event on the existing `TurnRef` so interleaved requests remain distinct. |
| Modify | `packages/core/src/ducks/session.ts` | Bind the origin to both model and driver runs, including retries. Clear it on every exit, including silent turns. |
| Modify | `packages/core/src/ducks/ports.ts` | Use the existing turn queue for suggestions and carry their origin. Keep unrelated routines and delegated calls isolated. |
| Modify | `packages/core/src/ducks/tool-pipeline.ts` | Pass the source grant and origin to both call paths. Recheck access before delivery. Expire live requests on replay. |
| Modify | `packages/client/src/socket.ts` | Expose the existing operation client through the web link and propagate an abort to the matching remote request. |
| Modify | `apps/web/src/connection/use-core.ts` | Expose `invoke` to trusted views. Route private events to their subscribers without entering the chat stream or snapshot. |
| Modify | `apps/web/src/connection/mock.ts` | Implement the same handshake and cancellation for fixtures so tests exercise the real client paths. |
| Modify | `apps/web/src/connection/fixture.ts` | Include deterministic grants, plugin registrations and two windows with different revisions for repeatable integration tests. |
| Modify | `apps/web/src/connection/socket.test.ts` | Check compatible older peers, dropped connections, cancellation and late replies. |
| Modify | `packages/core/src/client/connection.test.ts` | Hold a chat post open, answer a tool request on that connection and verify the turn completes under load. |
| Modify | `packages/core/src/client/commands.test.ts` | Refuse requests from unapproved surfaces and validate result limits before delivery. |
| Modify | `packages/core/src/files.test.ts` | Apply the same canonical path, symlink, expected-content and size checks under a channel’s own watch list. |
| Modify | `packages/core/src/ducks/input.test.ts` | Put different values on disk and in a selection. Check the prompt and blind-mode behavior. |
| Modify | `packages/core/src/ducks/tool-pipeline.test.ts` | Run the same grant and origin checks with a model call, a driver call and an interrupted turn. |
| Modify | `packages/core/src/core.test.ts` | Check queued sends, revocation, fan-out, hook changes, ordinary messages and missing capabilities together. |

**Acceptance check**

While a duck answers, switch windows, revoke its grant, clear the room and reconnect in separate
runs. Each case must yield the original scoped answer or a visible failure. The wrong window must
never get a request. Test that another room’s files and links escaping a watched folder are denied.

#### 5. Refactor the current workspace around the existing panels

Use the room’s persisted metadata for layout. The current plugin state implementation stores
values in a process-local map. It loses them on restart. Save only deliberate moves, sizes and
collapse choices. Never persist a temporary narrow arrangement over the user’s wide layout.
Keep the active file and unsaved buffers private to the window.
Use the existing shared module build to expose CodeMirror to the plugin. Keep the same React
and CodeMirror instances for views. Bundle workers separately because the page’s import map
does not configure them.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/core/src/rooms/rooms.ts` | Merge a validated layout into the latest room under its existing identity. Reject stale layout revisions and preserve membership. |
| Modify | `apps/web/package.json` | Pin Dockview Core, CodeMirror’s LSP client and lint extension. Keep a single copy of the editor packages. |
| Modify | `apps/web/index.html` | Map the CodeMirror imports used by plugin views to the shared modules so extensions work on the existing editor. |
| Modify | `apps/web/src/shared.ts` | Share the same CodeMirror state, view, language, autocomplete, lint and LSP instances as the app through the existing import map. |
| Modify | `apps/web/src/App.tsx` | Supply the current conversation, Files and Pages through registered slots. Remove duplicate tab-name serialization. Keep the draft until send succeeds. |
| Modify | `apps/web/src/ChatDock.tsx` | Replace manual sizing with Dockview and stable containers. Support drag, keyboard moves, resize, collapse to icons and reset. |
| Modify | `apps/web/src/Pages.tsx` | Open the same directory entries in the assigned panel. Retain live updates, version badges, rename and pinning. |
| Modify | `apps/web/src/workspace.css` | Replace obsolete splitter rules and consolidate tabs, popovers and controls under the shared font tokens. Keep the tree drawer and compact tool groups. |
| Modify | `apps/web/src/files/FileEditor.tsx` | Keep the mounted editor. Bind registered actions and decorations to it. Pass the exact range to Ask in chat and keep the tree icon available. |
| Modify | `apps/web/src/files/code.ts` | Add replaceable CodeMirror extensions to the current state builder, preserving history, language mode, read-only previews and word completion. |
| Modify | `apps/web/src/files/use-files.ts` | Carry room, file identity and revision through open, create, save and refresh. Preserve the existing expected-content check and compare simultaneous edits. |
| Modify | `packages/ui/src/theme.ts` | Make the mock’s type scale, system UI font, Liberation Mono and dock colors available from the shared theme. |
| Modify | `packages/ui/src/shell/RoomHeader.tsx` | Extend the existing `PanelToggle` to show the dock edge and expose the same icon, tooltip and expanded state everywhere. |
| Modify | `packages/ui/src/shell/Sidebar.tsx` | Preserve a focusable icon list for collapsed navigation. Keep names available to assistive technology. |
| Modify | `packages/ui/src/shell/Composer.tsx` | Display the removable context chip, pinned range, unsaved status and retry option in the current composer. |
| Modify | `apps/web/src/App.test.tsx` | Keep a reference to the chat log, composer, editor and directory across moves. Test switching rooms, failed sends and live page updates. |
| Create | `apps/web/src/ChatDock.test.tsx` | Restore after restart, reset a damaged layout, remove a plugin and exercise keyboard moves at both widths. |
| Create | `apps/web/src/files/use-files.test.ts` | Check concurrent disk edits, renamed or deleted files, overlapping paths, stale saves, truncation and undo. |
| Modify | `packages/ui/src/shell/Sidebar.test.tsx` | Check icon-only navigation, accessible labels and focus restoration when expanded. |

**Acceptance check**

Start in Files with chat on the right. Move chat left and then below, collapse the two side
panels, restore them and reopen a page a duck just created. Assert one conversation, one
composer and the same editor state. Compare the visible controls with the reference screens.

#### 6. Connect the coding plugin to the existing application

Register separate grants for context, language queries, build evidence, comments, debugging,
memory and heap reports. A new duck starts with none of these grants. Each module owns its schema,
action descriptions, defaults, tools and query validation. The plugin’s browser entry supplies
their views. Use the same typed read on a panel click and on an authorized duck request.

The browser exposes results only for an attached project. Context sharing is visible by default
when asking about a file. Removing the chip stops this transfer. It leaves explicitly quoted
text and any separately granted workspace access unchanged. Proactive suggestions start off.
A blind duck receives no implicit editor context. Keep evaluation, writes and process control
out of observation grants.

| Action | File | Change and reason |
| --- | --- | --- |
| Create | `plugins/coding/package.json` | Declare a workspace plugin with pinned browser, protocol and report dependencies. Separate its browser build from native dependencies. |
| Create | `plugins/coding/plugin.json` | Declare the entry’s version, minimum compatible Duccs version and prebuilt view path. |
| Create | `plugins/coding/tsconfig.json` | Use the repo’s strict TypeScript settings and isolate worker globals from the app. |
| Create | `plugins/coding/src/index.ts` | Register the module contributions and private operations explicitly. Inject readers and cancellation into tools and tear them down on unload. |
| Create | `plugins/coding/src/view.tsx` | Wire the existing editor and composer to the registered contributions. Assemble the panels from shared UI components. |
| Create | `plugins/coding/src/views/Problems.tsx` | Show live diagnostics and build results in separate lists. Open the relevant revision and link a failure to bounded Output. |
| Create | `plugins/coding/src/views/Debug.tsx` | Render stack, frames, stops, breakpoints, variables and watches from advertised actions, separate from the existing agent inspector. |
| Create | `plugins/coding/src/views/Memory.tsx` | Page through the selected reference and mark unreadable gaps, stop changes and historical captures. |
| Create | `plugins/coding/src/views/Heap.tsx` | Show the report’s workload, units, allocation stacks, timeline where present and known blind spots. |
| Create | `plugins/coding/src/context.ts` | Own the context grant, one-use captures, expiry, access checks and pending requests by connection, room and turn. |
| Create | `plugins/coding/src/suggestions.ts` | Let the developer opt a duck into one suggestion per new cause and location. Clear it on recovery and respect the room’s turn budget. |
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

#### 7. Attach discussion to code without writing to the file

Use `coding.review` for validated range actions. The existing message log is the source of
truth. Append one root for each independent comment. Replies and changes to resolution or
attachment use that root’s `threadRoot`. Filter events in log order and use the last valid
attachment. A stale edit must prompt the user to refresh or choose a new range.

| Action | File | Change and reason |
| --- | --- | --- |
| Modify | `packages/contracts/src/message.ts` | Allow a typed range or review action on a message. Keep older messages and ordinary file references unchanged. |
| Modify | `packages/contracts/test/message.test.ts` | Round-trip start, reply, resolve, reopen and reattach. Reject malformed ranges. |
| Modify | `packages/core/src/rooms/log.ts` | Expose a narrow append path with an expected root version. Use the existing per-room ordering, segment writes and unread tracking. |
| Modify | `packages/core/src/rooms/log.test.ts` | Test competing replies, repeated actions, a cleared log, segment boundaries and restart. |
| Create | `plugins/coding/src/review.ts` | Declare the review grant. Validate the author, room, file and revision, then append through the thread service. Use the call ID to avoid duplicate roots. |
| Create | `plugins/coding/src/anchors.ts` | Decorate the existing CodeMirror view, map UTF-16 ranges through edits and reattach only on a unique match after reload or rename. |
| Create | `plugins/coding/src/review.test.ts` | Assert that two comments from one turn get two roots and that no path through this grant can save source. |
| Create | `plugins/coding/src/anchors.test.ts` | Check the second identical word, emoji, tabs, CRLF, undo, deletion, replacement and ambiguous external edits. |
| Modify | `packages/ui/src/shell/Message.tsx` | Expose the source location and current attachment state on a message using the existing thread action. |
| Modify | `packages/ui/src/shell/ThreadPanel.tsx` | Show resolve, reopen and reattach controls for an anchored root. Keep the regular reply field and thread behavior. |
| Create | `packages/ui/src/shell/ThreadPanel.test.tsx` | Open from chat and from the editor margin. Check that both show the same replies after a reload. |

**Acceptance check**

Mark initiators from the server’s user or tool context. Keep a small target fingerprint
and offsets in the log. Text in a comment remains visible to the channel. Compare the file’s
contents and modification time before and after a full review cycle.

#### 8. Prove language intelligence and builds one language at a time

Start with a single project window and one C++ header. After it passes, run the C, Zig and Rust
cases independently. Start tools only for the selected language and target. A project can support
editing and navigation while compilation is unavailable. Report those results separately.

| Action | File | Change and reason |
| --- | --- | --- |
| Create | `plugins/coding/src/language.ts` | Declare language queries and bind the existing LSP client to the worker. Check server features, position encoding and document versions. |
| Create | `plugins/coding/src/builds.ts` | Own the build evidence grant and record immutable inputs, diagnostics, output, target and tool identity. Generate links to the matching version. |
| Create | `plugins/coding/src/browser/project.ts` | Mirror only selected, watched text and packaged headers. Map safe relative paths to source IDs and overlay edits before sending changes. |
| Create | `plugins/coding/src/browser/language.worker.ts` | Start the selected language server, handle initialize, open, change, close and shutdown, and request a full revision after a gap. |
| Create | `plugins/coding/src/browser/build.worker.ts` | Compile and link an immutable snapshot. Keep compiler output and artifacts scoped to its job and discard cancelled results. |
| Create | `plugins/coding/src/browser/clang.ts` | Use the Clang, LLD and clangd set matching the debugger assets. Share flags and headers across C and C++. Use YoWASP as a comparison during testing. |
| Create | `plugins/coding/src/browser/zig.ts` | Pair Zig and ZLS by version. Verify sibling imports and check whether the emitted debug artifact loads in WAMR. |
| Create | `plugins/coding/src/browser/rust.ts` | Test the supported rustc debug build and a browser analyzer against identical files. Detect unsupported crates, macros and mismatched versions. |
| Create | `plugins/coding/src/language.test.ts` | Test completion, definition, references, overlapping unsaved files, cancellation, stale diagnostics and applying additional edits with one undo. |
| Create | `plugins/coding/src/builds.test.ts` | Compare compiler and editor versions, invalid include paths, changed inputs, missing libraries and non-runnable output. |
| Create | `plugins/coding/src/browser/project.test.ts` | Deny cross-room files and escaped paths. Confirm virtual writes cannot modify a real file or read credentials. |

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

1. **Run** starts a fresh instance in the browser’s Wasm engine. **Debug** compiles a separate,
   unoptimized WASI Preview 1 artifact with embedded DWARF source and variable information.
   It starts a new single-threaded WebAssembly Micro Runtime (WAMR) instance. Never claim to have
   attached to a previous run.
2. Prefer the private-memory worker profile where the browser supports WebAssembly JavaScript
   Promise Integration (JSPI). Verify the exact package and host combination. Enable a shared
   memory profile only after isolation and Pages tests pass. Start with one active debug session
   per window. Ask before replacing a live session.
3. Fit the LLDB worker’s Debug Adapter Protocol (DAP) client to the existing stop and value types.
   Apply breakpoints by file before allowing the program to run. Query scopes lazily, check watches
   and byte reads separately, and end a failing session with its error. A trace cannot satisfy a
   source-debugging test. Test optional checkpoints only for a remaining gap.
4. Test C and C++ first, then self-contained Rust and Zig separately. Upstream’s documented
   release tests cover a narrower set of targets than its language list. Verify each toolchain
   against Duccs’s own project fixtures before exposing its controls.

Keep profiling separate from debugging. Read [wasm-memprof’s pprof output](https://github.com/kateinoigakukun/wasm-memprof)
with the [browser-compatible decoder](https://github.com/DataDog/pprof-format). Inspect saved
reports locally. Return only requested evidence to a duck.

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

Keep the project fixtures small enough to inspect by hand. Each has an expected result, one
fault, a nested call and a known local at a marked source line. Test on an ordinary browser
installation with no native IDE tools before testing phase 2. Record tool versions and pass,
fail or unavailable for each language and action in the support matrix.

| Action | File | Change and reason |
| --- | --- | --- |
| Create | `plugins/coding/fixtures/c/main.c` | Exercise includes, a named function, a known byte sequence and a controlled fault. |
| Create | `plugins/coding/fixtures/c/values.h` | Supply the declaration used by completion and cross-file navigation. |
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
| Modify | `packages/app/src/e2e.test.ts` | Run registered operations with a deterministic duck. Verify window, grant, room, source, build, stop and report identities. |
| Create | `packages/app/scripts/drive-coding.ts` | Drive the four projects in dev Chrome with agent-browser against the running app. Capture the rendered screens and metrics using a local test duck. |
| Modify | `README.md` | Explain installation, the offline launch path and the boundary between the two phases. |
| Modify | `docs/plugin-authoring.md` | Document module-owned settings, panel registration without a tab, private operations and teardown. |
| Modify | `docs/duck-files.md` | Explain independent grants, legacy page titles and a safe round-trip through an older definition. |
| Create | `docs/coding.md` | Publish the tested support matrix, build commands, package update procedure, sharing rules, error recovery and native prerequisites. |

**Acceptance check**

Run the checks below against each proposed release. Keep temporary images and timings outside
the source tree. Associate each reported pass with the packaged build and exact tool versions.

#### 11. Add native providers in phase 2

Keep these integrations outside the first release. Add an explicit, per-project native target
inside the existing plugin on Linux and macOS. Use the same panels, queries and stop identities.
Only a developer can choose a target, enable local tools, launch, pause or evaluate. Launch the
selected build with an argument list. Keep project launch choices out of duck settings.

Use [LLDB’s adapter](https://lldb.llvm.org/use/lldbdap.html) and the
[standard protocol types](https://github.com/microsoft/vscode-debugadapter-node/tree/main/protocol).
Test the [standalone DAP client](https://www.npmjs.com/package/%40hy-sde-org/dsh-dap)
against Bun, Duccs process ownership and both operating systems before adopting it. Require
cancellation, controlled launch arguments and complete teardown. Keep its agent integration,
arbitrary protocol commands and memory writes outside the exposed operations.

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
| Build and test | Run `bun install --frozen-lockfile`, `bun run build:web`, `bun run typecheck`, `bun run check:operations` and `bun test`. Build the packaged core with `bun scripts/build-core.ts` using an isolated output directory. Check both the web build and the packaged plugin assets. |
| Existing app | Confirm that the running Duccs instance serves the new app bundle, plugin view and worker files by comparing their content hashes to the build. Use that instance for visual review. Use an isolated data folder for destructive fixtures. |
| Browser tools | Run the four projects with `bun run check:coding:web`. For each action record the browser, OS, language, package versions, target and actual result. Run once with no tools in the host path. A colored keyword, word suggestion, saved trace or mock reply cannot pass a semantic or runtime test. |
| Sharing and load | Use two authenticated windows with different unsaved text and a third without permission. Queue 100 duck requests across rooms. Check that independent rooms progress, the configured limits hold, edits stay ordered and cancellation of one request leaves other readers intact. |
| Resource use | Measure installed and transferred bytes by language, cold and warm time to first completion, build, first breakpoint and cancellation. Profile peak worker memory and input latency during a build. Repeat open, debug, stop and close ten times. Require no surviving run workers, pending requests or pinned contexts after cleanup. |
| Failure and recovery | Corrupt an asset in a test build, remove a plugin, deny a required browser feature, revoke a grant and restart Duccs. Each action must explain the affected feature while leaving unrelated work available. Restore the previous verified package set as a unit. Keep existing grants, page titles and log history readable. |
| Phase 2 | Repeat native debugging and collector tests on Linux and macOS. Compare stack frames and byte sequences with LLDB, and each report with its own collector. Reject native process creation before project consent. |

### Visual and interaction checks

Use agent-browser with dev Chrome. Capture the running app and compare it side by side with the
original references after each panel or typography change. Inspect the images at their actual
size. Have a second reviewer check the same screenshots and flag any drift before accepting them.

| Size | Reference screens | Inspect |
| --- | --- | --- |
| 1440 × 900 | [Editor](.agents/plans/editor-mocks/code.png), [Capabilities](.agents/plans/editor-mocks/modules.png), [Memory](.agents/plans/editor-mocks/memory.png), [Heap](.agents/plans/editor-mocks/heap.png) | A single header and conversation. Match the reference type scale, tab baselines, roster menu, spacing, focus and selected states. Use system UI text and Liberation Mono for code. No default browser serif controls. |
| 720 × 820 | [Half screen](.agents/plans/editor-mocks/half.png), [Pages](.agents/plans/editor-mocks/pages.png), [Debug](.agents/plans/editor-mocks/debug.png) | Type and send with code visible. Collapse and restore the sidebar, tree and chat by icon. Verify the composer, stack, page directory and duck-created pages are reachable without page-wide horizontal scrolling. |
| 390 × 844 | Basic usability check | Open Files, switch to Chat, send a draft and return without losing edits. Keep half-screen usability the priority. |

Compare the same room before and after a move. Check computed font family, size, weight and line
height on the tabs, roster, popover, context chip and controls. Check keyboard focus, scroll,
selection, undo history, unread counts, draft, thread and active stop. The newer icon-collapse
requirement takes precedence wherever a mock hides a panel completely.

*Drafted with EGM*

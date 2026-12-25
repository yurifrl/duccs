# Browser coding and debugging in Duccs

**Keep the existing Files editor, Chat and Pages.** The [current design](../docs/designs/agent-coding.md) uses CodeMirror and runs new tools in the browser first. The [browser support matrix](#browser-support-matrix) summarizes four measured examples and their limitations. The earlier native workbench proposal below is historical. Native providers are planned for a later phase on Linux and macOS.

## Original proposal for a native workbench

The existing [build script](../scripts/build-core.ts) compiles a Bun core sidecar and ships plugins and web assets alongside it. The [child process](../packages/app/src/child.ts) reports a port and token. The [web host](../plugins/web-host/src/server.ts) already has an authenticated loopback app and a separate origin for pages. The proposed integration belongs on the trusted app side. Treat generated pages as untrusted content with no access to editor or process controls.

Test **one Duccs installation with managed companion processes**. Ship the browser assets and a pinned workspace runtime alongside the core. Launch the runtime on demand for an authorized project root, authenticate both HTTP and WebSocket sessions, validate origins, and terminate idle children after work is saved or explicitly abandoned. Keep credentials out of URLs, generated content and agent messages. Use the actual checkout on the same machine. Avoid synchronizing a second browser filesystem with the native one.

The first packaging test should start from a clean machine without global Node, editor extensions or a compiler on PATH. Check whether the IDE opens, whether a packaged language server can start, and which missing prerequisites the UI identifies. Test a complete self-contained C fixture separately from an existing project that requires its own SDK. Discover compatible project toolchains first. Consider versioned, optional platform packs for distributable components and disclose any remaining system prerequisites. Review runtime, native libraries, extension and compiler redistribution terms individually. Measure installation size, startup, idle memory, indexing cost, update size and cleanup. **A single download is a plausible goal. A single executable containing every compiler, SDK and debugger is unverified.** In particular, compiling the Duccs core with Bun does not establish compatibility with Theia’s Node backend or native modules.

If zero native helpers becomes mandatory, use [Theia’s browser-only target](https://theia-ide.org/docs/architecture/). [Directory access](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker) depends on browser support and a user gesture. [Origin-private storage](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system) lives outside the normal project tree. Promising experiments include a [clangd worker prototype](https://github.com/TypeFox/monaco-languageclient), [Wasm Clang](https://github.com/binji/wasm-clang), [Zig and ZLS in the browser](https://github.com/zigtools/playground) and [Rubrc for Rust](https://github.com/oligamiq/rubrc). Test those against real dependencies, build scripts, threading, storage quotas and memory limits before advertising support. Threaded Wasm can require [cross-origin isolation](https://emscripten.org/docs/porting/pthreads.html), which warrants a compatibility test with existing page embeds. [Chrome’s C/C++ Wasm debugging workflow](https://developer.chrome.com/docs/devtools/wasm) uses DWARF and a DevTools extension. That workflow gives a developer a debugger in DevTools but establishes no ordinary page API for agents to inspect native processes.

### Let one workbench own every movable pane

| Candidate | What Duccs can reuse | Cost that decides the choice |
|---|---|---|
| [Eclipse Theia](https://theia-ide.org/docs/authoring_extensions/) | Shell, widgets, Monaco, extension framework, tasks and debug services | Package its backend and verify selected API support. [Some VS Code APIs are stubbed](https://theia-ide.org/docs/user_install_vscode_extensions/). |
| [Code OSS](https://code.visualstudio.com/docs/supporting/faq) with a [Duccs webview view](https://code.visualstudio.com/api/extension-guides/webview) | Full workbench and VS Code extension model | Maintain distribution upgrades, authentication and webview messaging. Microsoft’s Marketplace and extension rights need separate scrutiny. |
| [Monaco](https://github.com/microsoft/monaco-editor#concepts) with [CodinGame services](https://github.com/CodinGame/monaco-vscode-api), [TypeFox](https://github.com/TypeFox/monaco-languageclient) and [Dockview](https://dockview.dev/docs/overview/licence/) | Bespoke Duccs layout, editor models, selected VS Code services, language clients and docking | More debugger integration and version coordination. Standalone Monaco lacks a general extension host. Dockview lists keyboard docking in its paid tier. |
| [CodeMirror 6](https://github.com/codemirror/view/blob/main/src/decoration.ts) with its [LSP client](https://github.com/codemirror/lsp-client) | Fine-grained inline marks, range mapping and editor interaction | Duccs would assemble most of the surrounding IDE. Attractive for a small annotation surface, expensive for this brief. |

Start with a dedicated coding page. Register chat through Theia’s [widget factory](https://github.com/eclipse-theia/theia/blob/master/packages/core/src/browser/widget-manager.ts) and [view contribution](https://github.com/eclipse-theia/theia/blob/master/packages/core/src/browser/shell/view-contribution.ts). Mount the existing conversation through an injected renderer with a room identifier. Duccs owns login, conversation state and delivery. Theia owns splitting, moving, resizing and restoring the views inside that page. Persist workspace-specific placement by user and stable view identifiers. Keep draft text, undo, room history and debugger handles outside layout data. Provide keyboard move commands and a reset action. Switching between a large editor and a large chat should only rearrange panes.

Prefer a Code OSS trial if Theia fails on public APIs for anchored comments, selected frames or shared editor state. Compare the same task and enforce the same installation constraints. A custom dock makes sense if the eventual product requires Duccs to own every panel across every page. Avoid nesting dock managers or maintaining two implementations of chat. Check [Theia licensing](https://github.com/eclipse-theia/theia#license) and each proposed Open VSX or VSIX artifact before freezing a distribution.

### Three language providers cover four languages

| Project | Editor and linting | Build and debug inputs |
|---|---|---|
| C and C++ | [clangd](https://clangd.llvm.org/features) for completion, references, hover, fixes and selected clang-tidy checks. Keep full project checks available. | Obtain [real compile commands](https://clangd.llvm.org/design/compile-commands) for macros, includes, dialect and target. [CMake export](https://cmake.org/cmake/help/latest/variable/CMAKE_EXPORT_COMPILE_COMMANDS.html) depends on the generator. Show degraded accuracy when flags are missing. |
| Rust | [rust-analyzer](https://rust-analyzer.github.io/book/features.html) with completion edits and autoimports. Offer [Clippy](https://doc.rust-lang.org/clippy/usage.html) separately from fast checks. | Parse [Cargo JSON](https://doc.rust-lang.org/cargo/reference/external-tools.html) for diagnostics and executable artifacts. Respect workspace targets, features and profiles. Gate [build scripts](https://doc.rust-lang.org/cargo/reference/build-scripts.html) and [macro execution](https://rust-analyzer.github.io/book/configuration.html) on project trust. |
| Zig | [ZLS](https://github.com/zigtools/zls) with a [compatible Zig version](https://zigtools.org/zls/install/). Keep [build-on-save diagnostics](https://zigtools.org/zls/guides/build-on-save/) distinguishable from live analysis. | Use the project’s [build graph](https://ziglang.org/learn/build-system/). A successful check step can leave no runnable binary. Build logic itself can execute code. |

The IDE should own each compatible language session. A hundred ducks reading diagnostics should reuse the permitted result. Keep divergent unsaved views separate and order changes within each document. Run independent queries concurrently under application limits, merge identical reads and cancel obsolete requests. Record target, source revision, build result, executable and tool versions together. If the running binary predates a dirty edit, show that difference and offer the exact built source or an explicit save and rebuild.

### Stepping, bytes and allocation history need different evidence

Start with LLVM’s [lldb-dap](https://lldb.llvm.org/use/lldbdap.html). Verify a line breakpoint and a function breakpoint, step in, step over, step out, choose a call target, pause, continue and inspect threads, frames, scopes, locals, watches and disassembly. Distinguish pending breakpoints from verified ones. Enable conditional breakpoints, logpoints, data breakpoints and memory reads only when the installed adapter and target support them. LLVM currently lists reverse stepping as unsupported. Compare [CodeLLDB](https://github.com/vadimcn/codelldb) for Rust and C++ collection displays and [GDB’s DAP interpreter](https://sourceware.org/gdb/current/onlinedocs/gdb.html/Interpreters.html) where projects depend on GDB. Verify Rust enums, Zig slices and error unions, optimized-out variables and symbol mapping on actual targets before claiming language parity.

The [Debug Adapter Protocol](https://microsoft.github.io/debug-adapter-protocol/overview) gives the workbench a shared session. Bind agent reads to its session, stop generation, thread and selected frame. Fetch variables lazily. Invalidate handles and outstanding reads on resume. Open a 256-byte hex and ASCII view from an adapter-provided memory reference and preserve unreadable gaps according to the [protocol schema](https://github.com/microsoft/debug-adapter-protocol/blob/main/debugAdapterProtocol.json). Let multiple authorized observers inspect one stop while one controller owns execution. Expression evaluation can run code. Separate it from permission to see existing values.

| Question | First integration | Interpret the result carefully |
|---|---|---|
| Which call sites allocate most? | Import [DHAT JSON](https://valgrind.org/docs/manual/dh-manual.html) and link to its browser viewer. | Total allocated bytes, bytes live at peak and retained bytes at exit are different quantities. |
| When did usage grow? | [Heaptrack](https://github.com/KDE/heaptrack) on Linux or [Massif snapshots](https://valgrind.org/docs/manual/ms-manual.html). | Preserve build, workload, run ID, collector version, symbol coverage and allocation stacks. A separate run cannot describe the current stop. |
| Is there a leak or invalid access? | [Memcheck](https://valgrind.org/docs/manual/mc-manual.html) with [XML output](https://valgrind.org/docs/manual/manual-core.html), and an opt-in [AddressSanitizer](https://clang.llvm.org/docs/AddressSanitizer.html) build. | Reachable allocations and definitely lost blocks require different explanations. |
| What about other platforms? | Initially hand off to [Instruments](https://developer.apple.com/videos/play/wwdc2024/10173/) on macOS and [WPR snapshots](https://learn.microsoft.com/en-us/windows-hardware/test/wpt/record-heap-snapshot) on Windows. | Validate exports per platform. [Windows tracing](https://learn.microsoft.com/en-us/windows-hardware/test/wpt/recording-for-heap-analysis) can change persistent system settings. |

Start with read-only imports of known profiles. Parse bounded files with external XML resources disabled and let agents request ranked summaries and individual stacks. Label allocator coverage explicitly. A custom arena can hide every suballocation behind one backing allocation. Rust offers [opt-in allocator instrumentation](https://docs.rs/dhat/latest/dhat/), while [Zig test leak checks](https://ziglang.org/documentation/0.15.2/#Report-Memory-Leaks) depend on which allocator the code used. Never silently replace the project allocator. A portable live object graph for arbitrary native heaps remains unverified.

### The capability SDK already has a foundation

[Capability](../packages/contracts/src/duck.ts) already owns a configuration schema, tools, prompt section and tab types. [PluginRegistrations](../packages/contracts/src/plugin.ts) provides registration, and [ToolContext](../packages/contracts/src/tools.ts) carries the grant configuration through the [tool pipeline](../packages/core/src/ducks/tool-pipeline.ts). The leak is concrete. [DuckSheet](../packages/ui/src/shell/DuckSheet.tsx) uses a generic schema form yet also maintains a separate tab-name editor. [App](../apps/web/src/App.tsx) translates that draft into the duck’s tab names and [core](../packages/core/src/core.ts) reads them through `tabNameOf`. The [canvas module](../plugins/capabilities/src/canvas/index.ts) already declares which views it contributes. Extend the existing contracts so the module can own naming and settings alongside those declarations. Migrate legacy names once, preserve explicit labels and flag ambiguous ownership. Test that an unrelated capability can contribute a configurable view without editing the duck sheet or app.

Keep three decisions separate. A module declares available tools and views. A grant states what this duck can do in this workspace. A user’s layout records where the views sit. Publishing a panel should never silently grant access to its data. Reuse the existing schema form for common fields and add a registered renderer only where the schema cannot express the interaction. Assemble narrow editor-context, language-query, discussion, debug-inspection, execution-control and profiling contributions through injected contracts. Keep raw process commands, arbitrary protocol packets and unrestricted file access out of the agent interface. Check effective access across existing shell and workspace grants too.

For a question like “why is this length zero?”, retain the last active code selection when chat takes focus. Show removable context chips and freeze the workspace, file URI, dirty revision, selection, diagnostics and optional stop at send time. The [editor API](https://code.visualstudio.com/api/references/vscode-api) exposes selection, diagnostics and active stack events. A [language-server open event](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/textDocument/didOpen.md) alone cannot tell which file the user is reading. Retrieve authorized unsaved text, hover, references, lint reports, build output and frame values on demand. Preserve negotiated [position encoding](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/types/position.md) and label [unversioned diagnostics](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/language/publishDiagnostics.md). Offer opt-in suggestions on a new failure with deduplication and no self-triggered replies.

Store one conversation thread with a versioned source anchor. Render it through the [comment API](https://code.visualstudio.com/api/references/vscode-api#CommentController) plus a word-range decoration. Carry the range through edits, follow verified renames and use bounded surrounding text to recover a unique match after reload. Mark deleted or ambiguous matches outdated. Resolve and reopen from chat or editor. Review proposed changes separately as revision-checked diffs. A comment alone must leave the file byte-for-byte unchanged.

### Test proposed by the original research

The decisive experiment is a single interaction across all these boundaries. Select a repeated identifier in an unsaved buffer, ask a duck about it, move chat, receive an anchored reply, then step into the corresponding function in a previously built binary. The duck should explain which version each observation describes. Resume while its variable request is outstanding and revoke its access. A stale response must never be attached to the next stop. Repeat with a missing toolchain and a limited allocator to check whether the interface tells the user exactly what evidence is missing.

The original comparison included no measured integration benchmark. It left the workbench choice open pending a real shared session, clean packaging and comparison with the current editor.

## Browser support matrix

On 24 December 2026, the browser compiled and ran small programs in all four languages using
local assets. Chrome ran the compilers, language workers, debugger and guests. Bun built and served
the test pages. No native compiler or debugger ran. No Duccs editor, installed package or duck
participated. “Observed” below refers only to the particular fixtures on this machine.

| Operation | Observed | Limit for Duccs |
| --- | --- | --- |
| [C17 and C++20](#browser-experiment) | Local-field completion, hover, definition, references and a versioned diagnostic. Both builds printed `43`. | A dependency edit left inconsistent answers until the worker restarted. [Vector completion](#standard-library-check) aborted clangd. |
| [Rust 2021](#rust-and-zig) | Single-file rustc, a missing-field compiler error, recursion and a source-located panic. | No verified Rust semantic provider or Cargo project. The source watch `row.len` killed the adapter. |
| [Zig](#rust-and-zig) | Sibling import, live cross-file ZLS answers, syntax hints and compiler errors. | Unversioned syntax diagnostics. Debug startup exceeded the proposed target. A successful exit paused as an exception. |
| LLDB and WAMR | In each language, verified line and function breakpoints, step in, over and out, locals, a child field, four memory bytes and a matched fault frame. | A value in one frame does not qualify arbitrary expressions, thread switching or live memory access. |
| [Heap](#heap-snapshots) | A C guest produced six pprof snapshots with named allocation sites. | Sparse sampling missed the entire small workload. No leak classification or continuous allocation history. |

**First integration.** Put the C++ local-header case through the existing Files view, its docked
Chat and a single authorized question. Block stale or failed capabilities individually. Preserve
Pages and ordinary editing even when every tool worker is unavailable. The
[acceptance checks](../docs/designs/agent-coding.md#10-write-the-project-fixtures-and-integration-tests)
identify the remaining tests.

## Browser experiment

The baseline project contains two files. The CodeMirror client asked clangd about two different
revisions. Clang and LLD compiled both, and separate LLDB and WAMR sessions used the exact
matching sources. Each language also had a third run for a breakpoint specified by function name.

**Decision.** Integrate this combination in Files first. Hold back semantic answers while a
changed dependency is being reloaded. Check a new worker against the exact overlaid inputs
before telling a developer or a duck that a type is current. Keep the broader tool and platform
tests in the [implementation plan](../docs/designs/agent-coding.md#detailed-implementation-plan).

### Reproducible fixture

All files use LF and a final newline. Keep these lines unchanged when comparing stops and
digests. The source is `main.cpp`.

```cpp
#include "record.hpp"
#include <stdio.h>
static unsigned increment(unsigned n) {
  return n + 1;
}
static unsigned measure(Record row) {
  unsigned earlier = row.len;
  unsigned local = row.len + 5;
  unsigned char bytes[4] = {0x44, 0x55, 0x43, 0x43};
  unsigned after = increment(local);
  return after + bytes[1] - 0x55 + earlier - 37;
}
int main() {
  Record row = {37};
  printf("%u\n", measure(row));
  return 0;
}
```

| Input | Original declaration | Unsaved replacement |
| --- | --- | --- |
| `record.hpp` | `struct Record { unsigned len; };` | `struct Record { unsigned short len; unsigned more; };` |
| `record.h` | `typedef struct Record { unsigned len; } Record;` | `typedef struct Record { unsigned short len; unsigned more; } Record;` |

For C17 rename `main.cpp` to `main.c` and change the include to `record.h`. Leave all other
lines intact. The question refers to the second `len`, at zero-based line 7, columns 23–26
with an exclusive end. The first occurs at line 6, columns 25–28. The second occurrence
uses LF offsets `[190,193)` in the C++ source.

### Results from the browser

| Operation | C++20 and C17 result |
| --- | --- |
| Completion and hover | Original `row.len` was `unsigned int`. After rebuilding the worker it was `unsigned short` and completion included `more` of type `unsigned int`. |
| Definition and references | Both uses and the declaration were located. C++ header columns changed from `[25,28)` to `[31,34)`. C changed from `[33,36)` to `[39,42)`. |
| Changing only the header | **Failed on the live worker in both languages.** References moved to the new header location while definition, completion and hover kept the old member type or position. |
| Attempts to refresh | The old result survived 1.25 seconds of waiting, a watched-file notification, an unrelated newline in the main file and closing and reopening it. A fresh worker initialized with both current files produced the correct results. |
| Diagnostics | Replacing the second `len` with `typo` produced a missing-member diagnostic on line 7 at `[23,27)` in version 3. |
| Plain and debug runs | All four source variants printed `43\n` and exited successfully. The regular run had empty stderr. The compiler emitted a separate DWARF module for each debug launch. |
| Verified breakpoint and frames | `measure` at line 10 above `main` at 15. Enter, step over and step out visited lines 3, 4 and 10. In separate runs a verified function breakpoint stopped in `increment` at line 4. |
| Locals, children and watch | `earlier = 37`, `local = 42` and `row.len = 37`. The replacement header added `row.more = 0`. The child’s type changed to `unsigned short`. A developer watch evaluated `row.len`. |
| Memory | The adapter provided a reference for `bytes`. A four-byte `readMemory` request returned `44 55 43 43`, the ASCII string `DUCC`. This establishes a stopped memory read only. |

A fresh C++ semantic batch took 2,958 ms and a restart with the new inputs took 1,802 ms.
The corresponding C times were 2,582 and 2,045 ms. Each interval starts before server creation
and ends after completion, hover, definition and references all returned. Each is a single sample.
They do not measure keystroke latency or time to a displayed completion.

In a separate sequence of **ten C++ cycles**, ordinary compilation plus execution took
1,810–2,022 ms inside the compiler worker. The first verified stop occurred 3,085–3,384 ms
from each cycle’s start, including that ordinary run and a second compilation for debugging.
All ten repeated the expected line sequence, local, watch, bytes, output and exit status.
Each session disposed its worker handles. The runtime reported a maximum of 256 MiB of
LLDB linear memory and 64 MiB for the target runtime. These figures exclude browser and
compiler memory. The test did not independently verify garbage collection or process RSS.

A second independent sequence took 1,930–2,643 ms for the ordinary run and 3,282–4,170 ms to
the first stop. All ten repeated the same assertions. The four baseline and edited debug module
digests also matched across the two verification runs. These ranges do not establish release percentiles.

For the fault variant, insert `if (local == 42) __builtin_trap();` before the return in
`measure`. Both languages stopped with an unreachable instruction in `measure` at line 11,
above `main` at line 16. The plain C++ execution reported a trap without the same mapped frames.
Source attribution here comes from the matching debug build.

### Standard library check

In a separate C++20 variant insert `#include <vector>` immediately above `main`. Initialize
`std::vector<unsigned> lengths{37};` inside `main` and use `Record row = {lengths.front()};`.
The plain program still printed `43`, and the debugger reached line 10 and stepped correctly.
At `front`, individual fresh clangd sessions returned the following results.

| Query | Evidence |
| --- | --- |
| Hover | The method returns `reference`, displayed as `unsigned int &`. |
| Definition | The server located `__vector/vector.h` in libc++ at zero-based line 430. |
| Completion after `lengths.` | The worker aborted. This also happened in an earlier combined query and with a longer request timeout. No completion list could be trusted. |

**Failure details.** Repeat with `lsp-test=1` in the document URL and include debug messages
from the language worker. In the standalone kit the route is
`/lang.html?vector&method=completion&lsp-test=1`. The worker received
`textDocument/completion` and immediately logged `LLVM ERROR: out of memory` followed by
`Allocation failed`. A second instrumented worker reported the same error. Before loading the
unchanged worker entry, that probe recorded the constructor options for `WebAssembly.Memory`
and the current `buffer.byteLength` when the worker logged the failure.

| Private clangd memory | Observed value |
| --- | ---: |
| Initial capacity | 32,768 Wasm pages, 2 GiB |
| Declared maximum | 65,536 Wasm pages, 4 GiB |
| Capacity when allocation failed | 2,147,483,648 bytes, 2 GiB |

Linear capacity is addressable space. These measurements establish neither the resident memory
of the browser nor the amount of memory used by LLVM’s allocator. They do not explain why
the allocation failed below the declared maximum. The 256 MiB cap on the compiled guest applies
to a different Wasm instance. Increasing the guest limit would not change clangd’s memory.

Gate this operation separately. Keep the working header fixture as a regression test. Retest a
different pinned build against both variants before exposing broad C++ completion to users or ducks.

### Tool versions and method

- Linux x86-64, Intel Core i7-8650U, 8 logical CPUs, about 39 GiB RAM. Headless Google
  Chrome 159.0.8154.107 driven by agent-browser 0.41.1. Bun 1.4.5 installed the locked
  packages and served the static files from a loopback port. `crossOriginIsolated` was false
  and WebAssembly JavaScript Promise Integration was available.
- Use [`@wasm-idle/llvm-core` 1.8.0](https://www.npmjs.com/package/@wasm-idle/llvm-core/v/1.8.0)
  and [`@wasm-idle/lsp` 1.8.0](https://www.npmjs.com/package/@wasm-idle/lsp/v/1.8.0) with
  `@wasm-idle/core` 1.8.0. Bundle the two LLDB and WAMR worker entries and the upstream
  clangd entry separately. Use the [low-level debugger API](https://github.com/seo-rii/wasm-idle#browser-lldb-debug-runtime).
- Use [`@codemirror/lsp-client`](https://github.com/codemirror/lsp-client) 6.3.2 with
  `@codemirror/state` 6.7.6. Initialize a `Workspace` with both buffers, a `Text` document
  per URI and a versioned `ChangeSet` on replacement. Bridge the server reader and writer
  to the client transport. Flush pending changes before the four queries. This language
  run used project headers and the pinned clangd build’s own resource headers. It loaded no
  optional external header bundle. Matching standard libraries and flags across arbitrary
  projects remains unverified.
- The [private runtime manifest](https://raw.githubusercontent.com/seo-rii/wasm-idle/d302d1bcd893cca4062441c09434cccd9568abc7/wasm-debug-private/runtime-manifest.v2.json)
  names LLVM 22.1.8, revision `ca7933e47d3a3451d81e72ac174dcb5aa28b59d1`, and WAMR revision
  `25bd7eb63e828e4bd242cc9b38d260b4b31c6605`. The transport was `message-port-jspi-v1`.
  The [compiler profile](https://raw.githubusercontent.com/seo-rii/wasm-idle/d302d1bcd893cca4062441c09434cccd9568abc7/clang/runtime-manifest.v1.json)
  used `wasm32-wasi` and WASI Preview 1. The runtime supplied `-O0` and DWARF 4 with sources
  under `/workspace` for `debugMode: "lldb"`. Use `debugMode: "none"` for the plain build.
  Set a 256 MiB guest limit and a 65,536-byte plain-run output limit for this experiment.

| Input | Debug module bytes | Observed module SHA-256 |
| --- | --- | --- |
| C++20 | 128,709 | `9c8092205a975f9a2c97a628b046257f83ae676021bbed677b55ad3ea6fcdadf` |
| C++20, edited | 128,758 | `1db512725acdf8de84ae372e4bcff13e9f8a325a289ea7c3324b57c342e641a5` |
| C17 | 128,630 | `14dab7b2fb2332916a9b4e5b2122f3603a1be798b5de50144375d06c88a3cac9` |
| C17, edited | 128,678 | `fda38ecb9716059ff51193435dc40296a9b86966b0c4bd0452408a47b1a7d4f0` |

### Verified assets

The binary downloads are separate from the JavaScript packages. Earlier downloads of
`clang.wasm.gz`, `lld.wasm.gz` and `clangd.wasm.gz` disagreed with the selected build’s
checksums. The experiment rejected those files. A clean download from the
[pinned runtime tree](https://github.com/seo-rii/wasm-idle/tree/d302d1bcd893cca4062441c09434cccd9568abc7)
matched all 12 inputs. For each path below use that revision under
`https://raw.githubusercontent.com/seo-rii/wasm-idle/d302d1bcd893cca4062441c09434cccd9568abc7/`.

The verified files occupy **58,329,886 bytes** before decompression and **209,744,632 bytes**
after decoding gzip. Those totals exclude JavaScript bundles, the app, other languages and
redistribution notices. The experiment unpacked gzip for verification. It left each runtime
file in the format expected by its loader. “Same” means the input was already uncompressed.

| Relative path | Download bytes | SHA-256 of download | Decoded bytes | SHA-256 of decoded bytes |
| --- | ---: | --- | ---: | --- |
| `clang/bin/clang.wasm.gz` | 13,124,999 | `cc7b6b229af392f439a1ca89dbb8d5e016792264a0a6ee59608ff24e269be982` | 35,597,829 | `fe7c40c2369d4a1b91d87cd2a38b1a5be11cd7f381373b7888be0b5f209e2d5b` |
| `clang/bin/lld.wasm.gz` | 6,421,841 | `798ce825f3e3cf9a695b6a049f157ba28d38731a3dc5e699ccdf23d69d3a5c20` | 16,136,490 | `77949fed32d5481979b8ebe6081009e3ec69c7219cb355e3f388a316746ea9b7` |
| `clang/bin/memfs.wasm.gz` | 16,111 | `a3e43451bc15ae69a7f113009e2ee82ab4db711625c1782cd45d0d3c4d38175a` | 38,071 | `5b741e03dd3502bcfd80e4e5055232b5d633604e1461752efed0189f93407dc3` |
| `clang/bin/sysroot.tar.gz` | 6,780,412 | `6188b500fa7af2dceadcbd6dcf2619b6935fa94c224c1c2078426666ebea1d50` | 35,594,240 | `fb6d8a8786ec395009d44f62ff24a5bf09ff8672340b7dae9f48e28cf1569cba` |
| `clangd/clangd.js` | 97,002 | `92dce989f2623a6e8930369dd205301c2815d70cf81312c64de1c47a16302b27` | 97,002 | Same |
| `clangd/clangd.wasm.gz` | 16,722,963 | `17a447dff61020664c23dd8c8516e2cd6bdb93cf244a4e6ee19078b0948fe566` | 78,993,689 | `f712eb98cba42f560121a09b655567a5fbc900e6568a29a9c6949d81a17fec5c` |
| `wasm-debug-private/lldb-private.js.bin` | 165,227 | `99a3a8abb073f176dc32120774ebab10a3ebf95e29b49199b8d1e9cf1c351a75` | 165,227 | Same |
| `wasm-debug-private/lldb-private.wasm.gz` | 14,781,883 | `a14970fe7c10d7f6db88553241da8b4c8bf665bf65a48c33dd600e7789fe7cfc` | 42,718,586 | `0c25f519741a0336e4820b585dff63b1e898aa2ad5adf4fb5755216e02f6d88a` |
| `wasm-debug-private/runtime-manifest.v2.json` | 2,834 | `44a7e9ccf42cbd8a9ae117ef5ea3756c417886955d8c09751d6a52ca456de0c6` | 2,834 | Same |
| `wasm-debug-private/wamr-private.js.bin` | 115,004 | `1a04a2a4d8164a65d53b4f3069addf6d2d9868864281b119309dd37521797bd7` | 115,004 | Same |
| `wasm-debug-private/wamr-private.wasm.gz` | 100,643 | `c056c40a0d5646133ad2f5b6a06eda0e407ba69b829c4fe118d1a14e3e75554f` | 284,693 | `f94b46b1a4aad70c7aaa23de2765cf4caa96224d1a94b4fc0e9f87f7a4ac67e0` |
| `clang/runtime-manifest.v1.json` | 967 | `0b854bc6b41924420cfcc840509ecbe03af3c63ca3edd4940897917e32c8d8ad` | 967 | Same |

A clean installation used exact dependency versions. A subsequent offline build used the
frozen Bun lock and only the verified local files. A separate trial flipped one byte in
`clangd.js` and the verifier rejected it. Normal browser requests observed for the experiment
were served locally. This leaves the production updater, notice review, blocked-network
installation, rollback, packaged app, Pages isolation and release budgets to verify.

### Rust and Zig

Use the same Chrome environment and private-memory LLDB and WAMR workers as the C++ trial.
The sources below are UTF-8 with LF endings and one final newline. For each target, run a normal
build first. In a new session compile with `debugMode: "lldb"`. Pass the emitted module bytes,
reported module digest and original source paths to the adapter. Require a verified breakpoint.
Compare a named function breakpoint in another session with fresh sources.

<details>
<summary>Rust 2021 · main.rs</summary>

```rust
struct Record { len: u32 }
#[inline(never)]
fn increment(n: u32) -> u32 {
    n + 1
}
#[inline(never)]
fn measure(row: &Record, depth: u32) -> u32 {
    if depth > 0 { return measure(row, depth - 1); }
    let earlier = row.len;
    let local = row.len + 5;
    let bytes: [u8; 4] = *b"DUCC";
    let answer = increment(local);
    answer + u32::from(bytes[1]) - 0x55 + earlier - 37
}
fn main() {
    let row = Record { len: 37 };
    println!("{}", measure(&row, 2));
}
```

</details>

<details>
<summary>Zig · values.zig and main.zig</summary>

```zig
pub const Record = struct { len: u32 };
```

```zig
const std = @import("std");
const Record = @import("values.zig").Record;
noinline fn increment(n: u32) u32 {
    return n + 1;
}
noinline fn measure(row: Record) u32 {
    const earlier = row.len;
    const local = row.len + 5;
    const bytes: []const u8 = "DUCC";
    const after = increment(local);
    return after + bytes[1] - 0x55 + earlier - 37;
}
pub fn main(init: std.process.Init) !void {
    const row = Record{ .len = 37 };
    const answer = measure(row);
    var buffer: [128]u8 = undefined;
    var out = std.Io.File.stdout().writer(init.io, &buffer);
    try out.interface.print("{d}\n", .{answer});
    try out.interface.flush();
}
```

</details>

| Test | Rust 2021 | Zig |
| --- | --- | --- |
| Input | Single `main.rs` string to `createRustCompiler`, crate type `bin` and `wasm32-wasip1`. | Entry `main.zig` plus `values.zig` in `workspaceFiles`. The Zig worker used `wasm32-wasi` and the pinned Clang and LLD backend for debug output. |
| Plain execution | `43\n`, empty stderr, exit 0. | `43\n`, success from the worker. |
| Change the second `len` to `typo` | `rustc` check reported `E0609` at `main.rs:10:21`. | Compiler reported a missing field at `main.zig:8:23` and the structure at `values.zig:1:20`. |
| First stack, one-based lines | `measure` at 12, 8 and 8, then `main` at 17. `depth = 0` at the innermost stop. | `measure` at 10, then `main` at 15. |
| Step in, over, out | 12 → 3 → 4 → 12. Separate `increment` breakpoint at 4. | 10 → 3 → 4 → 10. Separate `increment` breakpoint at 3. |
| Read the stopped program | `earlier = 37`, `local = 42`, child `len = 37`, `DUCC` from the array’s memory reference. | Same values. Expand the slice’s `ptr` and use the first element’s memory reference. The descriptor’s own bytes hold metadata. |
| Watch | Adapter-provided `row->len` returned `37`. A separate `row.len` evaluation emitted an LLVM error and closed DAP. | Adapter-provided `row.len` returned `37`. |
| Continue | Output `43\n` and exit 0. | Output `43\n`. A stop described as `Exception: wasi proc exit` required another Continue before the exit event confirmed code 0. |
| Deliberate failure | Insert `if local == 42 { panic!("fixture"); }` before the return expression. Stderr pointed to `main.rs:13:22`. The full stack contained `measure` at 13 above its callers. | Insert `if (local == 42) @trap();` before the return. The fault stopped in `measure` at line 11 above `main` at 16. |
| Debug module SHA-256 | `ae1c135b2a8503fc8fd87af99d3d622ccfe75d1cfc164561edabe3bff16525c8` | `6493122bf7c2aa55602b68bb4efd4da9ffe1bea2ee0c3245dfb4a86e10c9ecdc` |

The individual plain trials finished in 3,150 ms for Rust and 6,957 ms for Zig. A Rust debug
build reached its first stop at 4,463 ms. Zig produced its debug module at 16,534 ms and stopped
at 17,969 ms. A separate replay took 4,900 and 19,232 ms to first stop respectively. The clock
starts at navigation. Each debug case includes compilation and excludes the plain run. These are
short examples on one machine. Zig is already over the proposed 12-second target.

**Source locations.** All four deliberate failures stopped with an unreachable instruction.
A plain Wasm exception by itself did not provide the same source evidence. The Rust debug
stack contained 23 frames. The first four belonged to the runtime. Preserve the full stack,
show the first verified application frame and treat runtime and disassembly paths as labels.
The extra Zig stop on exit was distinct from the intentional trap. Retain the stop and wait
for the exit event. The trial’s second Continue was an explicit step for that known program.

**Zig language service.** The [playground worker](https://playground.zigtools.org/) identified
itself as ZLS 0.17.0 with UTF-16 positions. CodeMirror opened both files and queried `row.len`
at `(7,22)`. The definition was `values.zig` at `(0,28)`. References included the declaration,
both reads and the initializer. Replacing the unsaved sibling declaration with
`pub const Record = struct { len: u16, fresh: u32 };` immediately changed the hover and offered
`len: u16` and `fresh: u32`. This was a semantic edit test. The changed initializer was not built.

With `publishDiagnostics` advertised, ZLS flagged the semicolon after an incomplete `row.` on
line 7 at `[22,23)` and cleared the diagnostic on repair. The notification omitted the version.
There was no missing-field error for `row.typo` in this exchange. The build produced one.
Keep syntax hints, compiler errors and their revision guarantees distinct. The demo and compiler
came from separate builds. Test matching standard libraries and unopened dependencies before release.

**Rust language service.** This compiler’s `check` operation supplied an error span. There is no
verified semantic completion, hover, definition, references or Cargo project in this trial.
[Rubrc](https://github.com/oligamiq/rubrc) packages an analyzer with its own editor, filesystem
and server isolation requirements. Evaluate the analyzer independently against the same buffers.
The old [rust-analyzer Wasm demo](https://github.com/rust-analyzer/rust-analyzer-wasm) is archived.

### Heap snapshots

Compile the same C17 guest with `debugMode: "none"` and `"lldb"`. Run both in a profiling
worker on V8, independently of the debugger. Wrap WebAssembly with
[wasm-memprof](https://github.com/kateinoigakukun/wasm-memprof#limitations) 0.1.5, set
`useWorker: false` inside that worker and supply the [WASI shim](https://github.com/bjorn3/browser_wasi_shim)
0.4.2. The test-only `fixture.observe` import takes snapshots immediately after each operation.
One last snapshot follows `wasi.start`. Decode `WMProf.get(instance).toPprof()` with
[pprof-format](https://github.com/DataDog/pprof-format) 3.0.0. Resolve locations, function
names and the metric type from the profile tables.

<details>
<summary>C17 · allocations.c</summary>

```c
#include <stdlib.h>
__attribute__((import_module("fixture"), import_name("observe")))
extern void observe(int phase);
static volatile unsigned char *retained;
__attribute__((noinline)) static unsigned char *siteA(void) {
  return malloc(64);
}
__attribute__((noinline)) static unsigned char *siteB(void) {
  return malloc(128);
}
__attribute__((noinline)) static unsigned char *siteC(void) {
  return malloc(32);
}
int main(void) {
  observe(0);
  unsigned char *a = siteA();
  a[0] = 11;
  observe(1);
  retained = siteB();
  retained[0] = 22;
  observe(2);
  free(a);
  observe(3);
  volatile unsigned char *lost = siteC();
  lost[0] = 33;
  lost = NULL;
  observe(4);
  return 0;
}
```

</details>

| Checkpoint | Expected live sites | `inuse_space` at `sampleRate: 1` in both builds |
| --- | --- | ---: |
| Before allocating | None | 0 B |
| A allocated | A 64 | 64 B |
| B allocated | B 128, A 64 | 192 B |
| A freed | B 128 | 128 B |
| C allocated, its pointer dropped | B 128, C 32 | 160 B |
| After exit | B 128, C 32 | 160 B |

Both profiles identified `siteA`, `siteB` and `siteC` at the expected checkpoints. At
`sampleRate: 2048`, neither build produced any samples for these small allocations. Show
“no samples” in that case. Reporting zero bytes would contradict the known workload.

The workload requested 224 bytes in total. Its highest observed checkpoint held 192 bytes.
These figures come from the controlled sequence. Each individual report contained only live
bytes. The experiment did not establish cumulative allocation history, an exact continuous
peak, leak classification, source lines, private arenas or support for other allocators.
Neither retaining B nor dropping C can be deduced from the matching profile totals alone.

### Additional build inputs

Bun installed the exact JavaScript dependencies with a frozen lock and scripts disabled.
A second lock specified the downloaded and decoded lengths and SHA-256 digests, URLs,
encodings and destinations. A clean staging run fetched all inputs at build time. A subsequent
build with tool downloading disabled rebuilt the static site using those files.

| Input group | Files | Download bytes | Decoded bytes |
| --- | ---: | ---: | ---: |
| Clang, clangd, LLDB and WAMR, counted once | 12 | 58,329,886 | 209,744,632 |
| Rust modules, manifest, sysroot and two compiler variants | 53 | 66,831,850 | 221,233,196 |
| Zig compiler and standard library | 2 | 35,296,565 | 222,401,008 |
| Zig build sources | 8 | 60,676 | 60,676 |
| ZLS worker, server and library archive | 3 | 4,816,233 | 20,235,044 |
| **Total** | **78** | **165,335,210** | **673,674,556** |

Decoded sizes are a sum over files. They do not measure concurrent memory, an installer or
browser transfer. The static trial directory contained 92 files totaling 174,183,297 bytes,
including unminified test bundles. The shared Rust compiler variant accounted for 21,103,827
download bytes by itself. Only the private profile ran here. A shipping build should stage
each approved profile and its actual dependencies, then measure the resulting package.

- **Rust.** The [executable graph](https://raw.githubusercontent.com/seo-rii/wasm-idle/d302d1bcd893cca4062441c09434cccd9568abc7/wasm-rust/runtime-executable-graph.v1.json)
  supplied 48 modules. Its fingerprint was `8dc4f0c33e71e2a1e0052ca04cf98a2a5f25058c9c28d689dfd41602023d030a`.
  The [runtime manifest](https://raw.githubusercontent.com/seo-rii/wasm-idle/d302d1bcd893cca4062441c09434cccd9568abc7/wasm-rust/runtime/runtime-manifest.v3.json)
  identified rustc 1.99.0 at `48c2cee70232ecc3a6a8e285b2e15620b39f82a7`. Its SHA-256 was
  `dd7a068829b7c786b3bc350afe1ac5061797c1d7166577c0636b92505a217bf3`. Stage decoded JavaScript
  under logical module names, including the two `.js.gz.bin` downloads. Leave compiler and
  sysroot compression intact for their loader. Pin the graph separately from the runtime manifest.
- **Zig.** The [build record](https://raw.githubusercontent.com/seo-rii/wasm-idle/d302d1bcd893cca4062441c09434cccd9568abc7/wasm-zig/runtime-build.json)
  named `zigc-wasm-0.17.0-ir`. Verify the [compiler](https://raw.githubusercontent.com/seo-rii/wasm-llvm/137a9f194a5031db3a41c572ab7f2c3eacf97056/artifacts/zig-browser/zig.wasm)
  against `82a101fd16c4cee7925ffc8fa51ccd713b23f32b13591531de383444e1060fd9` and `std.tar.gz`
  against `a4f8b9403dfb0e0a826444f2a4a7eeb6b86403c79c650b93e34be95104bcb88c`. Build the
  [worker](https://github.com/seo-rii/wasm-idle/blob/d1a748dcb64a319d680a39b20062f274eb6c333e/src/lib/playground/worker/zig.ts)
  from its own pinned sources with `@wasm-idle/core` and `@wasm-idle/llvm-core` 1.8.0.
- **ZLS.** The [playground](https://playground.zigtools.org/) supplied the three named files below.
  These are observed demo artifacts. The [source project](https://github.com/zigtools/playground)
  is the starting point for a reproducible release build. The worker’s version string alone
  cannot establish which commit produced these files or that its libraries match Zig’s.

| Playground asset | Observed SHA-256 |
| --- | --- |
| `zls-Zgi2XaRn.js` | `9f3a271b500950f7782d76e23907aa213fe91910cb8b55e2c7d11643bae2d881` |
| `zls-CmW4FEqa.wasm` | `f335c162416cb24e4508dbef001d8a87841e3415c2a134994dce3fca0f513b59` |
| `zig.tar-CstUZ_57.gz` | `45ac97dbb41e9701e43b45cdeb2bdad85f2db8056170ab099015391e7c6b461c` |

**Negative checks.** A copied build rejected a changed byte in a compressed JavaScript module,
an incorrect decoded digest and a destination with a parent segment. Restoring the original
files passed all 78 checks. A separate host-allowlist trial stalled during worker startup.
The cause was not established. A fresh Chrome profile succeeded with a loopback server,
same-origin fetch restrictions and ordinary external HTTP requests routed to a closed local
proxy. This does not prove an air-gapped install. Verify the final Duccs package with external
network access disabled, an empty browser cache and a working duck-created Page.

## Private turn experiment

A second experiment exercised [the current engine adapter](../packages/engine-pi/src/adapter.ts)
with the existing [scripted model](../packages/engine-pi/src/test-support.ts). It passed a
fresh `openEngineStorage(":memory:")` handle to `createEngine`, configured the existing echo
tool and submitted one turn. The scripted model requested the tool. After the result was
committed to that handle the model returned a public response.

The live transcript contained user, assistant, tool-result and assistant entries in order.
SQLite reported no main or temporary database filename. After closing the handle, a fresh
in-memory engine returned zero entries for the same conversation. The temporary working
directory stayed empty. This verifies a possible lifetime for a private turn. It does not test
the Duccs session’s authorization, persistence of public replies, logging, other drivers,
remote model retention or inspection and replay. Those checks remain in
[group 4](../docs/designs/agent-coding.md#4-route-questions-to-the-window-that-owns-the-work).

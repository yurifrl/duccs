# Native language services and debugging

## Which language tools and builds should Duccs reuse?

### Takeaway
Use one registered provider for C and C++, another for Rust and another for Zig. Keep the project’s real build as the authority for artifacts and compiler errors.

### Cited Findings
- C and C++ can share clangd for completion, navigation, hover, quick fixes, compiler diagnostics and a subset of project-configured clang-tidy checks. Run the project's full checks separately where required. [clangd features](https://clangd.llvm.org/features)
- Correct macros, includes, target and dialect depend on per-file compile commands. Headers may borrow another file's commands. CMake can export compile_commands.json with Makefile or Ninja generators and ignores this setting on others. [clangd compile commands](https://clangd.llvm.org/design/compile-commands) and [CMake](https://cmake.org/cmake/help/latest/variable/CMAKE_EXPORT_COMPILE_COMMANDS.html)
- Rust-analyzer can resolve autoimports when the client supports additionalTextEdits on resolve. Its checkOnSave, check.command, build script and procedural macro controls belong with that provider. Cargo Clippy supplies lints. [Rust-analyzer features](https://rust-analyzer.github.io/book/features.html), [configuration](https://rust-analyzer.github.io/book/configuration.html) and [Clippy](https://doc.rust-lang.org/clippy/usage.html)
- Cargo's --message-format=json emits compiler messages and compiler-artifact with executable paths. Unrelated tools may still print plain text. The default dev profile includes debug info. [Cargo output](https://doc.rust-lang.org/cargo/reference/external-tools.html) and [profiles](https://doc.rust-lang.org/cargo/reference/profiles.html)
- ZLS provides autocomplete and definition lookup. Align stable Zig and ZLS minor releases, use the compatible development pairing when tracking master. Its build-on-save can detect a project's check step which can analyze without installing a binary. Use project-defined zig build steps for runnable artifacts. [ZLS](https://github.com/zigtools/zls), [compatibility](https://zigtools.org/zls/install/), [diagnostics](https://zigtools.org/zls/guides/build-on-save/) and [Zig build system](https://ziglang.org/learn/build-system/)
- Cargo compiles and executes build.rs. Zig projects define their build logic in Zig. [Cargo scripts](https://doc.rust-lang.org/cargo/reference/build-scripts.html) and [Zig builds](https://ziglang.org/learn/build-system/)

### Inferences
- Keep target selection, working directory, flags, build/check recipes, binary discovery and trust needs in the provider. Respect CMake presets or existing task definitions and show a degraded-state warning for missing compilation databases. Prefer cargo check during iteration and opt into Clippy at save time or as an explicit task. Surface compiler output for Zig separately from ZLS editor diagnostics.
- Build on the workspace host behind a trust gate including server auto-discovery that can execute project code. Never synthesize a default project file, silently save a buffer, or launch a stale artifact. Record the source snapshot, tool version, target, executable and build result together. If the editor has diverged, offer save and rebuild or inspect the exact built revision.

### Gaps
- Completion quality in templates, Rust macro expansion and Zig comptime needs fixture tests. Validate custom toolchains, cross-targets, release/debug differences and locally installed server versions before promising parity.

## What can a debugger provide?

### Takeaway
Trial LLVM lldb-dap first for shared native debugging. Gate each optional control and agent operation on the actual session's capabilities and host permissions.

### Cited Findings
- LLVM documents launch and attach, sourceMap, function and conditional breakpoints, step-in target selection, stepping granularity, log points, data breakpoints, memory reads and disassembly. Its current table marks stepBack unsupported. It documents xcrun -f lldb-dap on macOS and a console that can interpret commands or expressions. [LLVM adapter and capability table](https://lldb.llvm.org/use/lldbdap.html)
- DAP negotiates features at initialization. Threads, stack frames, scopes and variables can be read lazily. Suspended frame and variable references expire on resume. [DAP overview](https://microsoft.github.io/debug-adapter-protocol/overview) and [protocol schema](https://github.com/microsoft/debug-adapter-protocol/blob/main/debugAdapterProtocol.json)
- CodeLLDB provides built-in C++ and Rust standard collection visualizers with Linux, macOS and Windows packages under specified architecture constraints. GDB exposes a native dap interpreter in supporting Python-enabled builds. [CodeLLDB](https://github.com/vadimcn/codelldb) and [GDB interpreters](https://sourceware.org/gdb/current/onlinedocs/gdb.html/Interpreters.html)

### Inferences
- Start with launch from a verified build. Set line and function breakpoints, report pending versus verified, then test continue, pause, step in, next, step out and run to target. On stop, query threads then stackTrace, scopes and paged variables for the selected frame. Link each frame back to the built file. Retire references on continue, detach or restart, including in-flight requests.
- Treat readMemory as a bounded hex/ASCII window from a memoryReference, preserving unreadable spans. Allocation timelines, ownership and leak stacks need separate instrumentation. Require explicit grants for memory content, expression evaluation, process control, attach and writes. Never expose arbitrary DAP or a raw command console to ducks. An evaluation is potentially executable.
- Compare CodeLLDB for collection fidelity if the chosen extension host supports it. Try GDB DAP on Linux where a project depends on GDB. Keep one shared debugger session per target with a single control lease, multiple permitted observers and an action log.

### Gaps
- LLVM's current documentation cannot guarantee packaged versions or per-target behavior. Run debug-symbol fixtures for C, C++, Rust and Zig on Linux x64 and macOS arm64, then Windows x64 with separate MSVC/PDB and GNU profiles. Check pointer views, optimized-out locals, Rust enums, Zig slices/error unions, watchpoint limits, source maps and attachment permissions. No verified universal Zig or Windows visualizer parity.

## How should agents use the editor services?

### Takeaway
Share the editor’s live language and debug services through typed, permission-checked reads. Represent a person's focus independently from a language server's open files.

### Cited Findings
- Once opened, an LSP document is managed by the client. Changes apply in order and refer to the resulting version. Diagnostic publications can omit a version, and open notifications can differ from visible editor state. Character offsets depend on negotiated encoding. [Open](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/textDocument/didOpen.md), [changes](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/textDocument/didChange.md), [diagnostics](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/language/publishDiagnostics.md) and [positions](https://raw.githubusercontent.com/microsoft/language-server-protocol/gh-pages/_specifications/lsp/3.17/types/position.md)
- Microsoft publishes reusable language client, protocol, types and JSON-RPC packages as well as DAP TypeScript declarations. The language client targets VS Code extensions. [LSP packages](https://github.com/microsoft/vscode-languageserver-node) and [DAP packages](https://github.com/microsoft/vscode-debugadapter-node)

### Inferences
- Prefer the selected workbench's language client and debugger over a second connection. For permitted ducks, publish compact room/user-scoped focus snapshots with URI, dirty flag, revision and selection. Resolve selection, hover, definitions, references, lint diagnostics and stack frames on demand. Never infer focus from didOpen. Show the exact context being shared. Include origin and freshness in each response. Label unversioned diagnostics rather than claiming exact revision agreement.
- Pool language services by compatible workspace root, toolchain, trust and document view. Separate divergent unsaved views. Coalesce rapid selection events and duplicate reads, cancel stale work and bound independent requests at the application. Keep mutations ordered per document and execution target. Trigger suggestions on explicit request or opted-in meaningful transitions like new build failures, with deduplication and no recursive agent wakeups.
- Verify by editing unsaved text including emoji, querying from chat, switching panes, continuing a debuggee mid-query, receiving late results and revoking access. An old answer must stay attached to its original revision or stop and never silently act on a new one.

### Gaps
- The selected host needs a spike proving editor APIs expose frame variables, memory references and diagnostics to an authorized extension without duplicating sessions. No throughput benchmark was run.

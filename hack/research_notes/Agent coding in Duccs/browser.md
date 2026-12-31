# Browser workbench and execution choices

## What can run in a tab?

### Takeaway

Recommend a browser UI backed by the trusted Duccs workspace process for native development. Offer a browser-only playground only if no service is acceptable. [TypeFox](https://github.com/TypeFox/monaco-languageclient) supports worker and external language-server examples with the same frontend family.

### Cited Findings

- [TypeFox Monaco Language Client](https://github.com/TypeFox/monaco-languageclient) includes both browser workers and WebSocket-connected external servers. Its C++ clangd worker is explicitly a prototype. [clangd-in-browser](https://github.com/guyutongxue/clangd-in-browser) pairs Monaco with clangd compiled to Wasm. [wasm-clang](https://github.com/binji/wasm-clang) demonstrates compilation with Clang targeting WebAssembly. Language intelligence and producing a runnable binary are separate jobs.
- [Zigtools playground](https://github.com/zigtools/playground) compiles Zig and ZLS to Wasm. Its build documentation pins Zig 0.16.0. Evaluate against actual workspace Zig versions.
- [Rubrc](https://github.com/oligamiq/rubrc) describes rustc, Cargo and rust-analyzer in a browser worker, using a virtual filesystem. Its authors report no general OS subprocess mechanism, serialized Cargo/compiler invocations, one analyzer instance and required cross-origin isolation. This is a project claim, unbenchmarked here.
- [Emscripten's threading docs](https://emscripten.org/docs/porting/pthreads.html) describe SharedArrayBuffer and COOP/COEP deployment requirements for pthreads. [Directory selection](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker) has limited browser support and requires user activation. [OPFS](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system) stores origin-private, quota-limited files outside the normal visible project tree.

### Inferences

- Distinguish compiling an application *to* Wasm on a host from loading the compiler *as* Wasm in a worker. To prove a tab-only mode, disconnect networking after caching assets and demonstrate edit, completion, compile, run and export on each fixture. Test package dependencies, generated headers, proc macros, build scripts, multi-file imports, denied permissions, quotas, download size, peak memory and worker cancellation. Check isolation headers against existing embedded content before deployment.
- In the recommended browser mode, open a folder on the machine running Duccs. A localhost service can access its authorized local checkout. A remote service needs a remote checkout or explicit upload/sync. Picking a folder in the browser does not give its path or files to a remote compiler automatically. Map workspace URI and document revision to the native service once. Let the tab and agents query the same buffer, language session and debug session with scoped grants. Keep launch configuration, binaries and debug adapters on that host. Scope RPC connections to authenticated workspace sessions and validate origins. No browser extension required for this native path.
- In a pure-tab mode, expose only available worker capabilities and provide import/export where directory access is unavailable. An external agent still requires a connected transport or local model. An open browser tab cannot be assumed to supply agent context while closed.

### Gaps

- None of these demonstrations validates a large native build, production performance or full native SDK equivalence across the four languages. The exact version, maintenance and redistribution of bundled toolchains need verification before adoption.

## Can the browser provide the requested debugger and heap?

### Takeaway

[Chrome DevTools](https://developer.chrome.com/docs/devtools/wasm) provides user-facing C/C++ Wasm debugging. For an integrated, agent-readable native debugger and heap history, host the native adapters and collectors beside the project.

### Cited Findings

- [Chrome C/C++ debugging](https://developer.chrome.com/docs/devtools/wasm) documents source breakpoints, stepping, scope and memory inspection with DWARF, an Emscripten debug build and the C/C++ DevTools Support extension. [Chrome's debugger API](https://developer.chrome.com/docs/extensions/reference/api/debugger) is an extension API requiring a debugger permission and limits accessible CDP domains.
- [Emscripten sanitizers](https://emscripten.org/docs/debugging/Sanitizers.html) support instrumented diagnostics including leak checks. Leak detection requires an actual runtime exit or explicit check. [Valgrind DHAT](https://valgrind.org/docs/manual/dh-manual.html) can render already collected JSON in a browser. [Heaptrack](https://github.com/KDE/heaptrack) uses a Linux collector.

### Inferences

- Treat Chrome DevTools as an optional external handoff for supported Wasm builds. Its UI does not establish a standard page API for an agent to control DWARF stepping. The native approach can send scoped DAP requests through the Duccs workspace process and only return requested frames, variables or permitted memory pages. A hostless prototype should label linear memory as Wasm memory, separate from allocation events and leaks. Load recorded profiles explicitly rather than simulating live native heap visibility.

### Gaps

- No verified drop-in pure-tab debugger with source stepping, allocator-aware history, thread control and agent access across C, C++, Rust and Zig emerged in this review. Chrome's C/C++ instructions do not establish comparable Rust and Zig support. Verify separately before claiming parity.

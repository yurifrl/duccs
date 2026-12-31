# Memory, allocation and heap capabilities

## What can a debugger show?

### Takeaway

Treat stopped memory, allocation history and defect diagnostics as three contributions with different evidence. A [DAP memory read](https://github.com/microsoft/debug-adapter-protocol/blob/main/debugAdapterProtocol.json) provides bytes, while [DHAT](https://valgrind.org/docs/manual/dh-manual.html) attributes heap cost to allocation sites and [Memcheck](https://valgrind.org/docs/manual/mc-manual.html) classifies leaks.

### Cited Findings

- The [DAP schema](https://github.com/microsoft/debug-adapter-protocol/blob/main/debugAdapterProtocol.json) advertises supportsReadMemoryRequest separately from writes. readMemory accepts a memoryReference, offset and count. Data is base64 and may be short, with unreadableBytes describing a gap. A short response with no gap signals an end. The adapter can provide a variable memoryReference.
- [DHAT](https://valgrind.org/docs/manual/dh-manual.html) distinguishes total allocation volume, live allocations at global peak, and allocations remaining at exit. [Memcheck](https://valgrind.org/docs/manual/mc-manual.html) distinguishes still reachable, possibly lost, indirectly lost and definitely lost blocks.

### Inferences

- Suggest an inspector opened from a variable in the selected frame. Start with 256 bytes of hex and ASCII, show unreadable ranges as gaps and clear stale responses on resume or stop change. Only enable this action with an adapter reference and support. Expose typed decoding only with known target byte order and type. Give agents a separate, bounded, explicit memory-read grant. Do not forward raw process memory to conversations by default.
- Give the agent and UI the same scoped query surface, e.g. rank allocation sites by peak contribution in profile P, request stack S, open a range in the recorded source revision. Include run identifier, build ID, workload, collector version, target, symbol completeness and allocator coverage in every comparison. Keep trace data local and page summaries. Tool grants for profiling a process, reading stored summaries, evaluating code and controlling the debugger should be independent.
- Never label all bytes still live at exit as a leak. Never present a profile from a separate run as the state of the stopped process. Only link by matching build and location, with the run clearly labeled.

### Gaps

- Adapter capabilities and readable targets must be tested against exact packaged versions. No shared protocol here demonstrates a portable, complete object graph for arbitrary native allocators.

## What is worth integrating first?

### Takeaway

Start with a reproducible Linux fixture and import completed [DHAT JSON](https://valgrind.org/docs/manual/dh-manual.html) and [Memcheck XML](https://valgrind.org/docs/manual/manual-core.html). Add [Heaptrack](https://github.com/KDE/heaptrack) for allocation history and native tooling by platform.

### Cited Findings

- [Valgrind DHAT](https://valgrind.org/docs/manual/dh-manual.html) generates a JSON file per run by default. Its supplied local browser viewer supports filtering and inspection by call tree. [Massif](https://valgrind.org/docs/manual/ms-manual.html) attributes heap growth to allocation call trees over sampled snapshots.
- [Memcheck](https://valgrind.org/docs/manual/mc-manual.html) supplies allocation stacks with full leak checking. [Valgrind's GUI output guidance](https://valgrind.org/docs/manual/manual-core.html) separates XML diagnostics and ordinary log files, avoiding a parser for mixed program output.
- [KDE Heaptrack](https://github.com/KDE/heaptrack) collects on Linux. Its heaptrack_print CLI exports collapsed stacks and Massif format, and its GUI can open captured files. Pools bypassing malloc may require source annotations. [The upstream README](https://raw.githubusercontent.com/KDE/heaptrack/master/README.md) distinguishes collection from off-host analysis.
- On macOS, [Apple Instruments](https://developer.apple.com/videos/play/wwdc2024/10173/) offers Allocations for event history and call trees and Leaks for periodic snapshots. Apple also documents leaks, heap, vmmap and malloc_history for local analysis.
- On Windows, [WPR heap tracing](https://learn.microsoft.com/en-us/windows-hardware/test/wpt/recording-for-heap-analysis) involves persistent image-specific registry settings and explicit cleanup. [WPR heap snapshots](https://learn.microsoft.com/en-us/windows-hardware/test/wpt/record-heap-snapshot) support PID targeting and export allocation stacks at selected times.

### Inferences

- First slice should be read-only artifact import plus a link to the native viewer for advanced analysis. A trusted workspace process may later launch a separately approved local profiling run. For Linux validate with `valgrind --tool=dhat --dhat-out-file=heap.%p.json ./fixture` and a separate `valgrind --tool=memcheck --leak-check=full --xml=yes --xml-file=issues.%p.xml ./fixture`. Use tool-specific parsers with golden fixtures, size caps and no external XML resources. Limit capture concurrency independently of duck count.
- Use native handoff for Apple and Windows initially. Require explicit system configuration approval on Windows and restore original settings on cancellation. Avoid a platform-neutral UI claim until real captured traces round-trip.

### Gaps

- No verified stable common export across Apple, Windows and Linux. Collector redistribution, data compatibility by version and runtime overhead on real projects remain untested. No performance numbers here are benchmarks.

## How should the language matrix vary?

### Takeaway

Probe actual allocator and toolchain per target. Rust and Zig can opt into language-specific instrumentation when ordinary allocation tracing misses activity.

### Cited Findings

- For C and C++, [Clang AddressSanitizer](https://clang.llvm.org/docs/AddressSanitizer.html) catches invalid memory accesses including use-after-free. Debug info, preserved frame pointers and llvm-symbolizer improve source attribution. Integrated leak detection defaults on for Linux and can be requested on macOS. [LeakSanitizer](https://clang.llvm.org/docs/LeakSanitizer.html) also runs separately.
- [Rust System](https://doc.rust-lang.org/std/alloc/struct.System.html) uses malloc-family calls on Unix and HeapAlloc on Windows. A program may select a different global allocator. The [Rust sanitizer flags](https://doc.rust-lang.org/beta/unstable-book/compiler-flags/sanitizer.html) are unstable, target-dependent and may require building the standard library. [Rust dhat](https://docs.rs/dhat/latest/dhat/) offers opt-in profiling via the global allocator.
- [Zig 0.15.2](https://ziglang.org/documentation/0.15.2/#Report-Memory-Leaks) documents test leak reporting for allocations routed through std.testing.allocator. [Zig allocator selection](https://ziglang.org/documentation/master/#Choosing-an-Allocator) includes fixed buffers, arenas and DebugAllocator, with different visibility to system allocation tools.

### Inferences

- Offer a separate C/C++ sanitizer build profile. Keep Rust sanitizer support opt-in for compatible nightly targets. Reuse existing Zig test reports. Never silently swap an allocator or change a project build. If an arena exposes only its backing block, report that limitation and mark suballocation attribution unavailable.
- Acceptance fixtures per language should include an allocation burst that is fully freed, retained reachable data, a deliberately lost block where supported and a custom arena. Verify source navigation, distinction between peak and total, missing symbols, canceled capture, stale stops, unreadable memory and denial of raw-memory access. A provider observing no calls on the arena test must report limited coverage.

### Gaps

- Exact Zig APIs vary by release. Confirm against the workspace compiler. Confirm stripped, optimized, statically linked and custom allocator behavior independently before enabling automatic capture.

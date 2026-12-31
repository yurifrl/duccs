# Browser toolchain verification

These checks exercise the pinned providers without a workspace server, native IDE,
installed compiler or debugger. The application and its grants have separate tests.
Use Bun with the frozen workspace lock and dev Chrome through `agent-browser`.
Run these commands from the repository root.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run toolchains list
bun run toolchains sync
bun run toolchains sync --offline
bun run toolchains verify
bun test plugins/coding
DUCK_TOOLCHAINS_OFFLINE=1 bun run check:coding:web --provider cpp
```

`toolchains sync` fetches missing digest-pinned inputs into a content-addressed
cache under the plugin's `node_modules/.cache/toolchains`. Set `DUCK_TOOLCHAIN_CACHE`
to use a separate blob cache. Sync validates compressed and expanded bytes,
archive names and allowed outputs, then verifies the staged index before publication.
The first and offline sync commands should print the same release directory.
`toolchains verify` prints that directory's digest. The browser receives only the
runtime assets, worker entries, stripped integrity index and redistribution notices.

### Database files

A linked library file is a single browser project. The worker sees its name
and the current editor text. In production the host verifies the file link
and reserves worker capacity. It registers no private capture, review,
suggestion or duck tool handlers. To share the saved file, mention it in
chat. Editing, testing and debugging never post a message.

### WebKit asset loading

WebKit can stall while releasing JavaScript stream readers during garbage collection.
Clang, clangd, LLDB and rustc use the installed files and native response readers.
The loader checks stored bytes before decoding gzip, then checks the expanded bytes.
The pinned Bun patch for `@wasm-idle/llvm-core` lets LLDB read the same buffered
responses as Clang while retaining its aggregate size budget and manifest hashes.
Revisit that patch on upgrades. The test in `src/browser/compilers.test.ts` feeds
both real loaders a compressed module and checks the decoded bytes.

On macOS, use a fresh DUCCS window to attach the C++ fixture. Wait for **Checked**,
run the program, stop in `main`, step into `measure`, then continue. Confirm that
the thread appears in the bottom bar only while paused. Run the same program in
**Tests** and compare `43` followed by a newline with an empty expectation.

### Updating tools

To evaluate an upstream revision, write an explicit lock proposal outside the checkout.

```sh
bun run toolchains update zls 0.17.1 > /tmp/proposed-tools.json
diff -u plugins/coding/toolchains.lock.json /tmp/proposed-tools.json
```

The update command never writes the lock or publishes the proposal. Check all
changed package versions, license terms, origins, checksums, expanded sizes and
file names before accepting a change. For ZLS the version selects a release tag
and the GitHub release checksum. The static `wasm-idle` producer has no matching
release tags. Use `wasm-idle`, `rust` or `zig` with `<version>+<40-hex-build-commit>`
to refresh the related manifests as a set. Repeating the current version uses
the existing producer revision. A change to the worker sources, redistributed
notices or JavaScript dependencies also needs its own reviewed pin. Rerun sync,
the browser trials and the full build after a lock change.

## Reproduce the trials

```sh
export DUCK_TOOLCHAINS_OFFLINE=1
bun plugins/coding/scripts/check.ts cpp
bun plugins/coding/scripts/check.ts c
bun plugins/coding/scripts/check.ts rust
bun plugins/coding/scripts/check.ts zig
bun plugins/coding/scripts/check.ts allocations
DUCK_CODING_COMPATIBILITY=1 bun plugins/coding/scripts/check.ts cpp
DUCK_CODING_COMPATIBILITY=1 bun plugins/coding/scripts/check.ts c
DUCK_CODING_COMPATIBILITY=1 bun plugins/coding/scripts/check.ts zig
DUCK_CODING_MEMORY=1 bun plugins/coding/scripts/check.ts cpp
bun plugins/coding/scripts/metrics.ts /tmp/coding-metrics cpp c rust zig
```

Each invocation builds into a temporary root, launches a fresh Chrome profile
against loopback, routes external requests to a closed local proxy and restricts
connections to the same origin. It prints the browser's observations as JSON.
Use `DUCK_CODING_SCREENSHOT=/tmp/cpp.png` to capture the final view. Run memory
sampling separately from timing runs. The optional C++ compatibility trial
deliberately exercises the known failing completion in a disposable worker.

The measured path uses a real CodeMirror LSP client and compiler. Debug builds
carry DWARF and run in separate LLDB and WAMR workers. The launcher checks the
module and source digests, requires the private JSPI transport, and rejects an
unknown breakpoint. A foreground step expires prior value and memory handles
immediately. No evaluation request is sent. The checks record the worker
targets during the stop and poll for disappearance on cancellation and close.

## Check the packaged app

After the offline sync, build into a fresh scratch directory. Keep the web
and core outputs together. Each browser trial uses a separate temporary
application profile with no model credentials or workspace watches.

```sh
scratch="$(mktemp -d)"
export DUCK_WEB_OUT="$scratch/web" DUCK_CORE_OUT="$scratch/desktop"
bun run build:web --offline
bun scripts/build-core.ts
bun run check:coding:web --packaged "$DUCK_CORE_OUT"
bun packages/app/scripts/coding-providers.ts --packaged "$DUCK_CORE_OUT" --evidence "$scratch/evidence"
bun packages/app/scripts/coding-measure.ts --packaged "$DUCK_CORE_OUT" --language cpp
```

The first driver checks C++ and the test duck, including revocation and
restart. The second runs all four languages and heap profiles in the app.
Add `--language cpp`, `--language c`, `--language zig`, `--language rust`
or `--language heap` to the second command to focus one
trial. Check each `report.json` and its adjacent screenshots. The drivers
record the web and core releases, initial browser requests and observed
results. Inspect the paired captures at 1440 × 900 and 720 × 820.

The C, C++ and Zig projects verify completion, hover, references and navigation
to a changed dependency without saving it. Each language case checks the
diagnostic location, stdout, completed memory pagination, source and named
breakpoints, expanded fields, four raw bytes, stepping and a controlled fault.
The driver checks F9, F5, each step shortcut and Shift+F5, then runs two cases
with Ctrl+Alt+Enter, corrects an expected newline and reruns one case. A normal
WASI exit must finish on one Continue and a guest fault must pause at its source.
At a source stop, the test duck receives an explicit selection and permission to
read that stop. The test compares its reply with the visible frame and memory bytes.
A separate question checks the build diagnostic against the visible error.
Each language case creates and saves a second file, verifies an unwatched
disk update, compares a conflict and saves the preserved draft.

The heap case records a C program and imports each reference report through
the file chooser. It checks that the recorded and imported pprof sites and
the Massif chart fit at both widths. It shares the imported Massif report
with the test duck, compares the peak and last snapshot rankings with
the app, and requires the unrecorded allocation total to be unavailable.

Run the last command independently for each of `cpp`, `c`, `rust` and `zig`.
Each language uses ten fresh browser profiles, with ten measured keystrokes
during a build per profile. Use `--trial` for only one profile. Keep other
browser and compiler trials idle while measuring.

## Observed compatibility

| Profile | Verified in dev Chrome | Limits |
| --- | --- | --- |
| C17 and C++20 | Changed-header completion, hover, definition, references, versioned diagnostics, compiler error, plain output, named and source stops, fields, byte reads, stepping and trap | One translation unit with project headers. The standard library vector completion is blocked. |
| Rust 2021 | Compiler check with E0609, WASI Preview 1 run, recursive stack, named and source stops, field expansion, bytes, stepping and panic | One dependency-free source file. Cargo projects, analyzer actions and expression evaluation are unavailable. |
| Zig | ZLS 0.17.1 against the compiler's Zig 0.17.0 library, changed sibling, alternate unsaved entry with an unopened sibling, stale response rejection, compiler error, output, source and named stops, slice bytes, stepping, trap and exit | Unversioned ZLS diagnostics are excluded. Normal WASI exit stops are resumed once to obtain the worker’s final exit code. |

In the C++ vector variant hover reported `unsigned int &` and definition
reached the packaged `__vector/vector.h` at zero-based line 430. Requesting
completion then aborted the real clangd worker with a hover in flight. A fresh
session recovered hover and the ordinary program printed `43`. The read grant
is limited to selected project paths. A packaged header is outside that scope.

The [Rubrc worker](https://github.com/oligamiq/rubrc/blob/939565e135af6ebabeaf030776bed5301936da16/scripts/rust_analyzer_minimal/main_worker.ts)
requires a shared Wasm memory, thread spawning and Cargo/VFS callbacks. The
reviewed analyzer module (`06dfcacf223b3611880ae75015aa5eb95a2b4236e205cf2f11d2a1fd5455cb9a`)
rejected private memory at instantiation. A second
[analyzer loader](https://github.com/Frank-III/ra-monaco-astro/blob/41cc4e4956017b0172c9cdd0b282c492b28458ea/src/lib/wasm_demo/wasm_demo.js#L576)
also requires shared memory and a thread pool. Neither candidate was added to
the release. The Rust compiler diagnostics above provide no evidence of
semantic navigation.

The [allocation fixtures](fixtures/reports/README.md) check live pprof bytes at
six checkpoints, the unmodified guest's exit, and real DHAT, Massif and Memcheck
reports. Sampling at 2048 can yield no samples. In that case the UI has no metric
to display. At sample rate 1 the supported paths include `malloc`, `calloc`,
`realloc`, `aligned_alloc` and `free`. In the independent POSIX workload,
`wasm-memprof@0.1.5` recorded 48 bytes still live after every block was freed.
Collection rejects modules containing this `posix_memalign` hook and modules
with no recognized allocator symbols. Private arenas and wrappers remain
outside measured coverage. Importing an existing report is independent.

## Measurement boundary

The isolated trial machine ran macOS 27.2.1 (26B131), Apple M4 Pro, 12 logical
cores, 24 GiB RAM, Bun 1.4.4 and Chrome 159.0.8154.113 with V8 15.9.128.73.
WASI Preview 1 used `wasm32-wasi` for C, C++ and Zig and `wasm32-wasip1` for Rust.
The page ran without cross-origin isolation. These results establish neither
a Linux result nor the requested 16 GiB Apple silicon result.

At measurement time the tool index digest was
`46fb4fc2d0e739f1f36a63a8d02375cf1cb553e38ddb7e3174af19c4aa3a0ac1` and the
worker index digest was
`2833d1187fd4ebdc353e189ac03da789e4bf0b20d4e7825db1e61d75ff193b16`.
The base containing the C/C++ tool set, shared workers, all notices and both
indexes occupied 61,757,528 bytes. Rust added 46,378,923 bytes and Zig with
ZLS added 48,164,708 bytes. The isolated launcher transferred zero tool bytes
before navigating to the exercise. The full app has separate release IDs and
requires its own network check.

Ten fresh browser profiles per language produced the following milliseconds,
shown as median / nearest-rank p95. Each supported profile made 20 warm
completions per browser. The header or sibling change used an explicit query,
which skips the editor debounce. Debug includes the separate compilation.
Cancel starts after Chrome reports a build worker and ends once its target
disappears. The isolated harness cannot observe an application lease.

| Language | First semantics | Refresh | Warm | Build | Run | Debug | Cancel | Close | Transferred bytes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C++20 | 918.55 / 1033.6 | 277.75 / 328 | 9.4 / 15.4 | 723.35 / 852.8 | 7.2 / 10.8 | 1022.6 / 1103.3 | 18.65 / 24 | 19.7 / 21 | 66,228,049 |
| C17 | 836.35 / 1103.1 | 226.8 / 366 | 9.1 / 11.7 | 789.8 / 881 | 7.6 / 13.2 | 1135.55 / 1416.4 | 19.6 / 21.8 | 20.45 / 22.7 | 66,228,049 |
| Rust 2021 | Unavailable | Unavailable | Unavailable | 929.15 / 1186.2 | 5.15 / 7 | 1292.95 / 1565.2 | 1.25 / 21.3 | 2.5 / 2.9 | 61,661,726 |
| Zig | 682.45 / 829.6 | 508.25 / 650.5 | 0.2 / 1.9 | 2191.85 / 2975.2 | 6.05 / 9.5 | 6063.8 / 9261.6 | 1.35 / 22.2 | 20.55 / 22.7 | 90,582,002 |

All 40 checks confirmed zero remaining worker targets at close. An earlier
ten-profile Zig/ZLS trial on this Mac recorded a 14,130.8 ms debug p95, above
the proposed 12,000 ms budget. The latest run does not clear that finding.
Keep the profile experimental. The debugger interval was measured separately
from the combined debug build. Individual compiler and linker intervals
and both reference-machine trials remain outstanding.

A separate run queried dedicated workers through Chrome DevTools Protocol.
`Runtime.queryObjects` can force garbage collection. Its samples are unsuitable
for latency tests. The inspector reads `WebAssembly.Memory.buffer.byteLength`
and `Runtime.getHeapUsage` per visible worker. An OS `ps` sample measures the
resident set of each process identified by the same local Chrome instance.
These counters measure different resources. A renderer can contain multiple
tools, compiled code and the host page.

| Tool | Declared initial bytes | Declared maximum bytes | Observed linear bytes |
| --- | ---: | ---: | ---: |
| clangd | 2,147,483,648 | 4,294,967,296 | 2,147,483,648 |
| Clang | 15,400,960 | 4,294,967,296 | See shared build worker |
| LLD | 10,682,368 | 4,294,967,296 | See shared build worker |
| memfs | 1,179,648 | Unspecified | Unresolved |
| LLDB | 268,435,456 | 4,294,967,296 | 268,435,456 |
| WAMR | 67,108,864 | 2,147,483,648 | 67,108,864 |
| rustc | 11,272,192 | 4,294,967,296 | Unresolved |
| Zig | 49,086,464 | Unspecified | Unresolved |
| ZLS | 16,973,824 | Unspecified | 18,546,688 |

Initial and maximum describe the staged Wasm module's memory section or import.
The Clang build worker exposed two linear memories at once
with observed lengths of 35,717,120 and 17,891,328 bytes. These lengths cannot
identify an owning module on their own. Short-lived and nested workers can fall
between samples. A 256 MiB limit is enforced separately for the guest.

The largest sampled renderer resident sets were 1,578,172,416 bytes for C++,
1,512,046,592 bytes for C, 1,272,676,352 bytes for Rust and 1,963,884,544 bytes
for Zig. **Per-worker resident peaks remain unresolved**. The 1 GiB policy
cannot be evaluated from renderer totals, V8 heap counts or linear capacity.
Full-release testing still needs both reference machines.

## Packaged editor measurements

On this Mac with Chrome for Testing 159, the packaged app recorded these
times from a keydown to the next visible paint reflecting that edit. All
four profiles started with zero coding tool requests in the page timeline.
The 100 ms p95 budget applies independently to each language.

| Profile | Edits | Median (ms) | p95 (ms) |
| --- | ---: | ---: | ---: |
| C++ | 100 | 21.1 | 32.7 |
| C | 100 | 20.05 | 32.6 |
| Zig | 100 | 27.7 | 32.0 |
| Rust | 100 | 19.65 | 33.7 |

The measured web release was
`d5a85b8c7070954e935356ed328646569b3eb8ed9be1fe9c5346a3610aeebb66`,
with core `83379a89a03f521d8259407c22e2abed1f3654e40286bbceeedff7e390188692`.
That release displayed the common WASI target on Rust projects. The Rust
compiler used `wasm32-wasip1`. The timing table belongs to that build.

## Packaged integration evidence

A later run against web
`5b4f6c583d7dd4388b410070742e4d2ae8b7138b795b5618af29487fadc77d32`
and core `df09149e33d06630fa01b7a0da3cf2d63f4dbac6cb682032d24b27c77ccbca7e`
passed all five `coding-providers.ts` scenarios in isolated Chrome profiles.
The Rust inspector displayed `wasm32-wasip1`. All projects had zero workspace
watches and no tool requests before opening a language.

| Language | Compiler location in app and reply | Stop → in → over → out | Named stop | Fault |
| --- | --- | --- | --- | --- |
| C++ | `main.cpp:8:24` | 10 → 3 → 4 → 10 | 4 | `measure(Record)` line 11 |
| C | `main.c:8:24` | 10 → 3 → 4 → 10 | 4 | `measure` line 11 |
| Rust | `src/main.rs:10:21` | 12 → 3 → 4 → 12 | 4 | `main::measure` line 13 |
| Zig | `main.zig:8:23` | 10 → 3 → 4 → 10 | 3 | `main.measure` line 11 |

All four programs printed `43` followed by a newline and exited with code 0.
The test duck read `local = 42` and bytes `44 55 43 43` at the shared stop.
The Rust panic selected the project frame below ten runtime frames.

The allocation experiment recorded 160 bytes, 128 at site B and 32 at site C.
On the imported Massif report the panel and authorized reader agreed on
192 useful heap bytes at snapshot 3 (B 128, A 64) and 160 at snapshot 5
(B 128, C 32). The test deliberately requests a missing allocation total.
That query is recorded as a failed tool call and the reply explains the gap.

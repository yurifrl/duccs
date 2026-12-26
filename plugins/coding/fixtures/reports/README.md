# Allocation reference reports

The pprof file is a V8 exit snapshot produced by `wasm-memprof@0.1.5`, sample rate 1,
from the C17 allocation fixture compiled without DWARF. The fixture-only observation
import and its calls are removed for that run. Reproduce a separate sample from the
repository root with the verified offline cache and dev Chrome.

```sh
DUCK_TOOLCHAINS_OFFLINE=1 DUCK_CODING_PPROF=/tmp/observed.pb \
  bun plugins/coding/scripts/check.ts allocations
```

The collector serializes guest WebAssembly frames only. Host calls and the
local worker URL are excluded before encoding. V8 stack identifiers can change. Compare the in-use metric, named workload sites,
weights and sample period. At exit B holds 128 bytes and C holds 32. The six
checkpoint snapshots are recorded in the command output for both builds.

The Valgrind 3.24.0 reports were captured on Linux arm64 in Debian trixie with
GCC and libc headers. To reproduce them use a temporary directory mounted at
`/source`. Copy `invalid.c` there and prepare `allocations.c` from
`../allocations.c` with the observer declaration and all observer calls removed.
Use the original line endings. Run these commands in `/source` on Linux.

```sh
gcc -g -O0 -o allocations allocations.c
gcc -g -O0 -o invalid invalid.c
valgrind --tool=dhat --dhat-out-file=dhat.json ./allocations &
valgrind --tool=massif --time-unit=B --stacks=no --detailed-freq=1 \
  --massif-out-file=massif.out ./allocations &
valgrind --tool=memcheck --leak-check=full --show-leak-kinds=all --xml=yes \
  --xml-file=memcheck.xml ./allocations &
valgrind --tool=memcheck --xml=yes --xml-file=invalid.xml ./invalid &
wait
```

DHAT records 224 bytes across three allocations, 192 bytes at global peak and
160 at exit. Massif reports useful bytes separately from heap overhead.
Memcheck records a 32-byte definite leak and 128 bytes still reachable.
The independent invalid-read fixture preserves the stack at the invalid access.
Only the Memcheck collector supplied these classifications.

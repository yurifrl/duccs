# Spike: running skills' `node` build scripts with Bun as Node (no Node installed)

**Verdict: works with caveats.** A 15-line `/bin/sh` shim named `node` puts Bun behind every
`node …` call, and a real Node-free skill toolchain (wheresryan22/anatomy, ~4.5k lines of pure
Node-builtin build code) builds byte-identically under it — except where a build stringifies a
function, where Bun's `Function.prototype.toString()` returns *transpiled* source instead of the
file's source. That single divergence is not cosmetic: it makes one of anatomy's own shipped
tests fail (6 pass / 1 fail, exit 1) where Node passes 7/7.

Environment: Bun 1.4.4 (`mise` latest), macOS arm64, spike run with a PATH containing only
`bin/` + `/usr/bin:/bin:/usr/sbin:/sbin`, so **no real `node` is reachable** (`run-all.sh` proves
this: `node -e` on that PATH exits 1). Real Node (v22.11.0/v26.13.1) is used only for controls.

Reproduce everything: `./run-all.sh` → `pass 27  fail 0  skip 0`, exit 0, ~10 s
(clones anatomy on first run, since it is gitignored).

## What was run

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | shim `node` is the only `node` on PATH | PASS | resolves to `…/spike-node-shim/bin/node` |
| 2 | no real node reachable from shim PATH | PASS | `node -e` → exit 1 propagated |
| 3 | `node --version` == `process.versions.node` | PASS | both `v26.3.0` / `26.3.0` |
| 4 | `process.versions.node` is a node version, not `1.4.4` | PASS | `26.3.0` (Bun's emulated level) |
| 5 | `node file.mjs` | PASS | printed `1` |
| 6 | `node -e` | PASS | printed `2` |
| 7 | `node -p` | PASS | printed `3` |
| 8 | `node - --input-type=module` (stdin ESM) | PASS | printed `s` |
| 9 | unknown node flags are dropped, not fatal | PASS | `--experimental-strip-types` ignored, script ran |
| 10 | an invalid flag does not stop the script | PASS | `--bogus-flag-xyz` ignored, script ran |
| 11 | `node --check` does **not** execute (shim v2 translation) | PASS | no side effect observed |
| 12 | `node --check` rejects bad syntax | PASS | non-zero exit |
| 13 | anatomy `examples/dial-indicator` build, real node | PASS | byte-identical to committed HTML |
| 14 | same build through the shim | PASS | `wrote dial-indicator.html`, exit 0 |
| 15 | …differs from committed in exactly one hunk | PASS | `const angle = …; const [x, y] = DIAL;` merged into one `const` (toString, see below) |
| 16 | anatomy `examples/desk-computer` build, real node | PASS | byte-identical |
| 17 | same build through the shim | PASS | **byte-identical to committed** (cmp ok) |
| 18 | `node --test scripts/publish.test.mjs`, real node | PASS | 7 pass / 0 fail, exit 0 |
| 19 | same via shim | **FAIL (expected)** | 6 pass / 1 fail, exit 1 |
| 20 | the failing assertion | PASS | `AssertionError: dial-indicator.html` — byte-for-byte page comparison |
| 21 | `Function.prototype.toString()` fidelity | **FAIL (expected)** | node: 2 statements on 2 lines; bun: merged into one declaration |
| 22 | fixture skill build: fs, path, url, crypto, zlib, http, worker_threads(×4) | PASS | `2485 bytes … rings=7 gz=70B`, exit 0 |
| 23 | nested `child_process.spawn("node")` inside the build hits the shim | PASS | `nested nested-bun` |
| 24 | worker sha256 + http round-trip produced its data | PASS | `build f16d05ec6b29 · rings 7` |
| 25 | zlib gzip payload embedded | PASS | `payload.json.gz` data URI |
| 26 | bare `node` (no args) exits 0 | PASS | prints Bun help, not a REPL |

Whole anatomy suite through the shim (`node --test scripts/` → `bun test scripts/`): **264 pass,
6 fail, 5 errors, exit 1**. Real node on the same tree: **262 pass, 8 fail**. The sets overlap
almost exactly (5 missing-npm-dependency files: `esbuild`/`typescript` are simply not installed in
either tree; 2–3 time-dependent `until`/`orbit` window tests flake on both runners). The only
difference attributable to Bun is `publish.test.mjs` (the toString case). Byte-for-byte:
`publish.test.mjs` alone — node 7/7 pass, shim 6/7 + exit 1.

## The shim

`bin/node` (chmod +x), with `bin/bun` a symlink to the Bun binary. `BUN_SHIM_TARGET` overrides
which Bun is used.

```sh
#!/bin/sh
# node -> bun shim.
#
# Plain exec covers most of Node's argv shape (script files, -e/-p, stdin "-").
# Three leading flags need translation because Bun drops them instead of
# honouring them, which silently changes meaning:
#
#   node --version | -v   Bun prints "1.4.4"; report the Node version Bun emulates.
#   node --test [files]   Bun drops --test and *runs* the file; map to `bun test`.
#   node --check FILE     Bun drops --check and *runs* the file; map to a build.
#
# Because Bun ignores unknown leading flags rather than erroring, a flag we do
# not translate is silently dropped: a validator becomes a runner. See RESULT.md.
set -eu

if [ -n "${BUN_SHIM_TARGET:-}" ]; then
  BUN=$BUN_SHIM_TARGET
else
  BUN=$(command -v bun || true)
fi

if [ -z "$BUN" ] || [ ! -x "$BUN" ]; then
  echo "node-shim: bun not found (set BUN_SHIM_TARGET or put bun on PATH)" >&2
  exit 127
fi

case ${1:-} in
  --version | -v)
    if [ $# -eq 1 ]; then
      # Same version a script sees in process.versions.node, so `node --version`
      # and runtime gates cannot disagree. Override with NODE_COMPAT_VERSION.
      printf 'v%s\n' "${NODE_COMPAT_VERSION:-$("$BUN" -e 'process.stdout.write(process.versions.node)')}"
      exit 0
    fi
    ;;
  --test)
    shift
    exec "$BUN" test "$@"
    ;;
  --check)
    shift
    if [ $# -lt 1 ]; then
      echo "node-shim: --check needs a file" >&2
      exit 9
    fi
    # Syntax-only: bundling never executes the module, unlike bun run.
    exec "$BUN" build "$1" --outfile=/dev/null
    ;;
esac

exec "$BUN" "$@"
```

## Incompatibilities found

1. **`Function.prototype.toString()` returns transpiled source, not the file's source.** Bun
   parses and re-prints modules before running them, so stringifying a function yields Bun's
   printer output. Observed rewrites: adjacent `const` declarations merged
   (`const a = 1;\nconst [x, y] = D;` → `const a = 1, [x, y] = D;`), and dead temporaries folded
   (`const o = a; return o;` → `return a;`). Node returns the verbatim source. Any build that
   inlines `fn.toString()` into a page (anatomy does, per example) produces different bytes, and
   anatomy's `publish.test.mjs` asserts byte-for-byte reproduction — so a shipped test fails.
2. **Unknown/known Node flags are dropped, not honoured and not rejected.** `node --check
   file.mjs` under a bare `exec bun` *runs* `file.mjs` (side effect, exit 0). `node --test f`
   runs `f` directly and `node:test` throws `Cannot use test outside of the test runner`.
   A gate that expects a flag to either work or error gets neither: a validator becomes a runner.
   Note `bun run --bun` sets up a temp PATH with a `node` symlink for *package.json scripts*
   only; it does not make `bun file.mjs` reject Node flags.
3. **Symlinking Bun directly as `node` is not equivalent to this shim.** Invoked through a
   symlink named `node`, Bun switches to `bun run` argument parsing: `node --version` prints
   `error: Missing script to execute` (exit 1) and `-v` is rejected as an invalid flag. Only a
   wrapper script that execs Bun preserves the `node` argv shape.
4. **`node --version` needs translation.** Bun answers `1.4.4`; skills that gate on
   `>= 20.10` (anatomy documents "Needs Node.js 20.10+") would compare nonsense. The shim reports
   Bun's emulated `process.versions.node` (`26.3.0` today) so the CLI and the runtime cannot
   disagree. Caveat: that number comes from Bun's compatibility target and moves with Bun
   releases; `NODE_COMPAT_VERSION` pins it if a skill's gate needs stability.
5. **Bun's `node --check` translation is loud.** The mapped `bun build … --outfile=/dev/null`
   prints bundler chatter (`Bundled 1 module in 10ms`, `null  435 bytes  (entry point)`) where
   Node is silent. Exit codes are correct (0 ok / 1 syntax error); the noise can confuse tooling
   that parses stdout.
6. **A bare `node` prints Bun's help instead of starting a REPL.** Exit 0 either way; only
   matters for interactive use, which no skill build does.
7. **`--test` flag coverage is partial.** The shim maps `node --test` to `bun test` (Bun's runner
   supports `node:test` well enough: 8/8 and 264/270 here). Node-only test flags
   (`--test-reporter-destination`, `--test-only`, `--experimental-test-coverage`, per-file
   `--test-name-pattern` shapes) do not map one-to-one onto `bun test`'s flags and are untested.
8. **Bun's auto-install does not apply under `bun test`.** In a skill tree with no
   `node_modules`, tests importing `esbuild`/`typescript` fail with `Cannot find package`. Real
   Node fails identically, so this is parity, not a regression — but do not expect Bun to fetch
   them for you.

## What was not tested, and why

- **Skills that depend on native Node addons (`.node`, node-gyp).** Nothing in anatomy needs
  one; Bun's addon ABI support is out of scope for a build-script shim.
- **`npm`/`npx`/`pnpm`/`yarn`.** Absent from the shim PATH. A skill that shells out to a package
  manager is not covered by a `node` shim at all (Bun's own `bunx`/`bun install` would be the
  equivalent, unaddressed here).
- **`node --inspect`, `--prof`, `--trace-*`, `--cpu-prof` profiling/debug flags.** Dropped like
  other flags; not exercised.
- **Puppeteer/WebGL/PDF paths.** anatomy's `scripts/capture.mjs` and browser tests need real
  Chromium plus npm deps; they fail identically on Node in a dependency-free checkout, so a
  shim-vs-node comparison there would measure the environment, not Bun.
- **Interactive REPL, TTY detection, signal forwarding.** Not meaningful for a builder process.
- **Node versions below Bun's emulated level.** Unverifiable: `process.versions.node` is whatever
  Bun claims, so code that adapts its behaviour to `process.versions.node` gets Bun-level
  semantics, not real-Node per-version quirks.

## Layout

```
spike-node-shim/
  RESULT.md            this report
  run-all.sh           reproduces every row above (self-contained; clones anatomy if absent)
  bin/node             the shim (source above)
  bin/bun              symlink, created by run-all.sh
  fixture-skill/       SKILL.md + build.mjs + worker.mjs — Node-builtin-only build, exercised end-to-end
  anatomy/             wheresryan22/anatomy clone used as the "real skill" target (gitignored)
  work/                scratch output of run-all.sh (gitignored)
```

`fixture-skill/build.mjs` deliberately touches the surfaces a real build script uses —
`node:fs`, `node:path`, `node:url`, `node:crypto`, `node:zlib`, `node:http` (real loopback
round-trip), `node:worker_threads` (4 workers whose `workerData` feeds a sha256), and a nested
`child_process.execFileSync("node", …)` that must re-enter the shim.

# Working in this repo

## What matters here

The value of this project is its code, not what the code does today. When the code is well structured
and easy to extend, shipping a feature is cheap; when it is not, every feature costs more than the last.
So a change is judged first by what it does to the structure, and only then by whether the feature works.

This means you must not work in a "solve the problem at all costs" way. A change that makes the request
work but adds a duplicate, a special case, or a shortcut across package boundaries is a bad change, even
if every test passes. A smaller change that fits the design is better than a complete one that does not.

## Keep the user in the design loop

Before implementing a design, share the approach and the patterns you plan to reuse. Explain
which choices are open, what each would mean for the user, and what you recommend. Let the
user decide product and architecture questions before building on those decisions.

If the code reveals a constraint, show a concrete example and explain how it affects the next
extension. For example, if adding a page type requires editing a fixed list in the shell, show
where that coupling lives and discuss how a capability could register the type instead.
Keep investigating independent questions while waiting for the user's input.

## Update the user's running app

Work on `main` in the main checkout. For web changes, rebuild with `bun run build:web` and
verify the bundle served by the user's running app. A separate preview can help test the UI,
but it does not update the app the user has open.

## Make it right, not make it work

This code is open, and it is read and judged by people who never see the request it answered. Write
what you would be content to have read.

- If the only way to meet a request is a hack, refuse it. Say why it is a hack, and propose the right
  way, even when the right way is larger.
- Fix the cause, not what shows. When a request exposes a structural problem underneath it, name that
  problem first and stop there: a change that makes the symptom look better while the cause stays is
  worse than no change, because it hides the problem.
- Do not offer a workaround as the recommended option. If you list one at all, call it what it is.
- Independent work runs concurrently. Nothing waits on something it does not depend on: an awaited
  loop over independent units is a defect, not a simplification. The core must be able to run
  hundreds of ducks at once, so ordering is stated where it is required and never falls out of how a
  loop was written. Concurrency is bounded by limits the application sets, not by accident.

## Think about architecture first

Before writing any code, work out where the change belongs in the whole:

1. Read how the concept is already modelled. Find the package that owns it and the contracts it goes
   through.
2. Look for an existing implementation, type, or extension point that already does this or nearly does.
3. Decide where the change lives so that each rule has exactly one home.
4. Only then write the code.

If the request cannot be met cleanly within the current design, stop and say so. Describe the
conflict and propose the structural change; do not patch around it. Architecture decisions are made
with the user, not alone.

## Principles

**No duplication.** Each piece of knowledge (a rule, a type, a format, a constant, a piece of behavior)
is defined once. Before creating anything, search for an existing one and reuse it, extending it in place
if needed. Do not add a wrapper, entity, or abstraction that overlaps with one that exists. When you
find duplication while working, remove it as part of the change.

**SOLID.**
- Single responsibility: a unit has one reason to change.
- Open/closed: see below.
- Liskov substitution: any implementation of a contract works wherever the contract is expected, with
  no caller checking which one it got.
- Interface segregation: contracts are small and specific; no unit depends on methods it does not use.
- Dependency inversion: units depend on contracts, and receive their dependencies from above instead of
  constructing or importing concrete ones.

**Open/closed.** Add behavior by extending: a new plugin, a new implementation of a contract, a new
registered handler. Do not add behavior by editing existing units with new branches, flags, or
type checks. If a new case forces you to edit a `switch` or an `if` chain in existing code, the
extension point is missing; add the extension point, then add the case through it.

**Package-oriented architecture.** The code is a set of isolated packages, each with one clear purpose
that its name states.
- A package provides something; it is not a container for loosely related things. No `utils`, `common`,
  or `helpers` dumping grounds.
- Dependencies flow downward only. A package never imports a peer at its own level. When two peers need
  to work together, they communicate through dependency injection, events, or a contract defined in the
  layer below, and a package above them does the wiring.
- Shared types and schemas live in `packages/contracts`, which everything else compiles against. Plugins
  live in `plugins/`, clients in `apps/`.
- Every package is testable on its own, with its dependencies passed in.
- Policy (configuration, wiring, startup, deciding what to do on failure) belongs at the top, in the
  application. Lower packages take what they need as arguments and return errors to the caller.

**Locality of behavior.** The behavior of a unit should be as obvious as possible from reading only
that unit. Keep configuration, wiring, and the declaration of what happens next to where it is used.
Avoid behavior that is attached from a distance: hidden registration, global state, side effects on
import, or a handler in another file that changes what this code does. Abstract the implementation, not
the invocation: the call site should still show what is being done.

## When principles conflict

Removing duplication and separating concerns both move code away from where it is used, which works
against locality. Weigh them case by case: the farther a behavior sits from the unit it affects, the
more it costs. Share a rule that must stay the same everywhere; keep in place what is only similar by
coincidence.

## Before you call a change done

- Is there now more than one place that defines the same thing?
- Did you edit an existing unit where you could have extended through a contract?
- Does any package import a peer, or reach past a contract into a concrete implementation?
- Can a reader understand each unit you touched without opening other files?
- If someone adds the next variant of this feature, can they do it without touching what you wrote?

If any answer is wrong, fix the structure before finishing, or report it plainly if the fix needs a
design decision.

<!-- gortex:communities:start -->
## Codebase Overview (generated by Gortex)

- **Languages:** typescript (primary), , bash, contract, css, gitattributes, gitignore, go, html, image, javascript, js, json, markdown, mcp_config, pdf, rust, swift, text, toml, ts, tsx, yaml
- **Entry points:** `.agents/plans/duck-inbox/poc/gpui-kit/src/main.rs`, `.agents/plans/duck-inbox/poc/ink/scripts/smoke.tsx`, `.agents/plans/duck-inbox/poc/ratatui/src/main.rs`, `.agents/plans/duck-inbox/poc/spike-acp/spike.ts`, `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/scripts/capture.mjs`, `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/scripts/drive.mjs`, `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/scripts/print.mjs`, `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/scripts/turn-check.mjs`, `.agents/plans/duck-inbox/poc/tauri/src-tauri/build.rs`, `.agents/plans/duck-inbox/poc/tauri/src-tauri/src/main.rs`, `apps/desktop/src-tauri/build.rs`, `apps/desktop/src-tauri/src/main.rs`, `packages/app/scripts/probe-models.ts`
- **Most-referenced symbols:** `e` (2857 usages), `t` (1786 usages), `n` (1196 usages), `r` (891 usages), `push` (748 usages), `o` (670 usages), `u.str` (626 usages), `slice` (586 usages), `string2` (584 usages), `s` (565 usages)
- **Graph size:** 67645 nodes, 293548 edges
- **Breakdown:** 133 builtins, 39 constants, 210 contracts, 997 docs, 289 fields, 1251 files, 16615 functions, 65 generic_params, 107 images, 2663 imports, 426 interfaces, 17266 locals, 2262 methods, 10 modules, 20 packages, 16882 params, 2 resources, 2 strings, 1454 types, 6952 variables

## MANDATORY: Use Gortex MCP tools instead of Read/Grep/Glob

Gortex is running as an MCP server. You **MUST** prefer graph queries over file reads on every task in this repo — `search_symbols`, `find_usages`, `get_symbol_source`, `get_editing_context`, `smart_context`, `edit_symbol` / `edit_file` / `rename_symbol` / `batch_edit`. Hook posture is configurable; follow every Gortex hook instruction even when `Read` / `Grep` / `Glob` remain callable. The full per-tool catalog loads via `tools/list` — not restated here.

### Calibration: the graph narrows scope, source confirms behavior

The mandate above stands — but graph queries *narrow scope*, they do not *replace reading the implementation*. The graph tells you **where** the logic lives and **what** connects to it; the source tells you **how** it behaves. For the symbol you are about to change or depend on, read its full body with `get_symbol_source` — do not act on a one-line summary alone.

Be especially deliberate with **behavior-critical code** — database migrations, retry / fallback / error-recovery paths, compatibility shims, concurrency-sensitive sections, and the tests that pin them. For these, call `get_symbol_source` and read the real implementation; never pass `compress_bodies:true`, which elides exactly the branches that carry the risk. Reserve compressed bodies and graph summaries for breadth (surveying many symbols); use full source for the few you are about to commit to.

## Required workflow (every task on this repo)

These are not suggestions — run each step at the trigger.

1. Confirm the daemon is up with `index_health` (cheap liveness + scope). Call `graph_stats` only when you actually need node/edge counts or `per_repo` orientation — it returns a large payload and can block during warmup.
2. If `total_nodes` is 0, **call** `index_repository` with `"."` before anything else.
3. In multi-repo mode, **call** `get_active_project` to check scope; use `set_active_project` to switch.
4. Open a non-trivial task with `smart_context` for orientation. For a single known symbol or file, go straight to `search_symbols` / `get_symbol_source` — don't front-load `smart_context` before every read.
5. Before editing a file, **call** `get_editing_context` on it first.
6. Before changing any function signature, **call** `verify_change` to catch broken callers and interface implementors (cross-repo).
7. For any refactor, **call** `get_edit_plan` then `batch_edit` to apply atomically.
8. Verify with the project's real build/test. Reserve `check_guards` for guard-relevant changes and `get_test_targets` to find the tests covering a substantive change — not mechanically after every edit.

<!-- gortex:communities:end -->
## Community Skills

| Area | Description | Explore |
|------|-------------|---------|
| Poc Spike Real Provider 8 Dirs | 7608 symbols | `analyze(operation:"communities", id:"community-532")` |
| Render Json Render Src 20 Dirs | 1454 symbols | `analyze(operation:"communities", id:"community-1846")` |
| Anatomy Scripts 15 Dirs | 1314 symbols | `analyze(operation:"communities", id:"community-154")` |
| Capabilities Src If | 1255 symbols | `analyze(operation:"communities", id:"community-216")` |
| Capabilities Src 4 Dirs Request | 816 symbols | `analyze(operation:"communities", id:"community-218")` |
| Examples Turning Dial Push | 801 symbols | `analyze(operation:"communities", id:"community-133")` |
| 10 Dirs Defineproperty | 760 symbols | `analyze(operation:"communities", id:"community-1858")` |
| Examples Spot Plate 4 Dirs | 735 symbols | `analyze(operation:"communities", id:"community-103")` |
| Driver Claude Src P | 672 symbols | `analyze(operation:"communities", id:"community-556")` |
| Watcher Src 22 Dirs | 599 symbols | `analyze(operation:"communities", id:"community-1849")` |
| Src Lib 9 Dirs | 493 symbols | `analyze(operation:"communities", id:"community-14")` |
| Watcher Src Get Capability Test Group Test | 404 symbols | `analyze(operation:"communities", id:"community-1607")` |
| Src Rooms 9 Dirs | 348 symbols | `analyze(operation:"communities", id:"community-2022")` |
| Capabilities Src 2 Dirs Call | 328 symbols | `analyze(operation:"communities", id:"community-220")` |
| Open Tui Src Text | 297 symbols | `analyze(operation:"communities", id:"community-17")` |
| Gpui Kit Src Block View | 289 symbols | `analyze(operation:"communities", id:"community-9")` |
| Spike Node Shim Anatomy Pathof | 289 symbols | `analyze(operation:"communities", id:"community-33")` |
| 11 Dirs Charcodeat | 272 symbols | `analyze(operation:"communities", id:"community-1863")` |
| Capabilities Src 2 Dirs Authinternal | 260 symbols | `analyze(operation:"communities", id:"community-281")` |
| Examples Spot Plate 5 Dirs | 254 symbols | `analyze(operation:"communities", id:"community-1873")` |

<!-- gortex:communities:end -->

# Working in this repo

DUCCS (Ducks Under Central Command) is a plugin-first agent workbench: a core hosts "ducks" (agents)
in channels (`room` in the code), and web, desktop, terminal, command line and MCP clients drive it.

## Where things are

| Path | What it holds |
| --- | --- |
| `packages/contracts` | Shared types and schemas; everything else compiles against it |
| `packages/core`, `packages/engine-pi` | Rooms, ducks, operations and storage; the model engine |
| `packages/app` | Composition root: wires the core, plugins and settings |
| `packages/client`, `packages/ui` | Client protocol and shared React components |
| `plugins/*` | Capabilities, drivers, renderers and the duck market (`market/definitions/ducks`) |
| `apps/*` | `web`, `desktop` (Tauri), `tui`, `cli`, `mcp` |
| `tests/ducks`, `demo/` | Duck behaviour tests (`task test:ai`) and the example projects they work on |
| `docs/` | How the product works; start at `README.md` |
| `VERSION` | The version every build carries; changing it on `main` cuts a release |
| `scripts/` | Building the web app, core and command line, and publishing releases |
| `.github/workflows` | Nightly, tag, release, build and image pipelines (`docs/releasing.md`) |
| `install.sh` | Installs the command line on macOS and Linux (`docs/install.md`) |
| `plugins/updater` | `ducc update check` and `install` for a command line install |
| `packaging/` | Homebrew casks a release writes to the tap |
| `charts/`, `compose.yaml`, `Dockerfile` | Deployment |

Unit tests sit beside the code (`bun test --isolate`; `bun run typecheck`). Open work lives in `tk`
(`.tasks/`), not in TODO or report files. Plans in `.agents/plans/` are deleted once built.
`apps/desktop/src-tauri/core/` is built output; never read or edit it as source.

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


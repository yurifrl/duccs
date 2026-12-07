# `apps/desktop`

The Tauri v2 window the product runs in (§11, Stage 10). The shell holds no
product logic: it starts the core on a project folder, reads the one line the
core prints

```text
duck legion: http://127.0.0.1:<port>/?token=<token>
```

and sends the window to that address. The token is taken out of the line in
this process and never written to a file or put in the core's command line, so
it does not show in `ps`.

## Running it in development

From the repo root:

```sh
bun run dev:desktop            # the core from source, the shell in a dev build
bun run dev:desktop ~/project  # on a named project folder
```

A dev build compiles nothing: `src-tauri/src/lib.rs` starts the core as
`bun <repo>/packages/app/src/index.ts <project>` and the checkout's own
`plugins/` and `apps/web/dist` serve the app. Needs `bun` on `PATH` and a
healthy checkout. The folder to work in is the last one used (kept in the app
config folder), a folder named on the command line, or — on a first launch —
one chosen from the folder dialog. `File ▸ Open Folder…` (⌘O) opens another.

## Building it

```sh
bun run build:desktop
```

which is `bun run scripts/build-core.ts` and then `tauri build`. The first half
writes the bundle into `apps/desktop/src-tauri/core/`:

```text
core/
  duck-core-<target triple>   the compiled core (bun build --compile)
  plugins/                    the bundled plugins, in the form the core loads
  apps/web/dist/              the built React app
```

The compiled core is told its build root through `DUCK_CORE_ROOT`, a value
three folders below the bundle (nothing is created there: it is path
arithmetic, and the shell's `BUILD_ROOT` owns the value).

Quitting — the menu, ⌘Q, or a signal to the shell — stops the core with
SIGTERM and kills it after three seconds, so no core is left holding the
project's lock.

`tauri build` then carries `core/` as a resource of the app bundle, so a
release build starts the compiled core from its own resources and reads nothing
from the checkout. Artifact: `apps/desktop/src-tauri/target/release/bundle/macos/Duck Legion.app`.

Run the pieces on their own when checking a build:

```sh
bun run build:web                     # the app the core serves
bun scripts/build-core.ts             # the bundle above
DUCK_CORE_ROOT=apps/desktop/src-tauri/core/share/duck/root \
  apps/desktop/src-tauri/core/duck-core-<target triple> /tmp/scratch-project
```

## What is known to be limited

* **Plugins in a compiled core are packed, not installed.** Bun 1.4.4 does not
  resolve a package for a module it loads from disk when that package's
  `package.json` has an `exports` map, so the compiled core cannot load an
  unpacked plugin that imports `@duck/contracts` or `zod`. `build-core.ts`
  bundles each plugin's entry into one module (`src/index.ts` in the copy) and
  prints which plugins it could not bundle; those are copied as sources and the
  core refuses them, exactly as a source run would if they were broken. A
  plugin that imports a sibling file at run time through a bare specifier is
  subject to the same limit.
* **The compiled core needs `DUCK_CORE_ROOT`.** `scripts/build-core.ts`
  replaces `import.meta.dir` with `process.env.DUCK_CORE_ROOT` at compile time
  (`import.meta.dir` in a compiled binary is `/$bunfs/root`), so the shell sets
  it; a binary started by hand needs `<bundle>/share/duck/root` as shown above.
* **The app is a copy.** `apps/web/dist` is copied into the bundle, so rebuild
  the web app (`bun run build:web`) before `build:desktop` to ship a change.
* **The bundle is large** (~110 MB) because the core carries its own Bun
  runtime; the `.app` adds the webview assets Tauri bundles.
* **One process per project.** The core holds a lock on the project folder, so
  a second core on the same folder is refused; the shell shows the core's own
  message in the window.
* macOS is the only target built and checked here.

## Where the settings are

| Variable | Read by | Meaning |
| --- | --- | --- |
| `DUCK_CORE_BIN` | the shell | use this core executable instead of the bundled one, with the folder it sits in as the bundle |
| `DUCK_REPO_ROOT` | the shell | the checkout a dev build reads the core from |
| `DUCK_BUN` | the shell | the `bun` a dev build starts the core with (default `bun`) |
| `DUCK_CORE_ROOT` | the compiled core | the folder `repoRoot()` resolves the build root from |
| `DUCK_CORE_OUT` | `scripts/build-core.ts` | where to write the bundle (default `apps/desktop/src-tauri/core`) |

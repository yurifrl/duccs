# `apps/desktop`

The Tauri v2 shell starts the core and reads its launch line.

```text
ducc: http://127.0.0.1:<port>/?token=<token>
```

The shell sends the window to that address. The token is taken out of the line in
this process and never written to a file or put in the core's command line, so
it does not show in `ps`.

## Running it in development

Run this command from the repo root.

```sh
bun run dev:desktop   # the core from source, the shell in a dev build
```

The debug shell starts `bun <repo>/packages/app/src/index.ts`. Under
`bun run dev:desktop` and `bun run dev`, Vite serves the web app at
`DUCC_DEV_ORIGIN` (default `http://127.0.0.1:5317`), so edits to `apps/web` and
`packages/ui` appear as you save. That address needs no token in a browser. Restart after changing the core or the shell.
Plugin views come from the web release in `apps/web/dist`. Run `bun scripts/build-web.ts --development`
to prepare the app using cached tools without a download. If none are available,
the app starts with browser tools unavailable. The app uses `DUCK_DATA_DIR`
when set.

## Links

A link that asks for a new window (`target="_blank"`, `window.open`) opens in the default browser
when its address is `http` or `https`, and does nothing otherwise
([`links.rs`](src-tauri/src/links.rs)). The app never makes a second window.

## Title bar

On macOS the window buttons share a line with the page's header, which drags the window and zooms it
on a double click. The shell sets `--window-controls-inset` for the header's padding and grants the
core's address the two window commands that takes ([`titlebar.rs`](src-tauri/src/titlebar.rs)).
Windows and Linux keep their own title bar.

## Building it

```sh
bun run build:web
bun run build:desktop
```

The first command prepares a verified web release. Use `bun run build:web --offline`
when all locked compiler assets are already cached. The second command checks that
exact release, compiles the core and server plugins, and hands Tauri a verified
temporary generation: the `core/` resource on macOS and Windows, and the files under
`/usr/share/ducc/core` in a Linux package. Packaging must succeed before the
generation is selected. A failed package discards the temporary files and leaves
the previous selection intact. On macOS the app is under
`apps/desktop/src-tauri/target/release/bundle/macos/DUCCS.app`.

A release names its platform and its installers, as the
[Build workflow](../../.github/workflows/build.yml) does for each of them.

```sh
bun scripts/build-core.ts --desktop --target macos-arm64 --bundles app,dmg
```

The platforms are the `TARGETS` in
[`distribution.ts`](../../packages/contracts/src/distribution.ts). `--target` picks one and
`--bundles` picks its installers. The workflow builds each system on its own runner. The one
cross build is the Intel Mac, made on Apple silicon after `bun install --cpu="*"` installs
both chips' native packages. Naming a target, even
this machine's, puts Tauri's output under `src-tauri/target/<rust triple>/release/bundle`.
With `APPLE_SIGNING_IDENTITY` set, the build signs the core before it is counted
into the release and Tauri signs the app around it. With `TAURI_SIGNING_PRIVATE_KEY`
set, Tauri also writes the archive and the signatures an installed copy updates
itself with. [Releasing](../../docs/releasing.md) covers the rest.

```text
apps/desktop/src-tauri/core/
  current.json                        current and previous core release IDs
  releases/<core-id>/
    duck-core-<target triple>         compiled sidecar (.exe on Windows)
    VERSION                           the version this build carries
    plugins/                          server modules and named runtime files
    apps/web/dist/
      current.json                    paired web release ID
      releases/<web-id>/              app, views, workers, tools and notices
```

Each release ID covers its sorted file names, sizes and digests. The app reads a
fresh selection at navigation. Open windows continue to load assets from the
generation selected at launch. Run `bun run rollback:web` and reload to select
the prior verified web release. Run `bun run rollback:core` to reselect the
previous local sidecar. Installed apps carry their own copy.

## Checking a release

```sh
bun run check:release
```

This offline check builds a pair under a temporary directory, exercises failed
publication and verifies the running sidecar's assets. It needs the cached tools.
Use `bun run check:release --web apps/web/dist` to check an existing web
release on another host. The check starts the compiled core, injects a broken
plugin, a missing shared import and a duplicate import map into separate
builds, compares every served asset with its digest and restarts the same
installation.

### Platform coverage

A plain `bun run build:desktop` makes the macOS `.app`, the one bundle the
[Tauri configuration](src-tauri/tauri.conf.json) names. The Build workflow makes
a disk image for macOS, a deb and an AppImage for Linux and an installer for
Windows, each for x64 and arm64.

A Linux package keeps the core under `/usr/share/ducc/core`, and the shell finds it from its
own program in `/usr/bin`. It is not under `/usr/lib` with Tauri's resources, because the tool
that builds an AppImage rewrites every program there and the compiled core does not survive
that (`LINUX_CORE` in [`build-core.ts`](../../scripts/build-core.ts), `CORE_SHARE` in
[`lib.rs`](src-tauri/src/lib.rs)).

The measurements below were taken before these installers existed.
Web release `5b4f6c58` served 198 verified files (165,785,860 bytes) on macOS
arm64 and Linux 6.18.35 aarch64 with Bun 1.4.4. The compiled cores were
`df09149e` and `2664c92b`, respectively. Both passed restart verification and
preserved their selections after three failed publications. The offline Linux container
had two CPUs and 3 GiB of memory. It lacked a browser, Rust and the desktop
build tools, so it says nothing about Linux packaging or browser behavior.

Browser coding tools are experimental. The packaged tests use a disposable
Chrome profile, check captured requests against the app origin and use
`pgrep` to sample the core’s children every 100 ms. Short-lived processes and
worker-internal requests can escape those observations. See the
[browser test results](../../plugins/coding/README.md#measurement-boundary) for what is still unmeasured.

### Starting a selected sidecar

A compiled core reads its plugins and web release from the folder it sits in, so
a particular sidecar starts by its path alone.

```sh
bun scripts/build-core.ts
out="${DUCK_CORE_OUT:-apps/desktop/src-tauri/core}"
id="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).current)' "$out/current.json")"
DUCK_DATA_DIR="$(mktemp -d)" "$out/releases/$id"/duck-core-*
```

## Updates

A packaged build is told which feed names the build that replaces it: the build
script stamps the feed's address and the public key into the shell's
configuration, as it stamps the version. A checkout and a debug build are stamped
with neither and never ask.

The app's page shows a control at the bottom of its rail while a newer build
exists, and installs that build when the person presses its button. A failed
install can be tried again. Once the new build is downloaded and verified, the shell stops
the shared core (`--stop-shared-core`) before replacing the app, which cuts off terminal chats
and MCP sessions and interrupts a duck's answer. It reaches
the shell through two commands, `update_check` and `update_install`. They are
the only commands web content may call, and the shell grants them at run time to
the one address it opened ([`update.rs`](src-tauri/src/update.rs)). A page a duck
published answers on another port and is granted nothing. On macOS,
**Check for Updates…** in the app menu asks the same question with system
dialogs, which still work when a build's page does not. A copy that runs from
`/nix/store` is told that a newer build exists and is left for Nix to replace.

## Runtime files

The compiled core carries Bun. Each bundled plugin supplies a required server
entry, compiled as `src/index.js` to avoid resolving workspace packages at
runtime. Declare runtime data in the plugin package's `files` list and server
worker entry points in `ducc.workers`. Its browser view lives in the paired web
release. A missing or broken entry stops packaging.

In a compiled binary `import.meta.dir` points at Bun's virtual filesystem, so the
build replaces it with the value of `DUCK_CORE_ROOT`, and the program sets that from
its own location as it starts. The launcher connects to a shared core
for each data folder. Closing the last connection lets that core finish its
work and release the lock.

## Where the settings are

| Variable | Read by | Meaning |
| --- | --- | --- |
| `DUCK_CORE_BIN` | the shell | use this core executable instead of the bundled one, with the folder it sits in as the bundle |
| `DUCK_REPO_ROOT` | the shell | the checkout a dev build reads the core from |
| `DUCK_BUN` | the shell | the `bun` a dev build starts the core with (default `bun`) |
| `DUCK_CORE_ROOT` | the compiled core | where it looks for its bundle instead of beside itself: a folder three levels below the bundle, which need not exist |
| `DUCK_WEB_OUT` | web and core build scripts | web release directory for isolated builds (default `apps/web/dist`) |
| `DUCK_CORE_OUT` | `scripts/build-core.ts` | where to write the bundle (default `apps/desktop/src-tauri/core`) |

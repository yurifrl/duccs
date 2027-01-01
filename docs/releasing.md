# Releasing DUCCS

Every push to `main` publishes a nightly build. Changing the `VERSION` file publishes a
release. Both are built by the same workflow, and an installed copy finds the build that
replaces it without anyone telling it. [Installing DUCCS](install.md) is the page for people
who use these builds.

## Versions

`VERSION` at the root holds the version, as `X.Y.Z`. It is the only place the version is
written: the core reads it from its own bundle, the build stamps it into the desktop app, and
a plugin's `appVersion` range is checked against it.

A build of `main` between releases is named `X.Y.Z-nightly.<UTC minute>`, for example
`0.3.0-nightly.202612311530`. The base is the release it follows and the minute orders it
against every other build of `main`. The plugin check compares a nightly as the release it
belongs to, so a nightly of 0.3.0 loads every plugin 0.3.0 loads. The naming and what follows
from it are in [`version.ts`](../packages/contracts/src/version.ts), and every workflow gets
the version of its build from [`scripts/version.ts`](../scripts/version.ts).

## A nightly, on every push

The [Nightly workflow](../.github/workflows/nightly.yml) runs on each push to `main`.

1. It compares `main` with the commit the last successful nightly built. If nothing an
   installer contains changed (documentation, the chart, the duck tests), it builds nothing.
   A newer push replaces a nightly that is still building, and waits for one that is
   already publishing.
2. It names the build once and calls the [Build workflow](../.github/workflows/build.yml).
3. It publishes the result as the release tagged `nightly`, replacing the files of the
   build before. The tag is moved to the commit that was built, and the notes list the commits
   since the previous nightly.
4. With the release published, it writes the nightly Homebrew cask, `yurifrl-duccs@nightly`, to
   [yurifrl/homebrew-casks](https://github.com/yurifrl/homebrew-casks). Without
   `HOMEBREW_TAP_TOKEN` it warns and skips the cask, and the nightly is still published.

Only `main` is published: running the workflow by hand on a branch builds it and stops there.
A run of a commit older than the published nightly fails without publishing, so running an old
run again cannot move anyone back. A first publish that died while uploading leaves a draft,
which the next publish fills and publishes.

The `nightly` release is marked as a prerelease, so GitHub's "latest release" is always the
newest numbered one.

## A release, when `VERSION` changes

1. Run `bun run release` on `main`. It picks the next version from the commits since the last
   release: one marked breaking (`feat!:`) moves the first number, a `feat` the second, anything
   else the third. `bun run release 1.2.0` names the version, and `major`, `minor` or `patch`
   names the number to move. It writes `VERSION` and the places that quote the release, commits
   them as `chore(release): X.Y.Z` and pushes. `--dry-run` shows what it would do. It refuses
   when the last build of `main` failed, because the release is built the same way and would
   leave a tag with nothing published. In an agent session, the `release` skill commits the
   session's work first and then runs it.
2. The [Tag workflow](../.github/workflows/tag.yml) creates the tag `vX.Y.Z` and starts the
   Release workflow and the [image workflow](../.github/workflows/image.yml) for it. A tag
   created by a workflow starts nothing by itself, which is why both are started by name.
3. The [Release workflow](../.github/workflows/release.yml) builds the tag and publishes the
   GitHub Release. The notes are the commits since the release before, grouped by their type.
4. The same workflow then points the two package managers at the release. It writes the
   pinned Homebrew cask, `yurifrl-duccs`, to
   [yurifrl/homebrew-casks](https://github.com/yurifrl/homebrew-casks). And it records the
   address and hash of each Linux file in `packaging/nix/sources.json`, which is what the
   flake's packages are built from: in the release's own tag, and on `main`.

Pushing a `v*` tag by hand starts the same release.

After publishing, the Release workflow moves the tag `vX.Y.Z` once, to one commit past the commit that
was built. That commit adds only this release's `packaging/nix/sources.json`, which records the built
commit: the hashes exist only after the build, and with them in the tag
`nix run github:yurifrl/duccs/vX.Y.Z` runs release X.Y.Z.

A published numbered release's files stay as they are. A rebuild is not byte-identical
(signatures and timestamps differ), so replacing them would break the checksums already in
Homebrew and in `sources.json`, including the ones older commits pin. Running the Release
workflow for a published tag builds nothing, uploads nothing and leaves the notes; it only
points the package managers at what is published, taking their checksums from the release's
own `SHA256SUMS`. A step that failed after publishing, such as writing the cask with a
missing tap token, is fixed by running it again. A release still in draft, left by a job that
died while uploading, is built, filled and published.

A Tag run that failed can be run again. It keeps a tag that already names its commit, or was sealed from it, starts
the image again, and starts the release unless it is already published.

An older tag can be released without moving anyone back. Only the newest numbered
release becomes GitHub's latest one, writes the pinned cask and moves the Nix packages.
Releases of different tags do not wait for each other.

## What a build holds

The Build workflow makes every installer and command line archive of one commit under one version. The web release
is built once and handed to each platform, which compiles the core for itself and packages
the app around it. The platforms and file names are listed in
[`distribution.ts`](../packages/contracts/src/distribution.ts).

| File | What it is |
| --- | --- |
| `DUCCS-macos-arm64.dmg`, `DUCCS-macos-x64.dmg` | Signed and notarized disk images |
| `DUCCS-macos-*.app.tar.gz` | The app alone, which an installed copy replaces itself with |
| `DUCCS-linux-x64.AppImage`, `DUCCS-linux-arm64.AppImage` | AppImages |
| `DUCCS-linux-x64.deb`, `DUCCS-linux-arm64.deb` | Debian packages |
| `DUCCS-windows-x64-setup.exe`, `DUCCS-windows-arm64-setup.exe` | Windows installers |
| `ducc-macos-*.tar.gz`, `ducc-linux-*.tar.gz` | The command line, for x64 and arm64 |
| `latest.json` | The build's version, its notes and a signed entry for every file a copy can install |
| `SHA256SUMS` | Checksums of all of the above |

The Windows installers are not signed with a Windows certificate, so Windows warns before
it runs one.

A Linux package keeps the core under `/usr/share/ducc/core`, not with Tauri's other resources
under `/usr/lib`. The tool that builds an AppImage rewrites every program under `/usr/lib`, and
the core, which Bun compiled, does not survive that. The build script and the shell name the
same folder: `LINUX_CORE` in [`build-core.ts`](../scripts/build-core.ts) and `CORE_SHARE` in
[`lib.rs`](../apps/desktop/src-tauri/src/lib.rs).

[`release-assets.ts`](../scripts/release-assets.ts) collects a platform's installers. For the
macOS and Linux ones it first checks that the core they packed is the one that was built, and
stops the release if it is not. It does not check the Windows installer.

The Intel Mac build is made on Apple silicon, so that job installs both chips' native packages
with `bun install --cpu="*"`.

Run the Build workflow by hand to get a commit's installers as run artifacts without
publishing anything.

```sh
gh workflow run build.yml -f version=0.3.0 -f ref=main
```

## Command line

Each release and nightly publishes `ducc-<target>.tar.gz` for macOS and Linux, on x64 and
arm64. [`build-cli.ts`](../scripts/build-cli.ts) compiles one program with the same web release
and plugins as the desktop app, and signs the archive with the key that signs desktop updates.
Windows gets the desktop installer alone.

[`install.sh`](../install.sh) downloads the archive for the machine from the stable release, or
from the nightly one with `--nightly`. It checks the file against `SHA256SUMS`, unpacks it into
`~/.local/lib/ducc/releases/<id>/`, points `~/.local/lib/ducc/current` at it and links
`~/.local/bin/ducc` to the program there. The script is read from `main`, not from a release.

`ducc update check` and `ducc update install` come from the
[updater plugin](../plugins/updater/src/install.ts). Installing checks the archive's signature
and version, adds the build beside the old one and moves `current`. Running processes keep
their build, and the next start uses the new one.

The command answers for the copy it was typed into and asks no core: the core that owns the
data folder is shared, and may have been started by the desktop app, which is another copy.
The app's page asks the same updater through the core that serves it.

## How an installed copy updates

A build knows its channel from its own version. A release reads
`releases/latest/download/latest.json` and a nightly reads
`releases/download/nightly/latest.json`. A copy never changes channel by itself: install
the other build to switch.

The desktop app asks its feed when it opens and every half hour after. While a newer build
exists, a control stays at the bottom of the rail. Pressing it shows what changed and
installs the build. Nothing is installed until then, and a failed install can be tried again.
The app in a browser shows the same control for a command line install.

The desktop app downloads and verifies the build first, then stops the background core and
replaces itself, so the window comes back on the new build. Connected terminal chats and MCP
sessions are cut off, and a duck in the middle of an answer is interrupted.

| Installed from | What installing an update does |
| --- | --- |
| The disk image, or a Homebrew cask | Replaces the app and restarts it. The casks say the app updates itself, so `brew upgrade` leaves it alone unless given `--greedy`. |
| The AppImage | Replaces the AppImage file and restarts it. |
| The deb | Installs the new package, asking for an administrator's password. |
| The Windows installer | Runs the new installer and restarts the app. |
| Nix (the app runs from `/nix/store`) | Nothing. The control says a newer build exists and leaves the copy to Nix. |
| `install.sh` | Adds the new build, which the next start uses. |

Every file a copy can install is signed with one key, and the signature names the version
it was made for. A copy carries the public half of that key and refuses anything the private
half did not sign, or that was signed for another version than the feed claims. See
[the desktop app's updates](../apps/desktop/README.md#updates) for how the page reaches the
part of the app that does the replacing.

## Repository configuration

The workflows read one variable and seven secrets from the repository's settings.
[The release-secrets page](html/release-secrets.html) walks through getting each of them.

| Name | Kind | Used for |
| --- | --- | --- |
| `DEVELOPER_ID_APPLICATION` | variable | The name of the Developer ID identity that signs the macOS app |
| `MACOS_SIGNING_P12_BASE64`, `MACOS_SIGNING_P12_PASSWORD` | secrets | That identity's certificate and key |
| `ASC_API_KEY_P8_BASE64`, `ASC_KEY_ID`, `ASC_ISSUER_ID` | secrets | The App Store Connect key that notarizes the app and the disk image |
| `TAURI_SIGNING_PRIVATE_KEY` | secret | The private half of the key updates are signed with |
| `HOMEBREW_TAP_TOKEN` | secret | Writing the casks to the tap. Only a release needs it: a nightly without it publishes and skips its cask. |

A macOS build checks its signing values after it has installed its tools and fetched the web
release, and stops at the first one that is missing. It names one at a time, so a second run
may name the next. Nothing is published unless every platform built.

Keep a copy of the update key outside GitHub. Every installed copy trusts that one key, so
if the private half is lost, no copy can be updated again without being reinstalled by hand.

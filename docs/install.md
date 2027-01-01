# Installing DUCCS

There are two things to install: the desktop app and the command line. They are separate
downloads. You can have both.

## Not there yet

No stable release has been cut yet, and no build is published. The links and commands below
work once a build is. Each Homebrew cask arrives with the first build it installs: the nightly one with the first nightly, the stable one with the first release.

## Stable or nightly

A stable build is a numbered release. A nightly is a build of `main`, replaced after each push
that changes what an installer holds. Nightly builds get changes first and are less settled.

A copy stays on the channel it was installed from. To switch, install the other build.

## Desktop app

| Platform | File |
| --- | --- |
| macOS 13 or newer, Apple silicon | `DUCCS-macos-arm64.dmg` |
| macOS 13 or newer, Intel | `DUCCS-macos-x64.dmg` |
| Windows, x64 | `DUCCS-windows-x64-setup.exe` |
| Windows, arm64 | `DUCCS-windows-arm64-setup.exe` |
| Debian and Ubuntu, x64 | `DUCCS-linux-x64.deb` |
| Debian and Ubuntu, arm64 | `DUCCS-linux-arm64.deb` |
| Other Linux, x64 | `DUCCS-linux-x64.AppImage` |
| Other Linux, arm64 | `DUCCS-linux-arm64.AppImage` |

Download a file from one of these addresses, with its name in place of `<file>`.

```text
stable   https://github.com/yurifrl/duccs/releases/latest/download/<file>
nightly  https://github.com/yurifrl/duccs/releases/download/nightly/<file>
```

Each release also has `SHA256SUMS`, to check a download against.

- macOS: open the disk image and move DUCCS to Applications. The app is signed and notarized.
- Windows: run the installer. It has no Windows certificate, so Windows warns before it runs.
- Debian and Ubuntu: `sudo apt install ./DUCCS-linux-x64.deb`, with the name of your file.
- AppImage: `chmod +x` the file, then run it.

## Homebrew

The casks install the desktop app on macOS.

```sh
brew install --cask yurifrl/casks/yurifrl-duccs          # stable
brew install --cask yurifrl/casks/yurifrl-duccs@nightly  # nightly
```

The two conflict, so only one can be installed at a time.

## Command line

One program, `ducc`, holds the commands, the terminal chat, the MCP server and the app in your
browser. It is built for macOS and Linux, on x64 and arm64. On Windows, use the desktop app.

```sh
curl -fsSL https://raw.githubusercontent.com/yurifrl/duccs/main/install.sh | sh
curl -fsSL https://raw.githubusercontent.com/yurifrl/duccs/main/install.sh | sh -s -- --nightly
```

The script downloads the archive for your machine, checks it against `SHA256SUMS` and installs it:

- `~/.local/lib/ducc/releases/<id>/` holds each installed build.
- `~/.local/lib/ducc/current` links to the build in use.
- `~/.local/bin/ducc` runs that build.

Set `DUCC_INSTALL` or `DUCC_BIN` to use other folders. If the script says the `bin` folder is
not on your `PATH`, add it. The script does not install on NixOS.

```sh
ducc web      # open the app in your browser
ducc --help   # list the commands
```

To remove it, delete `~/.local/lib/ducc` and `~/.local/bin/ducc`.

## Updates

| Installed with | How it updates |
| --- | --- |
| Disk image, Windows installer, deb, AppImage | In the app |
| Homebrew cask | In the app. `brew upgrade` skips it unless you pass `--greedy`. |
| Nix | Through Nix. The desktop app only says that a newer build exists. |
| `install.sh` | `ducc update install`, or the update control in `ducc web` |

In the app, a control appears at the bottom of the rail when a newer build exists. It shows
what changed. Nothing is installed until you press the button. If the install fails, you can
try again. Updating a deb asks for an administrator's password.

"Update and restart" restarts everything: connected terminal chats and MCP sessions are cut off
and must be started again, and a duck in the middle of an answer is interrupted.

For the command line:

```sh
ducc update check
ducc update install
```

The new build starts the next time DUCCS does. Running processes keep the build they started
with. [Releasing](releasing.md) explains how updates are signed and checked.

## NixOS

The flake packages a release's own files and runs them unchanged inside an FHS environment.

```sh
nix run github:yurifrl/duccs                            # the desktop app
nix profile install github:yurifrl/duccs#ducc-desktop   # keep the desktop app
nix profile install github:yurifrl/duccs#ducc           # the command line
```

In a system flake, add `github:yurifrl/duccs` as an input and take
`packages.${system}.ducc-desktop` or `packages.${system}.ducc` from it.

The packages follow stable releases and appear with the first one. They update when you
update the flake input. The app still shows when a newer build exists, and says that Nix
installs it.

To follow nightlies on NixOS, or to update from inside the app, run the AppImage instead: set
`programs.appimage = { enable = true; binfmt = true; };` in the system configuration, make the
file executable and start it. Keep the file in a folder you can write to, because the app
replaces that file when it updates. A system with no desktop also needs
`hardware.graphics.enable = true;`. Each version you run stays unpacked under
`~/.cache/appimage-run`, about 530 MB each; delete old folders there to free the space.

Both ways were checked in containers only: the packages build, and the app opens its window
on a virtual display from the package and from the AppImage. Neither has been run on a NixOS
desktop yet, and an update from a published feed has not been run there either.

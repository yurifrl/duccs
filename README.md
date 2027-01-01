<div align="center">
  <img src="apps/desktop/src-tauri/icons/icon.svg" width="104" alt="">
  <h1>DUCCS</h1>
  <p><b>An AI workspace for learning. It works on what you understand, not on your code.</b></p>
  <p>
    <a href="#install">Install</a> ·
    <a href="#what-it-does">What it does</a> ·
    <a href="#first-five-minutes">First five minutes</a> ·
    <a href="#docs">Docs</a>
  </p>
</div>

Most AI coding tools take the task off your hands. DUCCS is for the times you want to keep it:
you are learning a language, working through an algorithm, or trying to understand code you
did not write.

You open a folder and invite a few **ducks** into a channel. A duck is an AI agent with one
small job. The built-in ones explain, draw the idea, build examples you can run and change,
and then ask you a question to see whether it landed. They are told to nudge you toward the
answer and to leave the solution to you. A duck reads only what you share with it, and
changing a file takes a permission you grant on purpose.

<img src="docs/readme/demo.webp" alt="The app in use: a learner's question, a drawing that animates, the duck's question back, the program run in the Files view, a page stepped through row by row, and the duck library.">

<p align="center"><i>One question from start to finish: the tutor's drawing, its question back,
the program running, a page to step through, and the ducks behind it.</i></p>

## What it does

### They explain, then ask you back

Asked why a hash lookup is O(1) and a scan is O(n), the C++ tutor draws both, counts the
work, and ends with a question for you. Your answer tells it what to explain next.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/asks-back-dark.webp">
  <img src="docs/readme/asks-back-light.webp" alt="A C++ file and its output on the left. On the right a duck's drawing compares a scan with a hash lookup, lists two caveats and ends with a question for the learner.">
</picture>

### Ducks answer with something you can see

Ask a question and a duck can draw the idea, lay out a table, or build a small page you step
through. This one walks an input through the algorithm, one step per click.

<img src="docs/readme/interactive-page.webp" alt="A page a duck built: a step button, the values seen so far, and a table tracing each step of the algorithm.">

### They notice what you save, and ask instead of fixing

Link a folder and choose the files to watch. When you save, ducks read the change and say the
one thing worth noticing, as a note beside the line it is about.

<img src="docs/readme/react-to-save.webp" alt="A one-line change to a loop, shown as a diff. Two ducks each attach a question to the condition the change made redundant.">

### Run the program where you talk about it

The Files view compiles and runs C, C++, Rust and Zig inside the window, with a debugger and
views of memory and the heap. It needs no compiler on your machine and no model key.

<img src="docs/readme/run-and-inspect.webp" alt="The Files view: a linked folder, the editor with main.cpp, and the program's output after a run.">

### Ducks are yours to shape

A duck is a short YAML file: who it is, what it may do and which files it cares about. Eight
come built in, among them a pair programmer that nudges, a C++ tutor, and ducks that keep a
canvas or a page for the channel. Customize a copy, write your own, or add more from a
marketplace.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/duck-library-dark.webp">
  <img src="docs/readme/duck-library-light.webp" alt="The duck library, listing the eight built-in ducks with what each one does.">
</picture>

## Install

### Desktop app

| | Stable | Nightly |
| --- | --- | --- |
| **macOS**, Apple silicon | [dmg](https://github.com/yurifrl/duccs/releases/latest/download/DUCCS-macos-arm64.dmg) | [dmg](https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-macos-arm64.dmg) |
| **macOS**, Intel | [dmg](https://github.com/yurifrl/duccs/releases/latest/download/DUCCS-macos-x64.dmg) | [dmg](https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-macos-x64.dmg) |
| **Windows**, x64 | [installer](https://github.com/yurifrl/duccs/releases/latest/download/DUCCS-windows-x64-setup.exe) | [installer](https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-windows-x64-setup.exe) |
| **Windows**, arm64 | [installer](https://github.com/yurifrl/duccs/releases/latest/download/DUCCS-windows-arm64-setup.exe) | [installer](https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-windows-arm64-setup.exe) |
| **Linux**, x64 | [AppImage](https://github.com/yurifrl/duccs/releases/latest/download/DUCCS-linux-x64.AppImage) · [deb](https://github.com/yurifrl/duccs/releases/latest/download/DUCCS-linux-x64.deb) | [AppImage](https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-linux-x64.AppImage) · [deb](https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-linux-x64.deb) |
| **Linux**, arm64 | [AppImage](https://github.com/yurifrl/duccs/releases/latest/download/DUCCS-linux-arm64.AppImage) · [deb](https://github.com/yurifrl/duccs/releases/latest/download/DUCCS-linux-arm64.deb) | [AppImage](https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-linux-arm64.AppImage) · [deb](https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-linux-arm64.deb) |

**Stable** is a numbered release. **Nightly** is rebuilt from `main` on every push, so it has
the newest work and can break.

> **Nothing is published yet.** The first builds are on their way. Until they are out, the links
> above and the commands below find nothing.

With Homebrew on macOS:

```sh
brew install --cask yurifrl/casks/yurifrl-duccs@nightly   # or yurifrl-duccs for stable
```

[The install guide](docs/install.md) covers each installer, NixOS and checking a download.

### Updates

DUCCS looks for a newer build of the kind you installed. When there is one, a mark appears at
the bottom left of the window and stays until you update. Click it to read what changed and
install it. Nothing installs unless you ask. Updating restarts everything: a terminal chat or an
agent connected to DUCCS is cut off and has to be started again. A copy installed with Nix is
updated by Nix.

### Command line (optional)

```sh
curl -fsSL https://raw.githubusercontent.com/yurifrl/duccs/main/install.sh | sh
```

This installs one program, `ducc`, for macOS and Linux. It is the command line, a terminal
chat (`ducc tui`), an MCP server for other agents (`ducc mcp`) and the app in your browser
(`ducc web`). Add `-s -- --nightly` to the line above for builds of `main`. `ducc update check`
tells you when a newer build is out and `ducc update install` moves to it. The
[reference](docs/clients.md) has every command and key.

## First five minutes

1. Open DUCCS and create a channel.
2. In **Settings → Providers and API keys**, save a key for a model provider. You can skip
   this and still edit, run and debug in Files.
3. In **Files**, link a folder or a single file, and choose what the ducks may watch.
4. In **Channel ducks**, pick who joins.
5. Ask something, or save a change and see who speaks up.

## Build from source

```sh
git clone https://github.com/yurifrl/duccs && cd duccs
bun install
bun run dev            # build the web app with the tools you have and start the core
bun run test           # every package's tests
bun run typecheck      # every package's types
```

DUCCS is one Bun workspace: shared contracts, a core that hosts the ducks, plugins that give
them abilities, and the clients. [AGENTS.md](AGENTS.md) maps the folders and says how changes
are judged here. [Desktop packaging](apps/desktop/README.md) and
[how a release is made](docs/releasing.md) have their own pages.

## Docs

- [Install, updates and nightlies](docs/install.md)
- [Build, debug and discuss a program](docs/coding.md)
- [Ducks and the marketplace](docs/duck-files.md)
- [The command line, the terminal chat and MCP](docs/clients.md)
- [Storage, files and provider keys](docs/storage.md)
- [Write a plugin](docs/plugin-authoring.md)
- [Self-host DUCCS](docs/deployment.md), with a [Helm chart](charts/duccs/README.md)
- [How it is designed](docs/design.md)

## Why ducks

Explaining a problem out loud to a rubber duck is often enough to see the answer. These
ducks answer back, and they would still rather you found it yourself. DUCCS stands for Ducks
Under Central Command.

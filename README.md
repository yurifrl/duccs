# DUCC: Ducks Under Central Command

Ducks read your code and help you think: they explain, render diagrams, ask questions, and never write
your code for you. Design and decisions live in `.agents/plans/duck-inbox/`.

## Layout

One Bun workspace. `packages/contracts` holds the shared types and Zod schemas every other package
compiles against. `packages/core`, `packages/app`, `packages/engine-pi` and `packages/ui` follow; plugins
live under `plugins/`, clients under `apps/`.

## Commands

```sh
bun install
bun run dev            # the core and the web app; the data folder is per user
bun test               # every package's tests
bunx tsc --noEmit -p packages/core   # any package typechecks the same way
```

The app keeps its data in one folder per user: `~/Library/Application Support/DUCC` on macOS,
`%APPDATA%/DUCC` on Windows, and `$XDG_DATA_HOME/ducc` (else `~/.local/share/ducc`)
elsewhere. `DUCK_DATA_DIR` names a different folder, which is what a test or a second install does.
There is no project folder: a room watches full paths anywhere on the computer.

## Provider keys

A provider gets its key one of two ways. Open Providers, pick the provider, and paste the key into its
**key** section: it is kept in the operating system's secret store (macOS Keychain, Windows Credential
Manager, libsecret through `secret-tool` on Linux), never in a file the app writes, and a key saved
there wins over an environment variable of the same provider. Otherwise start the app with the variable
the provider reads (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, …); the key section names the one in use,
and a computer with no secret store says so and runs on environment keys alone.

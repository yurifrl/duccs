# Duck Legion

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

The app keeps its data in one folder per user: `~/Library/Application Support/Duck Legion` on macOS,
`%APPDATA%/Duck Legion` on Windows, and `$XDG_DATA_HOME/duck-legion` (else `~/.local/share/duck-legion`)
elsewhere. `DUCK_DATA_DIR` names a different folder, which is what a test or a second install does.
There is no project folder: a room watches full paths anywhere on the computer.

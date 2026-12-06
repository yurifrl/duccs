# Duck Legion

Ducks read your code and help you think: they explain, render diagrams, ask questions, and never write
your code for you. Design and decisions live in `.agents/plans/duck-inbox/`.

## Layout

One Bun workspace. `packages/contracts` holds the shared types and Zod schemas every other package
compiles against. `packages/core`, `packages/app`, `packages/engine-pi` and `packages/ui` follow; plugins
live under `plugins/`, clients under `apps/`.

Only `packages/contracts` exists so far.

## Commands

```sh
bun install
bun test packages/contracts
bunx tsc --noEmit -p packages/contracts
```

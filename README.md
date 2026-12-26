# DUCC: Ducks Under Central Command

Ducks explain code, draw diagrams and ask questions in a shared chat. You choose which files
they can read or change. Use [the coding workspace](docs/coding.md) to build, run and debug
a program in your browser, even with no watches or model credentials.

## Layout

One Bun workspace. `packages/contracts` holds the shared types and Zod schemas every other package
compiles against. `packages/core`, `packages/app`, `packages/engine-pi` and `packages/ui` follow; plugins
live under `plugins/`, clients under `apps/`.

## Commands

```sh
bun install
bun run dev            # rebuild the UI with locally available tools and start the core
bun run build:web      # install and verify the full browser toolchain
bun run check:operations  # check the capability SDK, grant migration and command surfaces
bun test               # every package's tests
bunx tsc --noEmit -p packages/core   # any package typechecks the same way
```

The app keeps its data in one folder per user: `~/Library/Application Support/DUCC` on macOS,
`%APPDATA%/DUCC` on Windows, and `$XDG_DATA_HOME/ducc` (else `~/.local/share/ducc`)
elsewhere. `DUCK_DATA_DIR` names a different folder, which is what a test or a second install does.
Link folders or individual files in **Files**. Each chat has its own watches and duck access.
To give a duck write access, review both its tool grants and its permissions on the link.

See [duck files and grant settings](docs/duck-files.md), [plugin authoring](docs/plugin-authoring.md)
and [desktop packaging](apps/desktop/README.md). The [designs](docs/designs/) describe the
contracts and release criteria.

## Provider keys

A provider gets its key one of two ways. Open Providers, pick the provider, and paste the key into its
**key** section: it is kept in the operating system's secret store (macOS Keychain, Windows Credential
Manager, libsecret through `secret-tool` on Linux), never in a file the app writes, and a key saved
there wins over an environment variable of the same provider. Otherwise start the app with the variable
the provider reads (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, …); the key section names the one in use,
and a computer with no secret store says so and runs on environment keys alone.

## One core for web, desktop, CLI and MCP

Run any of these commands from the checkout after `bun install`. They work with the app closed.

```sh
bun run cli                       # quick start
bun run cli --help                # available commands
bun run cli room create "Review"
bun run cli room list --format json
```

For other inputs, check the operation's schema with `--help`. The CLI accepts JSON
as an argument or on stdin. Replace ROOM with a room ID.

```sh
bun run cli message post --help
bun run cli message post ROOM "Hello"
bun run cli room create --json '{"name":"Empty room","duckIds":[]}'
printf '%s' '{"roomId":"ROOM","text":"Hello"}' | bun run cli message post --json -
```

`--format json` writes one `{ok:true,payload}` or `{ok:false,error:{code,message}}` result
to stdout. Exit codes are 0 for success, 1 for failure, 2 for usage and 3 for a refused
operation. Help includes loaded plugins when connected and shows bundled commands offline.

A standalone CLI command opens the local core in its own process and closes it after the
call. The MCP, web and desktop launchers start a shared core on demand. Clients using
the same data folder attach automatically over a private local socket. Only a web or
desktop launcher starts the browser server. The core stops after the last launcher or
client exits and outstanding work finishes. Keep `duck.lock` private. It holds
the local connection key. If an older app already owns the folder, restart it once.

`DUCC_URL` is an optional override for a specific authenticated loopback session. The CLI
accepts `--local` to ignore that override or `--connect` to require a running session.

### Inbound MCP over stdio

Run `bun run mcp` or configure the MCP host to launch this command from any directory.

```sh
bun /absolute/path/to/duccs/scripts/ducc.ts mcp
```

Local MCP uses the same automatic startup and only offers explicitly enabled reads.
It receives no document stream. Built-in tools list rooms, ducks, duck versions,
surfaces, surface versions and save targets, and read surface content. Give access
only to hosts trusted to read that content. Ducks can still use outbound MCP connections.

For an explicit WebSocket connection, set a separate random `DUCC_MCP_TOKEN` before
starting the core and give the MCP host `DUCC_URL=http://127.0.0.1:PORT/?token=LIMITED_TOKEN`
with that port and URL-encoded secret. Keep the operator launch URL out of the MCP host.

### Add an operation once

Built-ins declare their schemas and exposure in `packages/contracts/src/operation.ts`.
Register the matching handler in the owning module under `packages/core/src/operations`.
Plugins can declare a new operation and its handler together during registration.

```ts
import type { CoreServices } from "@duck/contracts"
import { z } from "zod"

export default function notes({ commands }: CoreServices) {
  commands.define("notes.count", {
    description: "Count the words in a note",
    input: z.object({ text: z.string() }),
    output: z.object({ words: z.number().int() }),
    effect: "read",
    expose: ["cli", "mcp", "web"],
  }, ({ text }) => ({ words: text.match(/\S+/g)?.length ?? 0 }))
  return {}
}
```

This creates `ducc notes count` in the CLI and `ducc_notes_count` in MCP.
Web clients can invoke `notes.count` through `@duck/client`. Unloading the plugin
removes the operation from live discovery. Registration requires a unique dotted ID,
JSON-compatible schemas and an object input for MCP. Responses are limited to 16 MiB of JSON.

Run `bun run operations:manifest` for the bundled input schemas and client matrix.
`bun run check:operations` checks registration, permissions, package boundaries and
direct, web, CLI and MCP behavior with temporary data. `bun run typecheck` checks
the workspace.

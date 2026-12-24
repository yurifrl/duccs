---
title: Shared operation core for web, desktop, CLI, TUI, and MCP
date: 2026-12-24
description: Replace the web-only command seam with an operation contract that every supported surface adapts, with conformance tests that prove each adapter has identical behavior.
tags:
  - architecture
  - core
  - mcp
  - cli
  - tui
  - contracts
---

# Shared operation core for web, desktop, CLI, TUI, and MCP

Make DUCC's application behavior available through one operation core. The web app, existing desktop shell, a CLI, a TUI, and an inbound MCP server will all invoke the same handlers, validate the same schemas, and apply the same authorization policy. The result is testable by a transport-neutral conformance suite; it is not a collection of parallel APIs.

## Context

- `packages/contracts/src/wire.ts` is currently the one catalogue of command names, Zod payload schemas, reply types, and WebSocket frames. `apps/web/src/connection/socket.ts` validates and sends those commands.
- `packages/core/src/client/commands.ts` contains the generic command table. `packages/core/src/core.ts` registers the concrete handlers directly, and plugins claim a smaller static set through `CoreServices.commands`.
- `packages/core/src/client/connection.ts` is an authenticated WebSocket adapter around that command table. `plugins/web-host/src/server.ts` owns only HTTP asset serving and WebSocket upgrade.
- `packages/app/src/compose.ts` is the composition root. It builds the core, engine, host, and plugin set; the existing Tauri desktop shell starts this app and loads its web URL.
- The `mcp` capability under `plugins/capabilities/src/mcp/` is an *outbound MCP client* for ducks. There is no inbound MCP server that exposes DUCC operations, and there are no CLI or TUI applications.
- The worktree contains unrelated, uncommitted changes. This work must neither discard nor fold them into the feature.

## Design decisions

1. Use an operation-first core, not an endpoint-first generator. An operation is a named user intention (`room.create`, `message.post`, `file.read`), with input and output schemas, a handler, effect classification, and exposure policy. HTTP routes, MCP tools, CLI subcommands, and TUI actions are adapters over it.
2. Exposure is explicit and deny-by-default. Registering an operation never automatically makes an MCP tool or a CLI command. Each public binding is declared beside the operation, with its human-facing name, help text, and required permission. This is essential because operations such as `file.write`, provider-key management, plugin installation, and file picking have different safety and interaction constraints.
3. Keep the operation contract in `@duck/contracts`, the registry and dispatch in `@duck/core`, and transports in applications or adapter packages. The core must not import web, desktop, CLI, TUI, or MCP code.
4. Preserve the current WebSocket protocol only as a transport compatibility layer during migration. Snapshots, patches, turn progress, and authentication remain session concerns; mutations and queries flow through the new operation dispatcher.
5. An operation result is bounded and JSON-serializable. Long-running work reports typed progress through a session/event port rather than returning a transport-specific stream. Interactive requests (`files.pick`) are modeled as an explicit interaction capability and are unavailable to non-interactive MCP calls.

## Steps

1. Define the portable operation contract in `packages/contracts/src/operation.ts` and re-export it from `packages/contracts/src/index.ts`.
   - Add `OperationDefinition<Input, Output>` with a stable id, Zod input/output schemas, description, effect (`read`, `write`, `interactive`), and opt-in surface bindings (`web`, `http`, `cli`, `tui`, `mcp`).
   - Add serializable binding metadata: MCP tool name/description, CLI path/argument presentation, and TUI intent label. Keep schemas and semantic operation ids as the source of truth; binding metadata cannot define a second input shape.
   - Define `InvocationContext` (principal, surface, request id, cancellation signal, event publisher, and approved interaction capabilities) and normalized `OperationFailure`. Do not leak `CommandClient` or WebSocket frame types into this contract.
   - Add contract tests proving ids are unique, public bindings are unique per surface, schemas are present, and exposed write operations declare their required permission.

2. Add `packages/core/src/operations/registry.ts` as the sole dispatcher over those definitions.
   - Implement registration, lookup, listing by surface, and `invoke(id, input, context)`. Parse input before a handler runs, authorize before invocation, parse output before returning it, and convert expected refusals to `OperationFailure`.
   - Make replacement registrations an error rather than silently overwriting a handler. A plugin unload receives its exact unregister callback, so ownership is explicit.
   - Add a permission policy port and a small default policy in the composition root. Local interactive clients and MCP must be distinguishable principals; remote access is not introduced by this feature.
   - Test malformed input, malformed handler output, duplicate ids/bindings, cancellation, permission denial, and stable error mapping without using a socket or process.

3. Extract the existing core behavior into operation modules before changing transports.
   - Split `registerCommands()` in `packages/core/src/core.ts` by owned domain (`rooms`, `messages`, `surfaces`, `ducks`, `providers`, `workspace`, `settings`, and diagnostics). Each module receives only the ports it uses and returns operation registrations.
   - Preserve existing transaction, queue, hook, watcher, and document behavior; this refactor changes invocation only. In particular, keep `room.open` snapshot selection and `files.pick` person-waiting behavior outside ordinary headless invocation.
   - Register core operations through the new registry during `createCore`, expose it as `Core.operations`, and delete direct dependency on the mutable command table once all core operations have moved.
   - Replace `CoreServices.commands` and plugin-host command claiming with an operation registration port so plugins can contribute descriptors and handlers through the same checks. Migrate `plugins/market/src/commands.ts` and all other plugin registrations.
   - Add focused operation tests per extracted domain, then retain the existing `packages/core/src/core.test.ts` cases as regression tests.

4. Convert the current wire protocol into a thin adapter in `packages/contracts/src/wire.ts` and `packages/core/src/client/connection.ts`.
   - Retain `auth`, `snapshot`, `patch`, `progress`, and `turn` as session frames. Replace static command dispatch with an `operation.invoke` request carrying a registered operation id and JSON input, while retaining a versioned compatibility translation for current command names until web migration completes.
   - Have the connection create a WebSocket `InvocationContext`, invoke `Core.operations`, and translate only normalized success/failure/progress values into wire frames.
   - Move client-side request validation in `apps/web/src/connection/socket.ts` to the operation descriptor supplied by the authenticated snapshot (or to the generated typed client package), so the browser does not maintain a duplicate command-schema map.
   - Add protocol tests for auth, operation schema rejection, authorization rejection, event ordering, compatibility translation, and unknown-operation responses.

5. Establish a reusable in-process and remote client boundary in `packages/core/src/operations/client.ts` (or a dedicated `packages/operation-client` package if the dependency graph requires it).
   - Define `OperationClient` with `describe`, `invoke`, and event subscription; provide a direct core implementation and a WebSocket implementation. Both return the same normalized result type.
   - Use this client from the web application and desktop-loaded web app, so desktop remains a shell over the same behavior rather than acquiring Tauri command duplicates.
   - Add a contract fixture containing representative read, write, interactive, and progress-producing operations; run it against direct and WebSocket clients.

6. Add an inbound MCP server application, separate from the existing outbound MCP capability.
   - Create `apps/mcp` with its own package manifest and entry point. It composes the normal runtime through a reusable start function exported from `@duck/app`, then mounts an MCP SDK server over stdio first.
   - Derive `tools/list` and `tools/call` solely from operations with an explicit `mcp` binding. Map the operation input schema to MCP `inputSchema`, validate once at the dispatcher, and return structured tool results with normalized errors.
   - Give MCP calls an MCP principal with the least privilege policy. Exclude interactive and secret-bearing operations; require a deliberate future authorization design before adding streamable HTTP MCP or network listening.
   - Add integration tests using the MCP SDK client: tool discovery equals the MCP exposure catalogue, invalid arguments never call handlers, allowed tools match direct invocation, denied tools return MCP errors, and unexposed operations cannot be called by name.

7. Add a headless CLI application in `apps/cli`.
   - Implement a small parser over the operation catalogue: `ducc <declared-path> --json <input>` initially, plus explicit friendly flag mappings only where a descriptor declares them. It must not infer lossy flags from arbitrary JSON Schema.
   - Support `--format json` as the stable automation interface and an accessible text renderer for people. Send diagnostics to stderr, preserve exit-code classes for usage/refused/failed outcomes, and never print secrets.
   - Select either direct local composition or a WebSocket connection explicitly with `--connect`; direct mode obeys the data-folder lock and must not silently start a competing core.
   - Test help generation, argument validation, output/exit-code mapping, and the same conformance fixture used by WebSocket and MCP.

8. Add a TUI application in `apps/tui`, built on the same `OperationClient` rather than on core internals.
   - Begin with a deliberately narrow, usable vertical slice: connect/status, room selection/creation, message posting, turn progress, and errors. Render state from snapshot and event subscription; issue changes only through operations.
   - Model key bindings as presentation mappings to declared TUI intents, not business logic. File picking and other interactive capabilities are offered only if the selected client reports support.
   - Pick the terminal rendering library after a short spike that proves Unicode, resize, teardown, and non-TTY behavior; keep it confined to `apps/tui` so it cannot contaminate contracts or core.
   - Add reducer/controller tests for state transitions and a scripted terminal smoke test for the vertical slice.

9. Make the composition root reusable without changing its ownership boundaries.
   - Refactor `packages/app/src/compose.ts` so `start` accepts an explicit host/session adapter set and exposes lifecycle-safe `Running` services required by CLI, TUI, and MCP. Keep process signal handling in each app entry point, not in the shared runtime.
   - Keep `apps/desktop` launching the standard runtime and web host as it does now. Verify that neither the desktop Rust shell nor the browser imports application handlers directly.
   - Document supported topologies: desktop+web, local CLI/TUI connection to an existing core, local stdio MCP process, and direct test composition. Do not promise concurrent writers against one data directory.

10. Make the architecture mechanically provable in CI.
   - Add an operation-catalog test that checks every registered public surface binding resolves to exactly one operation and every binding is exercised by its adapter's discovery/help mechanism.
   - Add a transport conformance suite that invokes the same fixtures through direct core, WebSocket, CLI, and MCP; include success, invalid input, refusal, authorization, write-side effect, and progress cases. TUI is proven at the controller boundary plus the same client contract.
   - Add static boundary checks: `@duck/core` may not import `apps/*` or MCP SDK modules; only adapters translate transport frames; no adapter invokes domain stores or handlers directly.
   - Run `bun test`, `bun run typecheck`, `bun run build:web`, desktop tests/build, CLI/TUI tests, and MCP integration tests. Publish a compatibility matrix and operation exposure manifest as test artifacts.

11. Migrate and remove the old command-only path in controlled stages.
   - Release the operation registry with WebSocket compatibility translation and compare existing browser regression tests against the new dispatcher.
   - Move the web client to `operation.invoke`, then delete the legacy static `COMMAND_NAMES`, payload/reply maps, `CommandTable`, and plugin command-specific contracts only after no adapter depends on them.
   - Version the wire protocol at the removal boundary and provide a migration note for third-party plugins. A plugin cannot register a legacy command once it can register an operation.

## Verification

- Every operation is described once, invoked through one dispatcher, and has input/output validation at that boundary.
- A generated catalogue proves that each MCP tool, CLI command, TUI intent, and web-exposed operation maps to exactly one registered operation; duplicate names fail startup/tests.
- The cross-transport conformance suite produces identical normalized results and side effects for each fixture. It demonstrates equivalence, not merely adapter-specific happy paths.
- Permission tests prove that MCP cannot invoke interactive, secret-bearing, or non-exposed write operations; errors do not disclose input or secrets.
- Existing web/desktop regression suites remain green through the compatibility period, and static boundary checks prove that adapters do not bypass the core.

## Out of scope

- Automatically turning every HTTP endpoint into an MCP tool or CLI command. That would make security and interaction policy accidental.
- Network-accessible MCP/HTTP service, multi-user authentication, and remote authorization. The first MCP server is local stdio only.
- Replacing the outbound `plugins/capabilities/src/mcp` client; it remains a separate capability and must not be conflated with the inbound server.
- A feature-complete TUI before the shared operation/client boundary is proven by the vertical slice and conformance suite.

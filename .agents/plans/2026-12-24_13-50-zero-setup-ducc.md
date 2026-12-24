---
title: Zero-setup DUCC clients
date: 2026-12-24
description: Run commands directly and share one local core across concurrent clients without manual server setup.
tags: [cli, tui, mcp, desktop, core]
---

# Zero-setup DUCC clients

Run `ducc room list`, `ducc room create "Review"`, `ducc tui` or `ducc mcp` from a fresh terminal. No server setup, URL, token copying or web build.

## Recommended behavior

- **CLI alone** runs the command in process and exits. Help needs no database. Leave no listener or background process.
- **TUI or MCP alone** starts a private, headless core automatically. Desktop and web enable HTTP only when opened.
- **A core already exists** for this data folder. Join it automatically. Closing one client leaves others working. The shared core stops when the last client leaves and active work finishes.

I recommend a temporary shared process for long-lived sessions so the first window can close without taking the others down. A permanently installed service would add startup and administration overhead.

## Implementation

1. **Separate startup.** Extract core startup from `packages/app/src/compose.ts`. Today even `--local` starts the web host and fires app-open hooks. Separate page storage from listener creation in `plugins/web-host`. Keep page references independent of ephemeral ports. A list command must never wake ducks or start watchers.
2. **Resolve ownership once.** In `@duck/app/runtime`, extend the existing data-folder lock to cover startup before storage opens. Use a private per-user Unix socket or Windows named pipe for discovery and attachment. Reuse the client hub and operation protocol. Concurrent starters wait for a ready owner or a short command to finish. Recover only confirmed stale ownership. Never retry a write whose outcome is unknown.
3. **Use one launcher.** Route CLI, TUI, MCP and desktop startup through the same resolver. Keep browser credentials in memory and MCP restricted to approved reads. Preserve `DUCC_URL` as an explicit override. If an older running core cannot accept clients, explain the one-time restart.
4. **Make commands natural.** Expose one `ducc` executable. Declare positional arguments beside operation schemas, starting with the room name. Keep generated help, JSON input, scriptable output and clean MCP stdio.

## Proof

Run real processes against temporary data with URL and token variables unset and web assets absent. Create a room, list it in a new process, then open it in the TUI and read it through MCP. Test desktop-first and TUI-first startup, simultaneous launches, disconnects, crashes and separate data folders. Assert one writer, no duplicate writes, no HTTP listener in headless use, no leaked credentials and no orphan processes. Add these cases to `bun run check:operations` and measure cold and attached command latency.

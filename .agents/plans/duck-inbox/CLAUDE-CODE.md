---
title: Claude Code integration for ducks
date: 2026-12-06
description: How OpenBot uses Claude Code, and three options for letting a duck choose to run on the Claude Code agent loop instead of pi-ai. Auth, contracts, packages, and a recommended first iteration.
tags: [design, claude-code, agent-sdk, driver, plugin]
---

# Claude Code as a duck driver

## How OpenBot connects to Claude Code

In-process via `@anthropic-ai/claude-agent-sdk` 0.3.309. Not a CLI subprocess. OpenBot calls `createSdkMcpServer` to register its own tools as an MCP server, then calls `query()` — the SDK's core function — which runs Claude Code's full agent loop (file ops, search, tool use, context management) as a library call. The SDK pulls the Claude Code agent harness as a dependency; per-platform binary artifacts are downloaded on demand at first use. Source: bundle strings + lockfile (`@anthropic-ai/claude-agent-sdk` dep in bun.lock, `src/backend/claude/` directory).

## Authentication

The Agent SDK runs the Claude Code program, so it can use either of two credentials: an Anthropic API
key (`ANTHROPIC_API_KEY`), or the Claude login already on the machine from `claude login` (a Claude
subscription).

Anthropic's rule, quoted from the Agent SDK overview, checked on 2026-12-06
(https://code.claude.com/docs/en/agent-sdk/overview):

> Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login
> or rate limits for their products, including agents built on the Claude Agent SDK. Use the API key
> authentication methods described in the Quickstart instead.

So a product may offer the API key path freely. Offering "use your Claude subscription login" in a
product needs Anthropic's approval first. Whether OpenBot has that approval is not confirmed.

The same page has branding rules: a product may say "Claude Agent" or "Powered by Claude", and may not
call the option "Claude Code" or look like Claude Code.

The product already reads `ANTHROPIC_API_KEY` through its provider settings
(`ProviderSettingsSchema`, `packages/contracts/src/settings.ts`), and the Agent SDK reads the same
variable, so the API key path needs no new credential handling.

---

## Three options

### Option A — Agent SDK driver plugin (recommended)

| Layer | What |
|---|---|
| **New package** | `packages/plugin-claude-code/` |
| **Dependency** | `@anthropic-ai/claude-agent-sdk` |
| **What it registers** | One `DuckDriver` with `id: "claude-code"` |
| **How it works** | Receives `DuckInput`, maps the duck's resolved prompt to the SDK's `query()`, streams `MessagePart[]` back. The duck's plugin-registered tools are surfaced via `createSdkMcpServer`. |
| **Auth** | `ANTHROPIC_API_KEY` — already read by the existing provider infrastructure. The driver resolves it the same way pi-ai does (`envApiKeyAuth` from `pi-ai`). |
| **How the duck chooses** | `driver: "claude-code"` in DuckSpec. Default stays `"model"` (pi-ai). No change to existing ducks. |

**Contract changes**: None to existing schemas. The DuckSpec already has `driver: string`. The driver table (engine → driver resolution) already exists — plugins register drivers, the engine looks them up by id during `run()`.

**Files**:
- `packages/plugin-claude-code/plugin.json` — manifest
- `packages/plugin-claude-code/src/index.ts` — default export, registers the driver
- `packages/plugin-claude-code/src/driver.ts` — `createClaudeCodeDriver()` implementing `DuckDriver`

**Acceptance**: A duck with `driver: "claude-code"` starts a Claude Code agent loop when triggered. Its message parts appear in the room. The duck can use Claude Code's built-in tools (read, edit, bash, grep) alongside the product's own plugin tools.

### Option B — Subprocess CLI

Spawn `claude` as a managed harness process. Communicate via ACP/MCP stdio protocol. Requires Claude Code CLI to be installed separately, adds subprocess lifecycle management, slower per-turn startup. Already covered by the product's `hub` process management, but heavier than an in-process library.

### Option C — ACP client

Implement the Agent Client Protocol (ACP) client. Any ACP-speaking agent (Claude Code via SDK, codex, opencode) becomes a driver. Higher generality at higher implementation cost and no existing ACP implementation to learn from in this repo. Future option.

---

## Option A — implementation outline

```
packages/plugin-claude-code/
├── plugin.json            { name, version, requires: "^0.1.0" }
├── src/
│   ├── index.ts           export default = register → returns DuckDriver
│   └── driver.ts          createClaudeCodeDriver(): DuckDriver
```

The driver:

1. Reads `ANTHROPIC_API_KEY` from the environment (same key resolution path as `pi-ai`'s `envApiKeyAuth`)
2. Registers the duck's plugin tools as an MCP server via `createSdkMcpServer`
3. Calls `query()` with the duck's resolved prompt (`spec.routines` + `spec.skills` + prompt sections) and the MCP server config
4. Maps SDK output events to `MessagePart[]` (text, rendered blocks, tool calls)

`query()` creates a new session each call — no state crosses between turns. That matches the existing pi-ai model driver contract.

**Cost**: `@anthropic-ai/claude-agent-sdk` pulls Claude Code's harness, which is large. The SDK downloads per-platform artifacts on first use (OpenBot does the same). The package should be optional — ducks that don't use the driver don't pay the dependency cost.
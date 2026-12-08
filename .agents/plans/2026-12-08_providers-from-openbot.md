---
title: Providers, copied from OpenBot
date: 2026-12-08
description: One provider concept that plugins register; the providers page, the custom ACP agent flow and the duck sheet's Model row, ported from OpenBot.
tags: [providers, acp, drivers, settings, duck-sheet]
---

# Providers, copied from OpenBot

## What was asked

Copy OpenBot's providers feature, all of it as shown in six screenshots: the provider list, the
provider detail page, "Found on this computer", the ACP registry, Custom agents with the "Custom ACP
agent" dialog, and the agent's Brain → Model row.

## Decided with Yuri (Inbox thread "Providers page from OpenBot", 2026-12-08)

1. Scope: everything in the screenshots.
2. One concept. A provider is what a duck's brain runs on. A plugin registers it. Claude keeps
   running on the Claude Agent SDK driver that exists (`plugins/driver-claude`).
3. The duck sheet shows one "Model" row like OpenBot, not driver chips and provider chips.
4. A duck on an ACP agent has the duck's own tools only. The agent's file and shell requests are
   refused, the same rule the Claude driver keeps.

5. The protocol cannot enforce rule 4 for every agent (spike:
   `.agents/plans/duck-inbox/poc/spike-acp/RESULT.md`). An agent found on this computer or installed
   from the registry arrives with the arguments that switch its own tools off (Oh My Pi:
   `--no-tools`). A hand-typed custom agent is as the person wrote it, and its row and page say that
   it may use its own tools, since the app cannot check. Every permission request is refused and no
   file or terminal access is offered, whatever the agent.
6. A duck's instructions use the protocol's system prompt when the agent advertises it; otherwise
   they open the first message of each conversation. No placeholder in Arguments.

This reverses `ARCH.md` §3 ("driving external CLI agents … is out of the first version") and
`OPENBOT.md` §13 rows 1 and 9. Both are updated in phase 1.

## How it is modelled today

- `DuckSpec.driver` names who runs the loop; `DuckSpec.model` is `{ provider, model, thinking }`.
- `resolve.ts` and `session.ts` special-case the string `"model"`: that duck runs in the engine.
- `driver-claude` keeps its own table of provider names it accepts (`CLAUDE_PROVIDERS`): the same
  fact as the duck's provider, in a second place.
- `Settings.providers` is a list of model endpoints with a key, for the engine only.
- `models.list` answers every provider with an empty model list.
- The settings page shows providers as a list with a base URL and a key box. The duck sheet shows
  driver chips, provider chips and a model list.

## The structure

### One contract: `packages/contracts/src/provider.ts`

A new registration kind, `providers`. One registration is a **provider source**: it lists the
providers it has right now, so a custom agent added while the app runs appears without a reload
(the shape `MarketSource` already has for the market).

```ts
interface ProviderSource {
  id: string                       // the registering plugin's source: "claude", "acp", "engine"
  list(): Promise<Provider[]>      // what it offers right now
  // Optional verbs. The page shows a control only when the source has the verb.
  scan?(): Promise<FoundProvider[]>            // "Found on this computer"
  registry?: { search(q: string): Promise<RegistryEntry[]>; install(id: string): Promise<void>; remove(id: string): Promise<void> }
  restart?(providerId?: string): Promise<void> // "Restart agents", "Restart"
  checkUpdate?(providerId: string): Promise<ProviderVersion>
}

interface Provider {
  id: string                       // what `ModelRef.provider` names: "claude", "omp", "aihub"
  name: string                     // "Claude", "Oh My Pi"
  driver: string                   // the registered driver that runs a duck on it
  status: { state: "connected" | "not-connected" | "not-downloaded" | "error"; line: string }
  models: { id: string; name: string }[]
  version?: ProviderVersion        // runtime version, who installed it, whether an update exists
  configSchema?: JsonSchema        // the provider's own settings, drawn by `SchemaForm`
  custom?: boolean                 // the person added it; it can be edited and deleted
}
```

Rules, each with one home:

- **Which driver runs a duck** is answered by the provider the duck's model names. `DuckSpec.driver`
  becomes optional and is set only on a code duck (the file watcher). `CLAUDE_PROVIDERS` goes.
- **The engine is a provider source too.** The composition root registers it from the engine's
  model catalog, with `driver: "model"`. The `"model"` special case in `resolve.ts` stays the one
  place that knows the engine driver is built in; nothing else compares against the string.
- **Per-provider settings** live in the settings file, keyed by provider id, validated by the
  provider's own schema (the pattern `capabilityDefaults` already uses): the on/off switch, hidden
  models, environment variables, and whatever the provider's schema adds (Claude: "Use my Claude
  Code setup", prompt cache). The core knows none of these fields.
- **The app-wide default** stays `Settings.defaultModel`; "Default for new ducks" on a provider's
  page writes it.
- **Keys** keep the path they have (`settings.set` with a key, never read back).
- **`models.list` goes**; `providers.list` answers providers with their models and status.
  No import of old settings (project rule: no migration code).

### Wire commands

`providers.list`, `providers.scan`, `providers.registry.search`, `providers.registry.install`,
`providers.registry.remove`, `providers.restart`, `providers.checkUpdate`. The core dispatches each to
the source that owns the provider, as it does for `market.*`. Custom agents are written through
`settings.set`, since they are settings.

### New plugin: `plugins/driver-acp`

- Registers the driver `acp` and the provider source `acp`.
- Custom agents are its settings: `{ name, command, args, env, usageCommand? }` by agent id.
- A turn: spawn (or reuse) the agent process, `initialize`, `session/new` or `session/load`, pass the
  duck's tools as one MCP server the plugin runs on loopback, `session/prompt`, turn
  `session/update` text into parts, refuse `session/request_permission` for anything that is not a
  duck tool, advertise no `fs` and no `terminal` capability. The session id is kept in the plugin's
  `state` per conversation, as the Claude driver does.
- `scan`: looks on PATH for the agents the public ACP registry names. `registry`: the public ACP
  registry. `restart`: ends the running agent processes. Usage command: sent at most every five
  minutes, last answer shown on the provider's page.
- The MCP server for duck tools is shared with nothing yet. If the Claude driver can use the same
  one, move it to a place both reach; do not write a second.

What the protocol really gives us (system prompt, model choice, resume, cancel, permission
refusals) comes from the spike in the scratchpad (`acp-spike/RESULT.md`); phase 3 starts from it.

### Interface (ported from the screenshots, not designed)

- **Providers list**: "Connected" and "Other providers" groups, row = icon, name, one status line,
  badge (Update available / Error), chevron. "Update all", "Search providers".
  Below: "Found on this computer" with "Scan again"; "ACP registry" with search; "Custom agents"
  with "Restart agents" and "+ Add agent", rows with Edit / Delete; "Local detection" switch.
- **Provider detail**: breadcrumb "Providers › Claude", header with status pill and
  "Default for new ducks · N ducks use it", then sections the provider has: Accounts, API key,
  Runtime (Version / Check for updates / Restart), Cache, the provider's own settings, Models
  (search, per-model switch, Hide all), Environment (Variables, + Add variable), Use (Default for
  new ducks, Use <name>).
- **Custom ACP agent dialog**: Display name, Agent ID (locked after create), Command, Arguments,
  Environment variables, Usage command, "Add agent". Copy from the screenshot, "OpenBot" → the app.
- **Duck sheet**: one "Model" row under "Brain": provider mark, model name, thinking level; opens a
  picker grouped by provider.

The settings page is being redone in `.agents/plans/discord-layouts/` (worktree
`rubber-duck-screens`). The providers page is built as its own pane so it drops into either
settings layout.

## Phases, each with its check

| # | Phase | Done when |
|---|---|---|
| 1 | Contract and core: `provider.ts`, the `providers` registration kind, the driver follows the provider, engine and Claude register as sources, `providers.*` commands, settings shape, docs reversed | `bun test` and `bun run typecheck` pass; a test shows a duck whose model names `claude` runs on the Claude driver with no `driver` field; no `CLAUDE_PROVIDERS`; `"model"` compared in one place |
| 2 | Providers list, provider detail, duck sheet Model row | Screenshots of each screen beside the OpenBot screenshot; UI tests pass |
| 3 | `driver-acp`: turns, duck tools over MCP, refusals, custom agent dialog and list, restart, usage command | A duck set to Oh My Pi answers in a room and calls a duck tool; a file-write request is refused; screenshots of the dialog and list |
| 4 | Found on this computer, Scan again, Local detection | With `omp` on PATH the row shows; "Added" after adding; screenshot |
| 5 | ACP registry search and install; runtime version, Check for updates, Update all | Search returns real registry entries; installing one makes it a provider; screenshot |
| 6 | Accounts, API key, Cache, "Use my Claude Code setup", Environment, Models on/off, Use | Each control changes what the next turn does, shown by a test per control; screenshots |
| 7 | Fresh review of the whole change; clean merge onto main | Review findings fixed; all tests pass on main |

## Open risks

- Accounts ("1 of 100", Add account) need a sign-in flow per provider. The Claude SDK signs in with
  the machine's login; a second account means a second config folder and running its login. This is
  the least certain part and is last on purpose.
- `main` has uncommitted work and two other worktrees (`arch-fixes`, `screens/impl`) touch the core
  and the settings page. Merging will need care.

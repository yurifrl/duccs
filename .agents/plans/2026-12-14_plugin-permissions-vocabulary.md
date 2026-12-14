---
title: Plugin permissions vocabulary
date: 2026-12-14
description: The permissions field for plugin.json, what each bundled plugin would declare, where the core refuses undeclared use, and where install consent lives.
tags: [plugins, permissions, market, security]
---

# Plugin permissions: the words, and where consent lives

Supersedes `2026-12-08_plugin-permissions-proposal.md` (its line numbers are stale; its findings hold).

## 1. Vocabulary

Three axes, one field, inside the manifest that already exists
(`PluginManifestSchema`, `packages/contracts/src/plugin.ts:74-84`), read before any code runs
(`readPluginManifest`, `packages/core/src/plugins/host.ts:255-258`). That schema is lenient today
(`z.object` drops an unknown key), so `permissions` is the strict part: `.strict()`, unknown scope, refused folder.

```jsonc
{ "id": "market", "name": "Market", "version": "0.1.0", "appVersion": ">=0.1.0",
  "permissions": {
    "registers": ["marketSources", "tasks"],
    "services": ["project", "storage", "skills", "docs", "surface", "ducks", "catalog"],
    "host": ["files", "processes"]
  } }
```

**(a) `registers`** — a subset of `PLUGIN_REGISTRATION_KINDS` (`plugin.ts:88-102`). This axis is
already half-built: the host records the ids it granted per kind in
`LoadedPluginSchema.registers` (`plugin.ts:151-159`), so a later check compares declaration to
grant without inventing a second ledger. A plugin that returns a kind it did not declare is
refused at stage `registrations` (`plugin.ts:140`).

**(b) `services`** — scopes, not field names, grouped so the sheet can show one line per idea
instead of nineteen. Each scope maps to `CoreServices` fields (`plugin.ts:296-340`):

| scope | fields it opens (line in `plugin.ts`) |
| --- | --- |
| `registry` | `renderers` 331, `tabTypes` 333 |
| `project` | `paths` 303 |
| `docs` | `engine.reader.document/documents`, 304 → `engine.ts:156-161` |
| `history` | `engine.reader.entries/live/pending/idle`, 304 → `engine.ts:145-154` |
| `write` | `engine.commit`, 304 → `engine.ts:182,190` |
| `watch` | `watch` 306 |
| `surface` | `surfaces` 315, `pages` 316 |
| `ducks` | `ducks` 308, `turns` 310, `harness` 312 |
| `storage` | `state` 317 |
| `commands` | `commands` 321 |
| `save` | `save` 323 |
| `skills` | `skills` 325 |
| `catalog` | `market` 327 |
| `plugins` | `plugins` 329 |

`ids`, `log` and `unload` are reflexive: a plugin is told its own ids, writes its own log lines,
and closes itself; no scope covers them (`plugin.ts:301,319,339`). `engine` is one field, so
`docs`, `history` and `write` filter `engine`'s methods, not the field: the host hands over a
`Engine` whose `reader` carries only the declared reads, and whose `commit` is absent without `write`.

**(c) `host`** — what the module can reach without asking: `files`, `processes`, `network`.
Declared, not granted, because the host cannot take them away (see §5).

The declaration is compared against today's real usage and nothing else:

| bundled plugin | declares (files/line) | services it touches |
| --- | --- | --- |
| `capabilities` | capabilities, promptSections, tabTypes (`plugins/capabilities/src/index.ts:71-75`) | project, registry, docs, history, write, surface, ducks, storage, save, watch |
| `watcher` | drivers, ducks, capabilities, tabTypes, hooks, tasks (`plugins/watcher/src/index.ts:20-28`) | project, watch |
| `market` | marketSources, tasks (`plugins/market/src/index.ts:51-55`) | project, surface, ducks, storage, skills, plugins |
| `schedule` | triggers, tasks, hooks (`plugins/schedule/src/index.ts:23-27`) | docs, history, write, storage, ducks |
| `driver-acp` | drivers, providers, tasks (`plugins/driver-acp/src/index.ts:16-20`) | project, ducks, storage |
| `driver-claude` | drivers, providers (`plugins/driver-claude/src/index.ts:13-14`) | ducks, storage |
| `driver-model` | drivers, promptSections (`plugins/driver-model/src/index.ts:7-10`) | ducks |
| `save-markdown` | saveTargets (`plugins/save-markdown/src/index.ts:58-60`) | project |
| `render-html` | renderers, tabTypes (`plugins/render-html/src/index.ts:15-21`) | — |
| `render-json-render` | renderers, tabTypes (`plugins/render-json-render/src/index.ts:12-17`) | — |
| `render-openui` | renderers, tabTypes (`plugins/render-openui/src/index.ts:11-14`) | — |
| `web-host` | none (`plugins/web-host/src/index.ts:12-13`) | — |

Twelve bundles, and the middle column is the point: no `plugin.json` says any of it today.
`capabilities` declares ten scopes — the honest answer, since it arms every tool.

## 2. Where consent lives: the market sheet

Today the sheet is paint-only. It lists `needs` (`MarketPane.tsx:468-484`) and one `install` chip
(`:486-509`), and a row's `+ add` calls `market.install` straight (`MarketPane.tsx:544` →
`App.tsx:847-857`). No confirmation, and nothing records what was shown. Worse, the sheet can say
nothing true about a plugin: `pluginNeeds` writes "runs code inside the core process" and the
dependency count, and never reads a declaration (`plugins/market/src/inspect.ts:181-191`).

Change, in three parts:

- **The sheet reads the declaration.** `pluginNeeds` already holds the manifest
  (`readManifest`, `plugins/market/src/inspect.ts:174-179`); it gains one line per declared scope,
  in the manifest's own words — `registers tools: shell.*`, `reads docs, history`, `runs processes`.
- **The install is the consent.** The chip becomes `install with these` when the entry declares
  permissions. A row's `+ add` opens the sheet instead of installing, so the only path to code is
  through the list of what it gets. That is a UI rule; it is not the gate.
- **The gate is in the core, not the UI.** `market.install` (`plugins/market/src/commands.ts:31`)
  refuses a `plugin` target whose inspection digest was not recorded, so a client that skips the
  sheet gets a refusal rather than a load. Consent is data the core can check.

## 3. The load refuses what was not declared

One check, in the place that already refuses: `checkRegistrations`
(`packages/core/src/plugins/registrations.ts:130`) returns the first refusal and the host commits
nothing (`host.ts:331-335`), so the plugin loads whole or not at all. Add, before the existing
checks:

1. every kind in `registrations` ∈ `manifest.permissions.registers`;
2. the services handed in are exactly the declared scopes filtered from
   `options.services` (`host.ts:315-323` is a spread today; build the object from the declaration).

Stage stays `registrations` (`plugin.ts:140`), so no new vocabulary in the report. Its line would read:
`plugin refused: market (registrations): undeclared registration "tools"`.

That line has no surface yet. The load report is printed once to stdout/stderr
(`packages/app/src/index.ts:13-20`) and nothing lists failures in the app: the plugin list reads
`plugin` documents (`apps/web/src/state/store.ts:351`) but no writer exists for that kind
(`packages/contracts/src/documents.ts:29`, no `kind: "plugin"` write anywhere). Fixing §4 fixes this.

## 4. The grant record, and asking again

`state` cannot hold the record: the core builds it as a `new Map` per plugin, in memory
(`packages/core/src/core.ts:434-454`), so a grant would vanish on restart. The durable home is the
document that already exists — `InstalledPluginSchema` (`packages/contracts/src/market.ts:172-184`)
— extended with `permissions` (as declared) and `granted` (as consented), and written by the host
on load for `bundled` and `installed` alike, so the list the person sees is the list that loaded.

Updates re-ask, at one seam: `installUpdate` (`plugins/market/src/source.ts:113`) inspects the new
tree, compares `permissions` to the recorded `granted`, and returns the growth as the sheet's
needs. If the new declaration exceeds the grant, the plugin is not loaded until the person accepts
the difference — the same refusal as §3, with a different reason line.

## 5. What this does not stop

The module is imported into the core process (`packages/core/src/plugins/host.ts:299-303`), so it keeps
`node:fs`, `child_process` and `fetch` whatever it declares — `capabilities` runs `/bin/sh`
(`plugins/capabilities/src/shell/bash.ts`), `driver-acp` spawns a custom agent
(`plugins/driver-acp/src/runtime.ts:122`), `market` spawns `git` (`plugins/market/src/cache.ts:195`).
Declaring `host` makes that visible; it does not prevent it. And `docs`/`history` are only as narrow
as they look: `paths.dataDir` (`packages/contracts/src/settings.ts:114-133`) hands over the SQLite
file the same reader serves.

## 6. Questions for the owner

1. **Refuse or degrade?** A plugin that declares less than it registers is refused at load
   (`checkRegistrations`, `registrations.ts:130`) versus loaded with only the declared services.
   — *Recommended: refuse.* Degradation hides a plugin's bug and makes "what runs" a runtime question.
2. **Kinds and scopes, or ids?** `registers: ["tools"]` versus `registers: ["tools:shell.run"]`,
   and scope-level `services` versus per-field. — *Recommended: kinds and scopes.* The host's own
   ledger is already per-kind (`plugin.ts:151-159`); per-id would duplicate what the load report
   says and double the growth cases that must re-ask.
3. **Who writes the grant?** The host, on load, into the `plugin` document (one writer, one truth)
   versus the market plugin, on install, into its own record. — *Recommended: the host.* Bundled
   plugins load without an install, so a market-written grant would be missing and the list would lie.
4. **Legacy and bundled plugins with no `permissions`.** Ask once on the next load, treat as
   refused, or grandfather? — *Recommended: ask once.* Every shipped plugin gains a declaration in
   the same change, and the no-declaration case becomes a one-time sheet, not a permanent exception.

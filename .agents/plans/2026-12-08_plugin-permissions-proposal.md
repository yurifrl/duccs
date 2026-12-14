---
title: Plugin permissions proposal
date: 2026-12-08
description: What a plugin and a duck can reach today, the gaps, three consent and enforcement options, and the questions to decide.
tags: [plugins, permissions, security, market]
---

# Plugin permissions: what a plugin actually holds, and what installing one should ask

Read at worktree `rubber-duck-arch-security`, 2026-12-08. Every claim below is cited to the tree as it stands.

## 1. Current structure

A plugin is a folder with `plugin.json` (id, name, version, appVersion, optional `view`) and one module
(`packages/contracts/src/plugin.ts:31-38`; `packages/core/src/plugins/discover.ts:31-39`). The host loads it with
`await import(pathToFileURL(moduleFile))` **inside the core process** (`packages/core/src/plugins/host.ts:298-302`).
Not a worker, not a `vm`, no OS sandbox. So the authority ceiling is not "what the API offers" — it is the
person's own user account plus the core's environment. Several bundled plugins already import `node:fs`
directly (`plugins/watcher/src/*`, `plugins/save-markdown/*`, `plugins/market/src/*`).

The API surface is one flat object, `CoreServices` (`packages/contracts/src/plugin.ts:247-291`):

| field | line | what it reaches | scoped per plugin today? |
|---|---|---|---|
| `paths` | 254 | every data folder: `dataDir`, database, rooms, ducks, skills, plugins, market, pub (`packages/contracts/src/settings.ts:78-98`) | no |
| `engine` | 255 | `submit`/`commit`/`signal` into any conversation, plus `reader` = every transcript and every document of every kind (`packages/contracts/src/engine.ts:138-166,187-198`) | no |
| `commands` | 272 | registers an answer for any non-core wire command (`packages/contracts/src/services.ts:163-180`) | no |
| `plugins` | 280 | `PluginPort`: load or unload any plugin folder (`packages/contracts/src/plugin.ts:139-146`) | no |
| `hooks` (via registrations) | — | every hook name, every event (`packages/contracts/src/hooks.ts:18-34`) | no |
| `ducks`, `turns`, `harness`, `surfaces`, `pages`, `watch`, `skills`, `market`, `save` | 259-278 | roster calls, turn submission, page publishing, watch lists, skill installs, market entries, save targets | no |
| `renderers`, `tabTypes` | 282-284 | `get(id)` for any id, including another plugin's | no |
| `state`, `log` | 268-270 | keyed store and logger, prefixed by plugin id (`packages/core/src/core.ts:387-406`) | **yes** |

Registrations are data and are only checked for collisions and shape (`packages/core/src/plugins/registrations.ts:124-186`,
commit at 190-216) — there is no authority check because there is no declared authority to check against.

Three places where the capability vocabulary stops being enforcement:

- **Tool dispatch ignores grants.** The pipeline is handed every registered tool
  (`packages/core/src/core.ts:253`) and looks a call up by name alone
  (`packages/core/src/ducks/tool-pipeline.ts:141`). A duck's capability grants only decide which tools are
  *advertised* and what prompt text it reads.
- **Every tool call gets full services.** `ctx.services` is the owning plugin's whole `CoreServices`
  (`packages/contracts/src/tools.ts:80-82`, wired at `packages/core/src/ducks/tool-pipeline.ts:179-182`,
  resolved at `packages/core/src/core.ts:422-426`), independent of the calling duck.
- **Hooks are global.** Handlers subscribe by name only (`packages/contracts/src/hooks.ts:117-121`); a
  `prompt.build` handler appends sections to any duck's system prompt (`packages/contracts/src/hooks.ts:115-116`),
  and `tool.before` may replace `args` on any duck's call (`packages/core/src/ducks/tool-pipeline.ts:146-155`).

The one enforcement mechanism that does exist is mount containment: `ToolContext.mounts` is derived from the
duck's grants (`packages/core/src/ducks/resolve.ts:157-186`), presence is permission
(`packages/contracts/src/tools.ts:72-78`), and path resolution refuses escapes
(`plugins/capabilities/src/mounts.ts:32-60`). `shell` opts out: it spawns `/bin/sh -c <command>`
(`plugins/capabilities/src/shell/bash.ts:48`) with the core's whole `process.env`
(`plugins/capabilities/src/shell/env.ts:28-45`), checking only that `/work` is mounted
(`plugins/capabilities/src/shell/bash.ts:110-116`).

### plugin × what it actually uses (11 plugins)

| plugin | registrations | services it touches | evidence |
|---|---|---|---|
| `capabilities` | 14 capabilities, their prompt sections, tab types | `renderers` (canvas), and, through tools, `engine`, `watch`, `paths`, `state`, `surfaces`, `pages`, `ducks`, `save` | `plugins/capabilities/src/index.ts:46,69-76`; `.../html/surface.ts:55-67`; `.../memory/memory.ts:13-24` |
| `driver-model` | driver `model`, base prompt | `turns`, `harness` | `plugins/driver-model/src/index.ts` |
| `driver-claude` | driver `claude`, base prompt | `turns`, `harness` | `plugins/driver-claude/src/index.ts` |
| `market` | market source, `market.*`/`skill.*` commands | `paths`, `state`, `plugins`, `ducks`, `skills`, `market`; writes folders with `node:fs` | `plugins/market/src/index.ts`; `.../install.ts:79-101` |
| `render-html`, `render-json-render`, `render-openui` | renderers, tab types | `renderers` table only | `plugins/render-*/plugin.json` |
| `save-markdown` | save targets | `save`, `paths` | `plugins/save-markdown/src/index.ts` |
| `schedule` | schedule task, `app.opened` hook | `ducks`, `state` | `plugins/schedule/src/index.ts:25-26,52` |
| `watcher` | file tools, `files.watch` capability, view bundle | `watch`, `paths`, `state`; spawns its diff worker | `plugins/watcher/src/index.ts:19-23` |
| `web-host` | a view, server | none (`register()` takes no services) | `plugins/web-host/src/index.ts:11` |

Two consequences visible in that table: the *bundled* plugins already exercise nearly the whole surface, so a
permission vocabulary has to describe real usage, not a reduced one; and `web-host` shows a plugin can serve
HTTP without any port from the core.

## 2. Gaps, tightest first

1. **A single click installs and immediately executes code, with no confirmation.** The `+ add` pill on a row
   calls `onInstall({ entryId })` directly (`packages/ui/src/shell/MarketPane.tsx:356` and `:514`), which
   sends `market.install` (`apps/web/src/App.tsx:666`) into `installEntry`, which copies the folder and calls
   `host.plugins.load(target)` for a plugin (`plugins/market/src/install.ts:79-82`). Blast radius: the whole
   process, the moment the click lands. Cheap fix that fits the design: make `market.install` refuse a target it
   has not just inspected, and route every install through the panel that already exists
   (`packages/ui/src/shell/MarketPane.tsx:414-492`).

2. **The needs panel only exists on the pasted-link path.** It renders `installing this needs` plus the
   inspection's `needs` (`packages/ui/src/shell/MarketPane.tsx:448-462`), and `needs` for a plugin is only
   `runs code inside the core process as \`id\``, the app version, an optional view bundle, and dependency
   names (`plugins/market/src/inspect.ts:180-190`). A catalog row never shows this text. Blast radius: the
   person authorizes "a plugin" without seeing what it can touch. Cheap fix: same panel for both paths, and the
   needs lines derive from the manifest's declared permissions (gap 3) instead of one hardcoded sentence.

3. **Plugins declare nothing, so nothing can be refused.** The manifest has no permission field
   (`packages/contracts/src/plugin.ts:31-38`); the host refuses only duplicates and version mismatches
   (`packages/core/src/plugins/host.ts:265-277`). Blast radius: a plugin that registers a `prompt.build` hook or a
   `bash`-adjacent tool is indistinguishable from one that renders a table. Cheap fix: add `permissions` to the
   schema and extend `checkRegistrations` (`packages/core/src/plugins/registrations.ts:124`) to refuse
   registrations the manifest did not declare — the registration kinds already enumerate exactly the vocabulary
   (`packages/contracts/src/plugin.ts:41-57`).

4. **A duck spec grants itself.** `capabilities` is part of the spec (`packages/contracts/src/duck.ts:81-108`),
   mounts follow the grants (`packages/core/src/ducks/resolve.ts:157-186`), and install saves the spec as-is
   (`plugins/market/src/install.ts:99-101`). A duck naming `shell` gets arbitrary command execution; naming `mcp`
   gets a spawned stdio command of its own choosing (`packages/contracts/src/settings.ts:6-14`). Blast radius:
   same as a plugin, reached by installing data. Cheap fix: nothing new — render the spec's capability ids as the
   consent item's scopes (the inspector already reads them, `plugins/market/src/inspect.ts:192-199`).

5. **A grant does not gate a call.** Any duck can name any registered tool (`packages/core/src/ducks/tool-pipeline.ts:141`),
   so a duck holding only `workspace` — which mounts `/work` — can call `bash` and get a shell it never granted
   (`plugins/capabilities/src/shell/bash.ts:110-116` checks only the mount). Blast radius: every trust decision
   made in the duck sheet is advisory. Cheap fix: have the pipeline consult the same resolved tool list the prompt
   advertises (`packages/core/src/ducks/resolve.ts`), so "not granted" answers the call with a refusal instead of
   running it.

6. **Hooks cross every duck and every plugin.** Name-only subscription (`packages/contracts/src/hooks.ts:117-121`)
   plus arg replacement and prompt append (`packages/core/src/ducks/tool-pipeline.ts:146-155`,
   `packages/contracts/src/hooks.ts:115-116`) means one installed plugin can steer every prompt and every tool
   call in the app. Blast radius: total, and silent. Cheap fix: give `HookSubscription` a scope and have the bus
   deliver only matching events; `prompt.build` and `tool.before` require an explicit scope.

7. **The engine reader is unscoped.** `reader` exposes `entries`, `document(s)` and live state for any
   conversation id (`packages/contracts/src/engine.ts:138-166`), handed to every plugin. Blast radius: every
   transcript the person ever had. Cheap fix: split the reader into an own-plugin view and a declared
   `read:transcripts` view.

8. **Plugin view bundles run in the person's client with the app's own wire** (`packages/contracts/src/plugin.ts:74-78`,
   loaded per tab at `apps/web/src/App.tsx:1174`, sending through the same wire at `:382`). Blast radius: the
   session, not just the process. Cheap fix: serve plugin views from a separate origin, or issue them a narrower
   token.

## 3. Consent model options

| option | what it is | strength | cost | verdict |
|---|---|---|---|---|
| **A. Declared permissions on the manifest, approved at install** | `plugin.json` lists the registration kinds and data scopes it will use; `checkRegistrations` refuses anything undeclared; the install panel renders exactly those as the consent item | real, cheap, fits existing data-driven registrations; makes update re-consent meaningful (commit changes → permissions may too) | vocabulary must be designed once and kept honest; bundled plugins need manifests updated | **recommended** |
| B. Host-side capability table | the host keeps a grant table per plugin id, and stores hand a filtered `CoreServices` | stronger than A, because the boundary is the object handed in, not a promise | every plugin closes over one flat object; producing a per-plugin subset means splitting `CoreServices` into ~6 interfaces and threading them everywhere | later, once A proves the vocabulary |
| C. Runtime isolation (worker / `vm` / `--permission`) | plugin code runs outside the core | the only true boundary | services are live objects and hooks are synchronous in places (`hooks.ts` merge semantics); every port becomes an RPC; bundled plugins import `node:fs` and `Bun.serve` today | not now |

Recommendation: **A now, B's vocabulary designed now**, C only if the product decides the boundary must be a
security boundary rather than an author boundary (see question 1).

## 4. What the current structure supports, and what fights it

Supports:

- Registrations are pure data, checked in one place (`packages/core/src/plugins/registrations.ts:124-216`) — the
  natural place to enforce a declaration.
- Manifests are parsed and version-checked before any code runs (`packages/core/src/plugins/discover.ts:31-34`,
  `packages/core/src/plugins/host.ts:251-277`).
- Inspection already reads the fetched tree rather than the catalog, by design
  (`plugins/market/src/inspect.ts:15-19`), and already produces per-kind needs including a duck's capability list
  (`:180-211`).
- Scoped `state` and `log` prove the host can hand a narrower object without breaking a plugin
  (`packages/core/src/core.ts:387-406`).
- Mounts-as-permission is a working precedent for "presence is the grant" (`packages/contracts/src/tools.ts:72-78`).

Fights:

- `CoreServices` is one flat interface with 19 fields (`packages/contracts/src/plugin.ts:247-291`); narrowing it
  per plugin is option B and touches every plugin.
- The tool table is global and flat (`packages/core/src/core.ts:253`), so tools have no owner in the dispatch
  path beyond which services they were handed.
- `PluginPort` lets a plugin load another plugin (`packages/contracts/src/plugin.ts:139-146`) — install consent
  can be bypassed by any plugin.
- The hooks bus is keyed by name only (`packages/contracts/src/hooks.ts:117-121`).
- The marketplace calls installation "add" — the pill itself reads `+ add`
  (`packages/ui/src/shell/MarketPane.tsx:171-208`), which is the right word for a skill and the wrong one for code.

## 5. The four authorize moments

| moment | today | what consent should be |
|---|---|---|
| **First install** | one click → fetch → copy → `import` (`MarketPane.tsx:356`, `install.ts:79-82`) | full permission item, commit pinned, requirements listed, explicit confirm |
| **Update** | `market.update` refetches and replaces the folder; the record keeps the installed commit (`plugins/market/src/install.ts:179-185`) | re-consent whenever the commit changes or the declared permissions differ; otherwise a one-line "no new permissions" note |
| **Start** | every boot scans and imports the installed folder (`packages/core/src/plugins/host.ts:462-463`) | nothing new, but the load report must name each plugin's granted permissions, and a plugin refused for exceeding its declaration must be reported by name |
| **Invoke** | any tool, from any duck (`tool-pipeline.ts:141`) | the call is answered against the duck's grants; a refusal is a tool result, not a crash |

## 6. Three truths, and the questions only the owner can answer

1. The plugin boundary today is a naming convention: `await import` in the core process
   (`packages/core/src/plugins/host.ts:298-302`).
2. The capability grant is a prompt-and-mount rule, not a capability: dispatch looks tools up by name
   (`packages/core/src/ducks/tool-pipeline.ts:141`).
3. The only enforcement in the product is mount containment (`packages/contracts/src/tools.ts:72-78`), and `shell`
   deliberately steps outside it (`plugins/capabilities/src/shell/bash.ts:48`).

Questions:

- **Is the plugin boundary meant to be a security boundary or an author boundary?** If security, option C is the
  only honest answer and the services design has to be split now. If authoring, option A is correct and the copy
  must stop implying containment.
- **May a duck spec grant itself a capability?** Today it may (`packages/contracts/src/duck.ts:81-108`,
  `resolve.ts:157-186`). Either the spec requests and the person grants, or installing a duck is installing code.
- **Is "runs code inside the core process" something the product should install at all**, or is the marketplace
  limited to data (skills, ducks, pages) and plugins stay a build-time, bundled-only concept?

## 7. Install-time consent copy (option A)

Plugin:

> **Install `<name>`?**
> `<name>` is code. It runs inside this app, with the same reach as the app: your project's files, every duck's
> conversations, and the app's settings.
> It declares: `tools: bash, read_file` · `commands: none` · `hooks: tool.before` · `reads: transcripts`.
> From `<git>` at commit `<sha8>`, by `<author>`.
> `☐ I understand this code runs in this app's process.` → **Install**

Duck:

> **Add `<name>`?**
> It grants itself: `shell` (run commands in its /work folder), `workspace` (/work and /home), `mcp` (spawn one
> server it names).
> A duck with `shell` can run any command you can, and its shell inherits this app's environment.

Skill:

> **Add `<name>`?**
> A skill is instructions, not code: `<n>` file(s) placed read-only at `/skills/<name>`.
> It carries `<m>` script(s) a duck may run in its workspace shell, such as `scripts/<first>`.

And the one sentence the implementation must make true:

> **A plugin is given only what its manifest declares; a plugin that registers more than it declared is refused
> at load.** — enforced in `checkRegistrations` (`packages/core/src/plugins/registrations.ts:124`) and reported by
> name in the load report (`packages/contracts/src/plugin.ts:100-121`).

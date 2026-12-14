---
title: Provider keys in the keychain
date: 2026-12-11
description: Where a provider key goes today, the Bun keychain API, three places the secret store could live, and the questions to decide.
tags: [providers, keychain, secrets, settings]
---

# Provider keys: what happens today, and where a keychain store belongs

Read on branch `arch-keychain`, 2026-12-11; every claim cites this branch, not the December report.
Correction up front: **there is no key field in Settings today.** The contract has a slot, the core drops it,
and no interface code sends it. The screen says "no key" because the environment is the only place a key is
looked for.

## 1. The path a typed key takes

- The slot: `SettingsKeyWriteSchema` (`packages/contracts/src/settings.ts:96-99`), carried by
  `SettingsWriteSchema.key` (`:107-110`) and by `settings.set` (`packages/contracts/src/wire.ts:271` type,
  `:346` request, `:404` reply `null`).
- Nothing produces it: the sheet's whole-document save sends `{ settings: next }` only
  (`apps/web/src/App.tsx:635`; the mock reads the same, `apps/web/src/connection/mock.ts:719`).
- The core drops it: the handler writes `payload.settings`, mirrors it into a document, returns null
  (`packages/core/src/core.ts:975-981`). `payload.key` is never read.
- No key input exists in `packages/ui/src/shell`: "API key", "sk-", "Paste" match only the note at
  `packages/ui/src/shell/ProvidersPane.tsx:753`.
- The nearest thing: the provider page's environment rows write `ProviderEntry.env` into `settings.json` as
  plain text (`ProvidersPane.tsx:603-762` → `page-parts.tsx:354` `EnvRows`).
- `hasKey`: the parameter of `statusOf` (`packages/engine-pi/src/providers.ts:41-45`), set from
  `catalog.getAuth(provider.id) !== undefined` (`providers.ts:30-31`), shown as the row line
  (`ProvidersPane.tsx:299`) and the pill (`:538-544`). "no key in the environment" (`providers.ts:42`) is
  accurate: environment is the only source.

## 2. How a key reaches a model call

- The catalog is built once at startup, `createModelCatalog()` (`packages/app/src/compose.ts:136`), and the
  engine's provider source is registered with it: `providers: [engineProviders(models)]` (`compose.ts:166`,
  source at `packages/engine-pi/src/providers.ts:19`).
- Every provider gets `auth: { apiKey: envApiKeyAuth(name, provider.apiKeys ?? []) }`
  (`packages/engine-pi/src/model.ts:194`); the pi-ai builtins take auth from their own definitions in the
  loop over openai, openrouter, cerebras, deepseek, google (`model.ts:152-160`).
- Providers today: those five plus the OpenAI-compatible AIHub gateway (`model.ts:54-64`), the seeded default
  and head of the reaction chain (`model.ts:88-100`).
- Variable names come from each provider's `apiKeys`: AIHub `["AIHUB_API_KEY","WORK_AIHUB_API_KEY"]`
  (`model.ts:57`), builtins from pi-ai via `envApiKeyAuth`. All of them need a key; with none, `getAuth`
  resolves nothing and the status line says not-connected.
- Custom agents are the one live stored value: `configuredAgents()` spreads
  `providerEntry(settings, agent.id).env` over the agent's env (`plugins/driver-acp/src/agents.ts:18`), and
  the driver passes it to the spawned process (`plugins/driver-acp/src/runtime.ts:127`).
- So `ProviderEntry.env` has exactly one reader (`agents.ts:18`): for an engine provider those rows are
  written and never read — pasting a key there does nothing for a model call.

## 3. Bun 1.4 has a keychain API

- `Bun.secrets` with `get`, `set`, `delete` (probed on 1.4.4: `type: object`, keys `["get","set","delete"]`;
  reading a missing name returned `null`, no throw; nothing was written or deleted).
- Shape: `{ service, name }` (positional accepted), async, string values, platform length limits. Backed by
  the OS store: macOS Keychain, Linux Secret Service/libsecret, Windows Credential Manager
  (`bun.sh/docs/runtime/secrets`).
- Caveats from its docs: marked **experimental** ("may change"); on Linux the secret-service daemon must be
  running, and behaviour without it is undocumented — treat a rejection as "keychain unavailable"
  ([INFERENCE] that it rejects rather than returns null).
- Alternatives: macOS `security add-generic-password/find-generic-password`, Linux `secret-tool`, Windows
  DPAPI. Cost: a subprocess per call, a branch per OS, and macOS's `-w <value>` puts the secret in the
  argument list. `Bun.secrets` removes all three; our own contract contains its churn.

## 4. Where the store belongs — three options

**A. `SecretStore` in `packages/contracts`, implemented in `packages/app`, injected.** New
`packages/contracts/src/secrets.ts`: `has/get/set/delete` by provider id; one implementation over
`Bun.secrets` (`service: "ducc"`, `name: providerId`) in `packages/app/src/keychain.ts`, plus a memory one
for tests. `compose.ts` builds it and passes it to the core (to answer `hasKey` and write/delete) and to the
catalog (`createModelCatalog(store)`). `settings.set` then honours the slot it already has: `payload.key` →
`store.set`, so `writeSettingsFile` (`core.ts:976`) only ever sees the document; `hasKey` becomes
store-or-environment. Tests: memory store in core and engine tests; one core test that the value never lands
in `settings.json`; one catalog test that the store beats a missing variable. No keychain → the command
returns a readable error, Settings shows it, `hasKey` stays false. Touches: contracts, app, core, engine-pi,
one new verb in wire.

**B. Same contract as a plugin, via a new registration kind.** A `SecretStorePlugin` contract, a kind in
`packages/core/src/plugins/registrations.ts`, an implementation in `plugins/secret-keychain/`. Benefit: a
headless build swaps in a file store without touching `packages/app` — the open/closed answer. Cost: the
catalog is built at startup (`compose.ts:136`) before plugins register, so the store is resolved before the
lifecycle anyway and the plugin wraps a value passed down regardless. Worth it only if a second store is
near-term.

**C. Inside `packages/engine-pi`, calling the keychain directly.** Smallest diff, but policy in a low package,
an OS call hidden behind a model catalog, and the core cannot answer `hasKey` for providers it does not run
(custom agents). Rejected by the dependency rule in AGENTS.md.

Precedence: **keychain first, environment second** — a pasted key wins over a stale variable, machines that
only set variables keep working, and "key saved" describes the key actually used (recommended). Environment
first makes Settings a fallback whose badge can say "saved" while another key runs; defensible only if the
status line also names the winning source.

## 5. What must never happen, checked against the code

- Settings document: safe only because the core ignores `key` (`core.ts:975-981`); the separate schema
  (`settings.ts:43-65` vs `:96-99`) is what keeps it so once the slot is honoured.
- Database/snapshot: `settings.set` mirrors the file into a document (`core.ts:977-978`) — the file never
  holding the key covers both.
- Logs: nothing logs payloads today; the handler's error path must not stringify one now that it carries a
  secret.
- Wire: `settings.get` returns the file (`core.ts:973`), `providers.list` a catalog of names, statuses and
  models (`wire.ts:405`) — neither may gain a value, only `has`.
- Ducks and plugins: proven exposure is a custom agent's process env (`runtime.ts:127`) and the page's own
  warning that ducks' commands can read those values (`ProvidersPane.tsx:753`). A keychain value must never
  enter that merge, nor be copied into `process.env` — that would make the keychain pointless.
- Errors: keep the current provider-id-plus-status shape (`model.ts`'s `${provider.id} listed no models:
  HTTP ${status}`), never the header.

## 6. Replace and remove in Settings

Nothing exists: no field, no "saved" mark, no remove. Smallest change reusing the page's own parts: one
`Section` (`page-parts.tsx:117`) with a "key" kicker on the provider page, holding a `Field`
(`page-parts.tsx:159`) over the same masked `ValueInput` and `TrashButton` `EnvRows` uses
(`page-parts.tsx:354`), a save action, and a state line read from `hasKey` with the existing pill tones
(`ProvidersPane.tsx:538-544`). No new styling or component. Replace is the same set; remove is
`providers.removeKey`, added beside the other verbs (`wire.ts:147-153`). Writing through `settings.set`'s
existing `key` slot means no new request type.

## 7. Recommendation

1. `SecretStore` (`has/get/set/delete` by provider id) in `packages/contracts`; one `Bun.secrets`
   implementation in `packages/app` (`service: "ducc"`), memory one for tests.
2. Inject it in `compose.ts` into the core and `createModelCatalog`; resolve auth keychain → environment.
3. Honour the `key` slot at `core.ts:975` and add `providers.removeKey`; keep the value out of the document,
   snapshot and wire.
4. Leave `ProviderEntry.env` as the custom agent's own environment (`agents.ts:18`); never widen it.
5. Ship the Settings row in the same change — a store with no UI still says "no key".

Owner questions:
1. **Precedence:** keychain first then environment (recommended), or environment first with the winning
   source shown?
2. **Scope:** engine providers only, or custom agents too (their env rows move to the keychain, process env
   assembled at spawn)?
3. **No keychain (headless Linux):** refuse to start with a clear message, or run showing "keychain
   unavailable" and environment-only keys?

import { CommandError, type Capability, type Settings } from "@duck/contracts"
import { publicSettings } from "./public-settings"
import { validateConfig } from "../ducks/grants"
import type { SettingsStore } from "../storage/settings"
import type { Providers } from "../providers/dispatch"
import type { Core } from "../core"

type Ports = Pick<Core, "commands"> & {
  settings: SettingsStore
  local: boolean
  providers: Providers
  refreshDefaultModel(): Promise<void>
  capabilities: Readonly<Record<string, Capability>>
}

export function registerProviders({ commands, providers, settings, local, capabilities, refreshDefaultModel }: Ports): void {
  commands.on("settings.get", settings.read)

  function validate(next: Settings, previous: Settings) {
    for (const [id, config] of Object.entries(next.capabilityDefaults)) {
      validateConfig(capabilities[id], config, previous.capabilityDefaults[id])
    }
    return next
  }

  commands.on("settings.set", async payload => {
    if (payload.key && !local) {
      throw new CommandError("forbidden", "Use the provider API key control to change a saved key.")
    }
    await settings.update(previous => validate(payload.settings, previous))
    if (payload.key) await providers.writeKey(payload.key)
    await refreshDefaultModel()
    return null
  })
  commands.on("settings.public", async () => {
    const [catalog, current] = await Promise.all([providers.catalog(), settings.read()])
    return publicSettings(current, catalog.providers, capabilities).snapshot
  })
  commands.on("settings.update", async input => {
    const catalog = await providers.catalog()
    await settings.update(previous => {
      const next = publicSettings(previous, catalog.providers, capabilities).apply(input)
      try {
        return validate(next, previous)
      } catch (error) {
        // A plugin's full-schema validation error can name fields outside the public projection.
        if (error instanceof CommandError) throw new CommandError("invalid-settings", "Could not save these defaults.")
        throw error
      }
    })
    await refreshDefaultModel()
    return null
  })

  commands.on("providers.key.set", async write => {
    await providers.writeKey(write)
    await refreshDefaultModel()
    return null
  })
  commands.on("providers.list", () => providers.catalog())

  if (!local) return
  commands.on("providers.scan", async () => ({ providers: await providers.scan() }))

  commands.on("providers.registry.search", async (payload) => ({
    entries: await providers.registrySearch(payload.query),
  }))

  commands.on("providers.registry.install", async (payload) => {
    await providers.registryInstall(payload.source, payload.entryId)
    return null
  })

  commands.on("providers.registry.remove", async (payload) => {
    await providers.registryRemove(payload.source, payload.entryId)
    return null
  })

  commands.on("providers.restart", async (payload) => {
    await providers.restart(payload.providerId)
    return null
  })

  commands.on("providers.checkUpdate", async (payload) => providers.checkUpdate(payload.providerId))
}

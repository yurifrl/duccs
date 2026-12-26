import type { Capability } from "@duck/contracts"
import { validateConfig } from "../ducks/grants"
import { readSettingsFile, writeSettingsFile } from "@duck/contracts/settings-file"
import type { Providers } from "../providers/dispatch"
import type { Core } from "../core"

type Ports = Pick<Core, "commands" | "paths" | "documents"> & {
  providers: Providers
  capabilities: Readonly<Record<string, Capability>>
}

export function registerProviders({ commands, providers, paths, documents, capabilities }: Ports): void {
  commands.on("settings.get", async () => readSettingsFile(paths.settingsFile))

  commands.on("settings.set", async (payload) => {
    const previous = readSettingsFile(paths.settingsFile).capabilityDefaults
    for (const [id, config] of Object.entries(payload.settings.capabilityDefaults)) {
      validateConfig(capabilities[id], config, previous[id])
    }
    // A key travels beside the document and lands in the store, so the file, the document and
    // every read of either hold settings only (§11). It is the last thing written, so a settings
    // write that fails leaves the store as it was; a store that refuses is reported instead.
    writeSettingsFile(paths.settingsFile, payload.settings)
    await documents.write([
      { kind: "settings", id: "settings", body: readSettingsFile(paths.settingsFile) },
    ])
    if (payload.key !== undefined) await providers.writeKey(payload.key)
    return null
  })

  commands.on("providers.list", () => providers.catalog())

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

import {
  MODEL_DRIVER_ID,
  type Provider,
  type ProviderSource,
  type ProviderStatus,
} from "@duck/contracts"

import type { EngineModels } from "./model"

/** The key the composition root seeds the engine's source under (§2, §3). */
const ENGINE_PROVIDER_SOURCE_ID = "engine"

/**
 * The engine's providers (§3): every provider the bundled catalog carries, with the models this
 * environment can run and a status line saying whether it has a key. Reading the catalog is local,
 * as `list` must be: the key comes from the environment and the models are what the catalog already
 * holds, so a turn resolves without starting anything.
 */
export function engineProviders(catalog: EngineModels): ProviderSource {
  return {
    id: ENGINE_PROVIDER_SOURCE_ID,
    async list(): Promise<Provider[]> {
      const providers: Provider[] = []
      for (const provider of catalog.getProviders()) {
        const auth = await catalog.getAuth(provider.id).catch(() => undefined)
        const models = await catalog.getAvailable(provider.id).catch(() => [])
        providers.push({
          id: provider.id,
          name: provider.name,
          driver: MODEL_DRIVER_ID,
          status: statusOf(auth !== undefined, models.length),
          models: models.map((model) => ({ id: model.id, name: model.name })),
        })
      }
      return providers
    },
  }
}

/** The line the list shows: a key and the models it opens, or the one thing that is missing. */
function statusOf(hasKey: boolean, modelCount: number): ProviderStatus {
  if (!hasKey) return { state: "not-connected", line: "no key in the environment" }
  if (modelCount === 0) return { state: "connected", line: "no models listed yet" }
  return { state: "connected", line: `${modelCount} ${modelCount === 1 ? "model" : "models"}` }
}

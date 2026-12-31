import type { AuthResult } from "@earendil-works/pi-ai"

import {
  MODEL_DRIVER_ID,
  type Provider,
  type ProviderKey,
  type ProviderSource,
  type ProviderStatus,
} from "@duck/contracts"

import type { EngineModels } from "./model"

/** The key the composition root seeds the engine's source under (§2, §3). */
const ENGINE_PROVIDER_SOURCE_ID = "engine"

/** The label pi-ai gives a key it took from the store the catalog was handed (§11). */
const SAVED_KEY_SOURCE = "stored credential"

/**
 * The engine's providers (§3): every provider the bundled catalog carries, with the models this
 * environment can run, where its key came from, and a status line saying whether it has one. Reading
 * the catalog is local, as `list` must be: the key is read from the app's store or the environment and
 * the models are what the catalog already holds, so a turn resolves without starting anything.
 */
export function engineProviders(catalog: EngineModels): ProviderSource {
  return {
    id: ENGINE_PROVIDER_SOURCE_ID,
    async list(): Promise<Provider[]> {
      const providers: Provider[] = []
      for (const provider of catalog.getProviders()) {
        const auth = await catalog.getAuth(provider.id).catch(() => undefined)
        const models = await catalog.getAvailable(provider.id).catch(() => [])
        const key = keyOf(auth)
        providers.push({
          id: provider.id,
          name: provider.name,
          driver: MODEL_DRIVER_ID,
          status: statusOf(auth !== undefined, models.length),
          models: models.map((model) => ({ id: model.id, name: model.name })),
          key,
        })
      }
      return providers
    },
  }
}

/**
 * Where a provider's key is (§11): a key the person saved in the app's store, or one the environment
 * it was started in already had. pi-ai names the source it resolved, so the row repeats its answer
 * rather than reading the store a second time.
 */
function keyOf(auth: AuthResult | undefined): ProviderKey {
  if (auth?.source === SAVED_KEY_SOURCE) return { saved: true }
  return auth?.source === undefined ? { saved: false } : { saved: false, source: auth.source }
}

/** The line the list shows: a key and the models it opens, or the one thing that is missing. */
function statusOf(hasKey: boolean, modelCount: number): ProviderStatus {
  if (!hasKey) return { state: "not-connected", line: "no key saved and none in the environment" }
  if (modelCount === 0) return { state: "connected", line: "no models listed yet" }
  return { state: "connected", line: `${modelCount} ${modelCount === 1 ? "model" : "models"}` }
}

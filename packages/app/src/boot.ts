import { type EngineStorage, type SecretStore, type Settings, MAX_PARALLEL_REQUESTS, MAX_PROCESS_REQUESTS } from "@duck/contracts"
import { type Logger, scopedLog } from "@duck/core"
import {
  createEngine, createModelCatalog, engineProviders, type EngineModels, openTransientEngine, reactionModel,
} from "@duck/engine-pi"

/** How hard the default model thinks when neither the settings nor the duck say (§3). */
export const DEFAULT_THINKING = "medium" as const

/**
 * The default duck model (§11): the settings' one when they name it, else the
 * first model of the engine's reaction chain whose provider has a key here.
 * Both carry a thinking level, so a duck that names a model without one still
 * runs at a level the app chose instead of the provider's default (§3).
 */
export async function defaultModel(
  models: EngineModels,
  settings: Settings,
): Promise<Settings["defaultModel"]> {
  const named = settings.defaultModel
  if (named !== undefined) {
    return named.thinking === undefined ? { ...named, thinking: DEFAULT_THINKING } : named
  }
  try {
    return await reactionModel(models)
  } catch {
    // No provider has a key: the duck sheet says so, and a turn that needs a
    // model refuses with its own line instead of the app dying at start (§11).
    return undefined
  }
}

/** The same Pi harness and request limits apply to either database. The caller
 * owns the engine after startup and closes it last, releasing storage. */
export async function boot(options: {
  storage: EngineStorage
  models?: EngineModels
  secrets: SecretStore
  log: Logger
}) {
  const { storage, secrets, log } = options
  try {
    const models = options.models ?? createModelCatalog(secrets, scopedLog(log, "engine"))
    const engine = await createEngine({
      storage, models,
      transient: () => openTransientEngine(models),
      report: ({ kind, error }) =>
        log.warn("engine", "engine report", {
          kind,
          error: error instanceof Error ? (error.stack ?? error.message) : error,
        }),
    })
    return {
      storage, engine, secrets, log,
      providers: [engineProviders(models)],
      selectDefaultModel: (settings: Settings) => defaultModel(models, settings),
      requestLimits: { perConnection: MAX_PARALLEL_REQUESTS, process: MAX_PROCESS_REQUESTS },
    }
  } catch (error) {
    await storage.host.close()
    throw error
  }
}

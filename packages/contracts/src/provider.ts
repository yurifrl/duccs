import { z } from "zod"
import { providerEntry, type Settings } from "./settings"

/**
 * Providers (§3): the places a duck's models come from, and the one thing that decides how a turn
 * on a duck runs. A provider names the driver that runs a duck on it, so a duck carries no driver
 * of its own; the model it names names the provider, and the provider names the loop.
 */

/**
 * A JSON Schema document, as the app draws a form from it without knowing a single field name; the
 * source converts the provider's own schema to this shape, as the host does a capability's (§3, §11).
 */
export type JsonSchema = Record<string, unknown>

/**
 * The engine's own loop (§3, §5): the driver a provider reports when its turns run in the bundled
 * engine rather than in an agent a plugin carries. No plugin registers it, so `resolve.ts` is the
 * one place that knows this id is built in.
 */
export const MODEL_DRIVER_ID = "model"

/** What a provider's status line says: it can run a turn, needs a key, is not installed, or failed. */
export const ProviderStatusSchema = z.object({
  state: z.enum(["connected", "not-connected", "not-downloaded", "error"]),
  /** The one line the providers list shows under the name. */
  line: z.string(),
})
export type ProviderStatus = z.infer<typeof ProviderStatusSchema>

/** A model a provider offers: the id a duck names in its `ModelRef`, and the name a list shows. */
export const ProviderModelSchema = z.object({
  id: z.string(),
  name: z.string(),
})
export type ProviderModel = z.infer<typeof ProviderModelSchema>

/** A provider's runtime, as its source reports it (§3): what is here, and what an update found. */
export const ProviderVersionSchema = z.object({
  version: z.string(),
  /** Who put it there: the person, or the app's own bundle. */
  installedBy: z.string().optional(),
  /** The newer version `providers.checkUpdate` found, when it found one. */
  available: z.string().optional(),
})
export type ProviderVersion = z.infer<typeof ProviderVersionSchema>

/**
 * Where a provider's key is, as its row says it (§3, §11): saved in the app's own store, or taken
 * from the environment the app was started in. A saved key wins over the environment, so the two
 * are never both "the key in use" and the page never has to say which one wins.
 */
export const ProviderKeySchema = z.object({
  /** A key is saved for this provider, and the Remove control acts on it. */
  saved: z.boolean(),
  /** What the key in use came from, when one was found and none was saved: e.g. `OPENAI_API_KEY`. */
  source: z.string().optional(),
})
export type ProviderKey = z.infer<typeof ProviderKeySchema>

/** A provider (§3): a place a duck's models come from, and the driver a turn on it runs. */
export const ProviderSchema = z.object({
  /** What `ModelRef.provider` names: "claude", "omp", "aihub". */
  id: z.string(),
  name: z.string(),
  /** The registered driver that runs a duck on this provider; the id a plugin registered. */
  driver: z.string(),
  status: ProviderStatusSchema,
  models: ProviderModelSchema.array(),
  /** The runtime behind the provider: its version, who installed it, an update that exists. */
  version: ProviderVersionSchema.optional(),
  /** The provider's own settings, drawn by `SchemaForm`; the core knows none of its fields. */
  configSchema: z.record(z.string(), z.unknown()).optional(),
  /** The person added it, so it can be edited and deleted. */
  custom: z.boolean().optional(),
  /**
   * The last answer to the provider's own usage command (§3): what an agent says about its plan,
   * kept so the page shows it without asking again on every read.
   */
  usage: z.string().optional(),
  /** Where this provider's key is; a source that knows nothing about keys leaves it out (§11). */
  key: ProviderKeySchema.optional(),
})
export type Provider = z.infer<typeof ProviderSchema>

/** A provider its source found on this computer but has not added (§3): "Found on this computer". */
export const FoundProviderSchema = z.object({
  /** The id it takes once added; a found runtime the person adds keeps the id it was found by. */
  id: z.string(),
  name: z.string(),
  /** What it is, in one line: where it was found and the version it reports. */
  line: z.string(),
})
export type FoundProvider = z.infer<typeof FoundProviderSchema>

/** An entry in a provider's registry (§3): an agent or runtime the person may install. */
export const RegistryEntrySchema = z.object({
  id: z.string(),
  /** The source whose registry lists it: an install goes back to the one that search answered from. */
  source: z.string(),
  name: z.string(),
  description: z.string(),
})
export type RegistryEntry = z.infer<typeof RegistryEntrySchema>

/**
 * A place providers come from (§2, §3), registered by a plugin. It lists what it offers right now,
 * so a provider added while the app runs appears without a reload, as `MarketSource` does (§9).
 * The page shows a control only when the source has the verb behind it.
 */
export interface ProviderSource {
  /** The key the host registers the source under, and the one `providers.registry.*` dispatch by. */
  id: string
  /**
   * The providers this source offers at this moment, each with its status and its models. The core
   * calls it to resolve every turn, so it must be cheap: read what the source already holds, and
   * start no process and make no network request.
   */
  list(): Promise<Provider[]>
  /** "Found on this computer": runtimes this source can see, which nobody has added yet. */
  scan?(): Promise<FoundProvider[]>
  /** The registry this source can install from, when it has one. */
  registry?: ProviderRegistry
  /** "Restart agents", "Restart": the runtime the provider runs on is started again. */
  restart?(providerId?: string): Promise<void>
  /** "Check for updates": the version behind the provider, and the newer one when there is one. */
  checkUpdate?(providerId: string): Promise<ProviderVersion>
}

/** The registry a source can install from; an install adds the provider it carries (§3). */
export interface ProviderRegistry {
  search(query: string): Promise<RegistryEntry[]>
  install(entryId: string): Promise<void>
  remove(entryId: string): Promise<void>
}

/**
 * The verbs a source may carry (§3). `scan` finds agents on this computer, `registry` installs them
 * from a catalogue; the other two are the controls on a provider's own page. The page draws a
 * control only when the verb behind it is here, so it never shows one that does nothing.
 */
export const PROVIDER_VERBS = ["scan", "registry", "restart", "checkUpdate"] as const
export type ProviderVerb = (typeof PROVIDER_VERBS)[number]

/** A provider source as the page sees it (§3): the providers it lists now, and the verbs it carries. */
export const ProviderSourceInfoSchema = z.object({
  id: z.string(),
  /**
   * The provider ids it lists. The first source to list an id owns it, so the verbs behind that row
   * are the ones here and not another source's.
   */
  providers: z.string().array(),
  verbs: z.enum(PROVIDER_VERBS).array(),
})
export type ProviderSourceInfo = z.infer<typeof ProviderSourceInfoSchema>

/** The providers and the sources behind them, as the sources answer (§3). */
export const ProviderRowsSchema = z.object({
  providers: ProviderSchema.array(),
  sources: ProviderSourceInfoSchema.array(),
})
export type ProviderRows = z.infer<typeof ProviderRowsSchema>

/** What `providers.list` answers (§3): every provider the sources offer now, and the sources behind them. */
export const ProviderCatalogSchema = ProviderRowsSchema.extend({
  /** Whether this computer has a store a key can be saved in; without one the page says so (§11). */
  keyStoreAvailable: z.boolean(),
})
export type ProviderCatalog = z.infer<typeof ProviderCatalogSchema>

/** The verbs behind one provider: those of the source that lists it (§3). */
export function providerVerbs(catalog: ProviderCatalog, providerId: string): ProviderVerb[] {
  return catalog.sources.find((source) => source.providers.includes(providerId))?.verbs ?? []
}

/** Whether any loaded source carries a verb; a block built on one is drawn only when this is true (§3). */
export function hasProviderVerb(catalog: ProviderCatalog, verb: ProviderVerb): boolean {
  return catalog.sources.some((source) => source.verbs.includes(verb))
}

/**
 * The providers a picker offers (§3): those whose settings entry leaves them on, each with the models
 * it leaves visible. Every model picker filters through here, so none offers a provider switched off
 * or a model the person hid.
 */
export function pickableProviders(
  providers: readonly Provider[],
  settings: Settings | undefined,
): Provider[] {
  if (settings === undefined) return [...providers]
  const shown: Provider[] = []
  for (const provider of providers) {
    const entry = providerEntry(settings, provider.id)
    if (!entry.enabled) continue
    const hidden = new Set(entry.hiddenModels)
    shown.push(
      hidden.size === 0
        ? provider
        : { ...provider, models: provider.models.filter((model) => !hidden.has(model.id)) },
    )
  }
  return shown
}

/**
 * The model ids a provider's entry hides after showing or hiding some of them (§3): showing takes an
 * id off the list, hiding puts it on, and an id the provider no longer lists stays as it was. The
 * row switch and "Hide all" are the same call, one id or every id.
 */
export function hiddenIdsAfter(
  hidden: readonly string[],
  ids: readonly string[],
  hide: boolean,
): string[] {
  const changed = new Set(ids)
  const kept = hidden.filter((id) => !changed.has(id))
  return hide ? [...kept, ...ids] : kept
}

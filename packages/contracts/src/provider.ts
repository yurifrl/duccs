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
export interface ProviderStatus {
  state: "connected" | "not-connected" | "not-downloaded" | "error"
  /** The one line the providers list shows under the name. */
  line: string
}

/** A model a provider offers: the id a duck names in its `ModelRef`, and the name a list shows. */
export interface ProviderModel {
  id: string
  name: string
}

/** A provider's runtime, as its source reports it (§3): what is here, and what an update found. */
export interface ProviderVersion {
  version: string
  /** Who put it there: the person, or the app's own bundle. */
  installedBy?: string
  /** The newer version `providers.checkUpdate` found, when it found one. */
  available?: string
}

/** A provider (§3): a place a duck's models come from, and the driver a turn on it runs. */
export interface Provider {
  /** What `ModelRef.provider` names: "claude", "omp", "aihub". */
  id: string
  name: string
  /** The registered driver that runs a duck on this provider; the id a plugin registered. */
  driver: string
  status: ProviderStatus
  models: ProviderModel[]
  /** The runtime behind the provider: its version, who installed it, an update that exists. */
  version?: ProviderVersion
  /** The provider's own settings, drawn by `SchemaForm`; the core knows none of its fields. */
  configSchema?: JsonSchema
  /** The person added it, so it can be edited and deleted. */
  custom?: boolean
  /**
   * The last answer to the provider's own usage command (§3): what an agent says about its plan,
   * kept so the page shows it without asking again on every read.
   */
  usage?: string
}

/** A provider its source found on this computer but has not added (§3): "Found on this computer". */
export interface FoundProvider {
  /** The id it takes once added; a found runtime the person adds keeps the id it was found by. */
  id: string
  name: string
  /** What it is, in one line: where it was found and the version it reports. */
  line: string
}

/** An entry in a provider's registry (§3): an agent or runtime the person may install. */
export interface RegistryEntry {
  id: string
  /** The source whose registry lists it: an install goes back to the one that search answered from. */
  source: string
  name: string
  description: string
}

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

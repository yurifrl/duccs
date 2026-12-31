import { z } from "zod"

import type { CatalogDrawableName } from "./catalog"
import { CommandError } from "./command-error"
import type { Capability, DuckDriver, PromptSection } from "./duck"
import type { Engine } from "./engine"
import type { HookSubscription } from "./hooks"
import type { MarketSource } from "./market"
import type { ReviewPort } from "./review"
import type { MessageContextPort } from "./message-context"
import type { ProviderSource } from "./provider"
import type { SaveTarget } from "./save"
import type {
  AccessPort,
  Commands,
  DuckPort,
  MarketPort,
  SavePort,
  SkillPort,
  StatePort,
  SurfacePort,
  HarnessPort,
  KeyPort,
  LogPort,
  TurnPort,
} from "./services"
import type { ProjectPaths } from "./settings"
import type { DeclaredSurfaceAction, SurfaceRenderer } from "./surface"
import type { Tool } from "./tools"
import type { WatchPort } from "./watch"
import type { ChannelWorkspace } from "./workspace"

/**
 * One version a range may name: `1`, `1.2`, `1.2.3`, each part a number or `x`
 * for "any", with the `v` prefix and the prerelease and build suffixes the range
 * parser accepts (§2).
 */
const RANGE_VERSION_TEXT =
  String.raw`v?(?:\d+|[xX*])(?:\.(?:\d+|[xX*])){0,2}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?`

const RANGE_VERSION = new RegExp(`^${RANGE_VERSION_TEXT}$`)

/**
 * One comparator: `*`, a bare version, or an operator, the spaces that may follow
 * it, and its version — `>= 0.1.0` reads the same as `>=0.1.0` (§2).
 */
const RANGE_COMPARATOR = `(?:>=|<=|>|<|=|\\^|~)?\\s*(?:${RANGE_VERSION_TEXT})|\\*`

/** A branch's comparators, one after the other, with spaces between them (§2). */
const RANGE_COMPARATOR_LIST = new RegExp(
  `^\\s*(?:${RANGE_COMPARATOR})(?:\\s+(?:${RANGE_COMPARATOR}))*\\s*$`,
)

/**
 * True when `value` is a semver range rather than merely some text: one or more
 * branches joined with `||`, each branch a set of comparators or one `low - high`
 * pair. The host reads the requirement with a parser that answers "satisfied" for
 * text it cannot parse, so a requirement that is not a range would admit every
 * build; it is refused here, at the manifest, naming the field (§2).
 */
export function isVersionRange(value: string): boolean {
  return value.split("||").every(isRangeBranch)
}

/** One `||` branch: comparators, or the one `low - high` form beside them (§2). */
function isRangeBranch(branch: string): boolean {
  const parts = branch.trim().split(/\s+/).filter((part) => part !== "")
  const [low, hyphen, high] = parts
  if (parts.length === 3 && hyphen === "-") {
    return RANGE_VERSION.test(low ?? "") && RANGE_VERSION.test(high ?? "")
  }
  return RANGE_COMPARATOR_LIST.test(branch)
}

/**
 * A plugin is a folder with a `plugin.json` manifest and one module that returns
 * its registrations (§2). The manifest names the plugin, its version and the app
 * version it needs; the host refuses a plugin whose requirement it does not meet.
 */
export const PluginManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  appVersion: z
    .string()
    .min(1)
    .refine(isVersionRange, "appVersion must be a semver range, such as >=0.1.0"),
  /** Opt in to the compiled server with a registration module that works without local paths. */
  production: z.string().min(1).optional(),
  /** The one prebuilt browser ES module the client loads with `import()` (§6). */
  view: z.string().min(1).optional(),
})
export type PluginManifest = z.infer<typeof PluginManifestSchema>

/** Every kind a plugin may register, in the order §2 lists them. */
export const PLUGIN_REGISTRATION_KINDS = [
  "drivers",
  "tools",
  "capabilities",
  "renderers",
  "tabTypes",
  "triggers",
  "promptSections",
  "saveTargets",
  "marketSources",
  "providers",
  "hooks",
  "tasks",
] as const
export const PluginRegistrationKindSchema = z.enum(PLUGIN_REGISTRATION_KINDS)
export type PluginRegistrationKind = z.infer<typeof PluginRegistrationKindSchema>

/** One registration kind, and the type it registers (§2). */
export interface PluginRegistrations {
  drivers?: DuckDriver[]
  tools?: Tool[]
  capabilities?: Capability[]
  renderers?: Renderer[]
  tabTypes?: TabType[]
  triggers?: TriggerKind[]
  promptSections?: PromptSection[]
  saveTargets?: SaveTarget[]
  marketSources?: MarketSource[]
  /** Where providers come from, one source per plugin that has them (§2, §3). */
  providers?: ProviderSource[]
  hooks?: HookSubscription[]
  tasks?: TaskDefinition[]
}

/** The plugin itself: identity plus its registrations as data (§2). */
export interface Plugin extends PluginManifest {
  registers?: PluginRegistrations
}

/** The two folders a plugin is read from (§2). */
export const PLUGIN_ORIGINS = ["bundled", "installed"] as const
export const PluginOriginSchema = z.enum(PLUGIN_ORIGINS)
export type PluginOrigin = z.infer<typeof PluginOriginSchema>

/** Where a plugin stops when it cannot load (§2): its manifest, its module, its registrations. */
export const PLUGIN_LOAD_STAGES = ["manifest", "module", "registrations"] as const
export const PluginLoadStageSchema = z.enum(PLUGIN_LOAD_STAGES)
export type PluginLoadStage = z.infer<typeof PluginLoadStageSchema>

/** The ids a plugin was granted, by kind: what the host resolved for it (§2). */
export const PluginRegistrationIdsSchema = z.record(
  PluginRegistrationKindSchema,
  z.array(z.string().min(1)),
)
export type PluginRegistrationIds = z.infer<typeof PluginRegistrationIdsSchema>

/** A plugin that loaded: where it was read from and the ids it was granted (§2). */
export const LoadedPluginSchema = z.object({
  id: z.string().min(1),
  /** The folder the module was read from. */
  dir: z.string().min(1),
  origin: PluginOriginSchema,
  registers: PluginRegistrationIdsSchema,
})
export type LoadedPlugin = z.infer<typeof LoadedPluginSchema>

/** A plugin that did not load: the folder, where it stopped and why, in one line (§2). */
export const PluginFailureSchema = z.object({
  dir: z.string().min(1),
  /** Known once the manifest parsed. */
  id: z.string().min(1).optional(),
  origin: PluginOriginSchema,
  stage: PluginLoadStageSchema,
  reason: z.string().min(1),
})
export type PluginFailure = z.infer<typeof PluginFailureSchema>

/**
 * One plugin's line in the load report (§2): loaded with the ids it was
 * granted, or stopped with the stage and reason. A plugin loads whole or not at
 * all, so a refused one carries no ids.
 */
export const PluginLoadReportSchema = z.union([
  z.object({ ok: z.literal(true), plugin: LoadedPluginSchema }).strict(),
  z.object({ ok: z.literal(false), failure: PluginFailureSchema }).strict(),
])
export type PluginLoadReport = z.infer<typeof PluginLoadReportSchema>

/**
 * The loader, so a plugin installs or removes another one without a restart
 * (§2, §9). Installing a plugin is loading its folder; the report says whether
 * it loaded, and the load is refused before any registration is committed.
 */
export interface PluginPort {
  /** Loads one folder and answers its line in the load report (§2). */
  load(dir: string): Promise<PluginLoadReport>
  /** Unloads one plugin by id, idempotently: a second call does nothing (§2). */
  unload(id: string): Promise<void>
  /** Every plugin the host holds, loaded or refused, one report each (§2). */
  list(): Promise<PluginLoadReport[]>
}

/** What a plugin reaches by id from a table another plugin filled (§2, §6). */
export interface Registry<T> {
  /** The registration under one id, or `undefined` when no plugin registered it. */
  get(id: string): T | undefined
}

/** What a renderer's patch answers (§5, §6): the source it produced, or why it refused. */
export interface RendererPatch {
  /** The source after the patch; absent when `errors` is not empty. */
  source?: unknown
  /** What stopped the patch, one line each; empty when it applied. */
  errors: string[]
}

/** The core half of a canvas renderer: its prompt, its schema check and its patch path (§6). */
export interface Renderer {
  /** The renderer id, such as `render-json-render`. */
  id: string
  /** The canvas renderer this core half serves. */
  renderer: SurfaceRenderer
  /** Every type it can draw, the layout containers included. */
  components: CatalogDrawableName[]
  /**
   * The source a canvas holds, as a duck writes it: `canvas_create`'s `source`
   * is validated with this schema (§5, §6).
   */
  source: z.ZodTypeAny
  /**
   * One edit in this library's own language: `canvas_patch`'s `patch` is
   * validated with this schema (§5, §6).
   */
  patchInput: z.ZodTypeAny
  /** The prompt text that tells a duck what this renderer draws. */
  prompt(): string
  /** Validation errors for a source, one line each, empty when it is valid (§6). */
  validate(source: unknown): string[]
  /**
   * Applies one patch and answers the source it produced, or why it refused
   * (§6). Never throws: a refusal is a result the duck reads and fixes.
   */
  patch(source: unknown, patch: unknown): RendererPatch
  /** Every element id the source declares, so an action or comment can name one. */
  elementIds(source: unknown): string[]
  /** Public actions reachable in a published source. No declaration means no terminal actions. */
  actions?(source: unknown): DeclaredSurfaceAction[]
}

/** What a tab may show, and optionally which renderer draws it (§6). */
export interface TabType {
  id: string
  title: string
  renderer?: SurfaceRenderer
  /**
   * A tab the channel has by itself, with no duck behind it (§6): the core opens one in every
   * channel, when the channel is made and at start for the channels that already exist.
   */
  channel?: boolean
}

/** A reason for a duck to wake; a plugin owns each kind (§3). */
export interface TriggerKind {
  id: string
  /** The one line the duck sheet shows. */
  describe(config: unknown): string
  /** The form the sheet and the file reject; throws when the config is invalid. */
  validate(config: unknown): unknown
}

/** Durable work the engine runs, such as the watcher or one schedule timer (§5). */
export interface TaskDefinition {
  id: string
  /**
   * Arms the task and returns the function that disarms it. `state` is this
   * plugin's own durable store, so a schedule timer that must not fire twice
   * after a cold restart keeps its last-fired time there, not in memory (§2, §5).
   */
  start(services: CoreServices, state: StatePort): () => void
}

/** Serves a plugin's own files, published pages and market previews (§6, §9). */
export interface PageServer {
  /** One file from a plugin folder, as a URL the client can load. */
  file(pluginId: string, path: string): string
  /** One published page version, as a URL the client can frame (§6), on the surface's own origin. */
  page(roomId: string, surfaceId: string, version: number): string
  /**
   * Publishes one version's page folder: the files are written under
   * `<pubDir>/<surfaceId>/v<version>` and `page` then serves them (§6). A
   * renderer that draws a page rather than a mounted body calls this when its
   * version is promoted. The folder must carry `PAGE_ENTRY` at its root, may
   * carry `PAGE_MANIFEST` beside it, and is refused beyond `MAX_PAGE_FILES`,
   * `MAX_PAGE_FILE_BYTES` or `MAX_PAGE_BYTES` — the same limits the capability
   * reads a duck's folder under, so a page never publishes what it could not read.
   */
  publish(surfaceId: string, version: number, files: Readonly<Record<string, string>>): void
  /**
   * Serves a market entry's preview folder, before anything is installed (§9):
   * the files land under `<pubDir>/preview/<entryId>` and the answer is the
   * address it can be framed at, on an origin of its own. Refused beyond the
   * same page limits as `publish`, so a preview never frames what a page could
   * not hold.
   */
  preview(entryId: string, files: Readonly<Record<string, string>>): string
}

/** What the host hands a plugin, and nothing else (§2). */
export interface CoreServices {
  /**
   * The registrations the host resolved, by the kind they were registered as:
   * the same shape a load report carries (§2).
   */
  ids: PluginRegistrationIds
  /** Only local hosts expose a data folder. */
  paths?: ProjectPaths
  engine: Engine
  /** The watch tables behind the watcher (§4, §12). */
  watch: WatchPort
  /** Local folders explicitly shared with this duck. Older hosts have no shared folders. */
  workspaces?: { forDuck(roomId: string, duckId: string): Promise<ChannelWorkspace[]> }
  /** The roster and the chain rules behind `ask_duck` (§3, §5). */
  ducks: DuckPort
  /** Admits a duck's turn for a driver, and reads back what it wrote (§3, §5). */
  turns: TurnPort
  /** Opens a duck's turn for a driver that runs its own agent loop (§3, §5). */
  harness: HarnessPort
  /** The version store behind a canvas, so a capability owns no table (§6). */
  surfaces: SurfacePort
  pages: PageServer
  /** This plugin's durable key-value, scoped to it by the host (§2, §5). */
  state: StatePort
  /** The core's log, scoped to this plugin's id, so every entry it writes is its own (§2, §11). */
  log: LogPort
  /** Registers a wire command no core handler answers (§11). */
  commands: Commands
  /** Provider keys, for a plugin that calls a provider itself (§11). Older hosts have none. */
  keys?: KeyPort
  access?: AccessPort
  messageContext?: MessageContextPort
  reviews?: ReviewPort
  /** The registered save targets behind `save.*` (§10). */
  save: SavePort
  /** The installed skills behind `/skills/<name>` (§7, §9). */
  skills: SkillPort
  /** The registered market sources, behind `market.*` and `duck.import` (§9). */
  market: MarketPort
  /** The loader, so a plugin installs or removes another without a restart (§2, §9). */
  plugins: PluginPort
  /** A registered renderer's core half, by the id a canvas names (§6). */
  renderers: Registry<Renderer>
  /** A registered tab type, by the id a canvas names (§6). */
  tabTypes: Registry<TabType>
  /**
   * Unregisters what this plugin registered, idempotently: the plugin calls it
   * itself on teardown, and the host calls the same path when the plugin is
   * replaced or uninstalled, so a second call must do nothing (§2).
   */
  unload: () => void
}

/** Check the host grant before any local plugin touches a path or starts a process. */
export function requireLocalPaths(services: Pick<CoreServices, "paths">): ProjectPaths {
  if (!services.paths) throw new CommandError("unavailable", "This feature requires local filesystem access.")
  return services.paths
}

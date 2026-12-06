import { z } from "zod"

import type { CatalogComponentName } from "./catalog"
import type { Capability, DuckDriver, DuckSpec, PromptSection } from "./duck"
import type { Engine } from "./engine"
import type { HookSubscription } from "./hooks"
import type { MarketSource } from "./market"
import type { SaveTarget } from "./save"
import type { DuckPort, SurfacePort, TurnPort } from "./services"
import type { SurfaceRenderer } from "./surface"
import type { Tool } from "./tools"
import type { WatchPort } from "./watch"

/**
 * A plugin is a folder with a `plugin.json` manifest and one module that returns
 * its registrations (§2). The manifest names the plugin, its version and the app
 * version it needs; the host refuses a plugin whose requirement it does not meet.
 */
export const PluginManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  appVersion: z.string().min(1),
  /** The one prebuilt browser ES module the client loads with `import()` (§6). */
  view: z.string().min(1).optional(),
})
export type PluginManifest = z.infer<typeof PluginManifestSchema>

/** Every kind a plugin may register, in the order §2 lists them. */
export const PLUGIN_REGISTRATION_KINDS = [
  "drivers",
  "tools",
  "capabilities",
  "ducks",
  "renderers",
  "tabTypes",
  "triggers",
  "promptSections",
  "saveTargets",
  "marketSources",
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
  /**
   * Duck specs the plugin ships. The host seeds each as a `duck-spec` document
   * with `origin: "system"`, keyed by the spec id, and does not duplicate it when
   * the plugin is loaded again (§2, §3).
   */
  ducks?: DuckSpec[]
  renderers?: Renderer[]
  tabTypes?: TabType[]
  triggers?: TriggerKind[]
  promptSections?: PromptSection[]
  saveTargets?: SaveTarget[]
  marketSources?: MarketSource[]
  hooks?: HookSubscription[]
  tasks?: TaskDefinition[]
}

/** The plugin itself: identity plus its registrations as data (§2). */
export interface Plugin extends PluginManifest {
  registers?: PluginRegistrations
}

/** The core half of a catalog type: its prompt, its schema check and its patch path (§6). */
export interface Renderer {
  /** The renderer id, such as `render-json-render`. */
  id: string
  /** The canvas renderer this core half serves. */
  renderer: SurfaceRenderer
  /** The catalog components it can draw. */
  components: CatalogComponentName[]
  /**
   * The structure a canvas holds, as a duck writes it: `canvas_create`'s
   * `structure` is validated with this schema (§5, §6).
   */
  structure: z.ZodTypeAny
  /**
   * One edit in this library's own language: `canvas_patch`'s `patch` is
   * validated with this schema (§5, §6).
   */
  patchInput: z.ZodTypeAny
  /** The prompt text that tells a duck what this renderer draws. */
  prompt(): string
  /** Validation errors, empty when the body is valid. */
  validate(body: unknown): string[]
  /** Applies one patch to a body and returns the body (§6). */
  patch(body: unknown, patch: unknown): unknown
  /** Every element id in a body, so an action can name one. */
  elementIds(body: unknown): string[]
}

/** What a tab may show, and optionally which renderer draws it (§6). */
export interface TabType {
  id: string
  title: string
  renderer?: SurfaceRenderer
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
  /** Arms the task and returns the function that disarms it. */
  start(services: CoreServices): () => void
}

/** Serves a plugin's own files, published pages and market previews (§6, §9). */
export interface PageServer {
  /** One file from a plugin folder, as a URL the client can load. */
  file(pluginId: string, path: string): string
  /** One published page version, as a URL the client can frame (§6). */
  page(roomId: string, surfaceId: string, version: number): string
  /**
   * Publishes one version's page folder: the files are written under
   * `<pubDir>/<surfaceId>/v<version>` and `page` then serves them (§6). A
   * renderer that draws a page rather than a mounted body calls this when its
   * version is promoted, and a `page.json` among the files names the origins
   * the page may reach or frame.
   */
  publish(surfaceId: string, version: number, files: Readonly<Record<string, string>>): void
}

/** What the host hands a plugin, and nothing else (§2). */
export interface CoreServices {
  /** The registrations the host resolved, addressed by the plugin that owns them. */
  ids: {
    drivers: string[]
    tools: string[]
    capabilities: string[]
    /** The `duck-spec` ids the plugin ships and the host seeded (§2, §3). */
    ducks: string[]
    renderers: string[]
    tabTypes: string[]
    triggers: string[]
    promptSections: string[]
    saveTargets: string[]
    marketSources: string[]
    hooks: string[]
    tasks: string[]
  }
  engine: Engine
  /** The watch tables behind the watcher (§4, §12). */
  watch: WatchPort
  /** The roster and the chain rules behind `ask_duck` (§3, §5). */
  ducks: DuckPort
  /** Admits a duck's turn for a driver, and reads back what it wrote (§3, §5). */
  turns: TurnPort
  /** The version store behind a canvas, so a capability owns no table (§6). */
  surfaces: SurfacePort
  pages: PageServer
  /**
   * Unregisters what this plugin registered, idempotently: the plugin calls it
   * itself on teardown, and the host calls the same path when the plugin is
   * replaced or uninstalled, so a second call must do nothing (§2).
   */
  unload: () => void
}

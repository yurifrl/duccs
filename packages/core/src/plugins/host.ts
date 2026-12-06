import { statSync } from "node:fs"
import { pathToFileURL } from "node:url"

import {
  type CoreServices,
  type HookSubscription,
  type PluginManifest,
  type PluginRegistrations,
} from "@duck/contracts"

import { isHookName, type HookBus } from "../hooks/bus"
import { describeError, type Logger } from "../log"
import {
  DEFAULT_MODULE_FILES,
  findPluginModule,
  listPluginFolders,
  readPluginManifest,
} from "./discover"
import { satisfiesBuildVersion } from "./manifest"
import {
  checkRegistrations,
  commitTables,
  createTableSet,
  dropTables,
  emptyIds,
  type RegistrationIds,
  type RegistrationTables,
} from "./registrations"

/**
 * The plugin host (§2). A plugin is a folder with a `plugin.json` and one module
 * that returns its registrations; the host discovers folders, checks the
 * manifest against this build, calls the module, and holds what it registered.
 *
 * A plugin loads whole or not at all: its registrations are checked against the
 * host and against each other first, and only then committed. Every refusal is a
 * line in the load report, never a silence. Installed folders are read before
 * bundled ones, so an installed copy of a bundled plugin wins, and a broken
 * install falls back to the bundled plugin instead of leaving the id empty.
 */

export type PluginOrigin = "bundled" | "installed"

/** Where a plugin stopped: its manifest, its module, or its registrations. */
export type LoadStage = "manifest" | "module" | "registrations"

export interface LoadedPlugin {
  id: string
  manifest: PluginManifest
  /** The folder the module was read from. */
  dir: string
  origin: PluginOrigin
  /** What it registered, by id; the plugin's own list to unregister. */
  registers: RegistrationIds
  /** Removes everything the plugin registered; safe to call twice. */
  unload(): void
}

export interface PluginFailure {
  dir: string
  origin: PluginOrigin
  /** Known once the manifest parsed. */
  pluginId?: string
  stage: LoadStage
  reason: string
}

export interface LoadReport {
  plugins: LoadedPlugin[]
  failures: PluginFailure[]
}

export interface PluginHostOptions {
  log: Logger
  bus: HookBus
  /** The build's version; the host refuses a plugin that needs another one. */
  appVersion: string
  /** What a plugin is handed, before the host adds `ids` and `unload`. */
  services: Omit<CoreServices, "ids" | "unload">
  /** The repo's `plugins/` folders, read last. */
  bundledDir?: string
  /** The project's `.rubber-duck/plugins/` folders, read first. */
  installedDir?: string
  /** A plugin's module, relative to its folder, in the order tried. */
  moduleFiles?: string[]
  /**
   * The table set the host fills. The core builds it first, so it reads what a
   * plugin registers through the very objects that load mutates (§2).
   */
  tables?: RegistrationTables
}

export interface PluginHost {
  /** Reads both folders and replaces the report; call again after an install. */
  load(): Promise<LoadReport>
  report(): LoadReport
  plugins(): LoadedPlugin[]
  /** The live registration tables; callers read them. */
  registrations(): RegistrationTables
  ids(): RegistrationIds
  /**
   * What a tool is handed: the services of the plugin that registered it, so a
   * tool sees the ids its own plugin was granted and unloads with it (§2, §5).
   */
  servicesFor(toolName: string): CoreServices | undefined
  unloadAll(): void
}

/** The module a plugin folder carries: one function that returns its registrations. */
type PluginModule = {
  default?: (services: CoreServices) => PluginRegistrations | Promise<PluginRegistrations>
}

export function createPluginHost(options: PluginHostOptions): PluginHost {
  const { log, bus } = options
  const moduleFiles = options.moduleFiles ?? DEFAULT_MODULE_FILES
  const tables = options.tables ?? createTableSet()
  /** The services each registered tool runs with, by tool name (§5). */
  const toolServices = new Map<string, CoreServices>()
  const loadedPlugins: LoadedPlugin[] = []
  let report: LoadReport = { plugins: [], failures: [] }

  function ids(): RegistrationIds {
    return { ...tableIds(), hooks: bus.entries().map((entry) => entry.hook) }
  }

  function tableIds(): Omit<RegistrationIds, "hooks"> {
    return {
      drivers: Object.keys(tables.drivers),
      tools: Object.keys(tables.tools),
      capabilities: Object.keys(tables.capabilities),
      ducks: Object.keys(tables.ducks),
      renderers: Object.keys(tables.renderers),
      tabTypes: Object.keys(tables.tabTypes),
      triggers: Object.keys(tables.triggers),
      promptSections: Object.keys(tables.promptSections),
      saveTargets: Object.keys(tables.saveTargets),
      marketSources: Object.keys(tables.marketSources),
      tasks: Object.keys(tables.tasks),
    }
  }

  /** Removes one plugin from every table; the id lists are the plugin's own. */
  function makeUnload(
    pluginId: string,
    registers: RegistrationIds,
    armed: (() => void)[],
  ): () => void {
    let live = true
    return () => {
      if (!live) return
      live = false
      // Tasks first: a task still running would write through tables that are gone (§2, §5).
      for (const disarm of armed.splice(0)) {
        try {
          disarm()
        } catch (error) {
          log.error("plugins", "a task did not disarm", { id: pluginId, error: describeError(error) })
        }
      }
      dropTables(tables, registers)
      for (const name of registers.tools) toolServices.delete(name)
      bus.unregister(pluginId)
      const index = loadedPlugins.findIndex((plugin) => plugin.id === pluginId)
      if (index !== -1) loadedPlugins.splice(index, 1)
    }
  }

  async function loadFolder(dir: string, origin: PluginOrigin): Promise<PluginFailure | undefined> {
    let manifest: PluginManifest
    try {
      manifest = readPluginManifest(dir)
    } catch (error) {
      return { dir, origin, stage: "manifest", reason: describeError(error) }
    }

    const pluginId = manifest.id
    if (loadedPlugins.some((plugin) => plugin.id === pluginId)) {
      log.info("plugins", "a plugin with this id already loaded; this folder is skipped", {
        id: pluginId,
        dir,
      })
      return undefined
    }
    if (!satisfiesBuildVersion(options.appVersion, manifest.appVersion)) {
      return {
        dir,
        origin,
        pluginId,
        stage: "manifest",
        reason: `needs app ${manifest.appVersion}, this build is ${options.appVersion}`,
      }
    }

    const moduleFile = findPluginModule(dir, moduleFiles)
    if (!moduleFile) {
      return {
        dir,
        origin,
        pluginId,
        stage: "module",
        reason: `no module at ${moduleFiles.join(", ")}`,
      }
    }

    const registers = emptyIds()
    let unload: () => void = () => {}
    let registrations: PluginRegistrations
    let services: CoreServices
    try {
      // Loading from a runtime registry: the folder is data, not a build-time
      // specifier. The mtime keeps a reinstalled plugin out of the module cache.
      const href = `${pathToFileURL(moduleFile).href}?v=${statSync(moduleFile).mtimeMs}`
      const module = (await import(href)) as PluginModule
      if (typeof module.default !== "function") {
        return {
          dir,
          origin,
          pluginId,
          stage: "module",
          reason: "the module has no default export function",
        }
      }
      services = { ...options.services, ids: ids(), unload: () => unload() }
      registrations = await module.default(services)
    } catch (error) {
      return { dir, origin, pluginId, stage: "module", reason: describeError(error) }
    }

    const refusal = checkRegistrations(registrations, tables)
    if (refusal) return { dir, origin, pluginId, stage: "registrations", reason: refusal }

    // Past the checks the plugin loads whole: commit its tables, then its hooks, then arm its tasks.
    const armed: (() => void)[] = []
    unload = makeUnload(pluginId, registers, armed)
    commitTables(registrations, tables, registers)
    for (const subscription of (registrations.hooks ?? []) as HookSubscription[]) {
      if (!isHookName(subscription.hook)) continue
      bus.register(subscription, pluginId)
      registers.hooks.push(subscription.hook)
    }
    for (const name of registers.tools) toolServices.set(name, services)
    for (const task of registrations.tasks ?? []) {
      try {
        armed.push(task.start(services))
      } catch (error) {
        log.error("plugins", `task "${task.id}" did not start`, {
          id: pluginId,
          error: describeError(error),
        })
      }
    }

    log.info("plugins", "plugin loaded", { id: pluginId, origin, dir })
    loadedPlugins.push({ id: pluginId, manifest, dir, origin, registers, unload })
    return undefined
  }

  return {
    async load() {
      for (const plugin of [...loadedPlugins]) plugin.unload()
      const failures: PluginFailure[] = []
      const scan = async (root: string | undefined, origin: PluginOrigin) => {
        for (const dir of listPluginFolders(root)) {
          const failure = await loadFolder(dir, origin)
          if (!failure) continue
          failures.push(failure)
          log.error("plugins", "plugin refused", { ...failure })
        }
      }
      await scan(options.installedDir, "installed")
      await scan(options.bundledDir, "bundled")
      report = { plugins: loadedPlugins.slice(), failures }
      return report
    },

    report: () => report,
    plugins: () => loadedPlugins.slice(),
    registrations: () => tables,
    ids,
    servicesFor: (toolName) => toolServices.get(toolName),
    unloadAll() {
      for (const plugin of [...loadedPlugins]) plugin.unload()
      report = { plugins: [], failures: [] }
    },
  }
}

export type { RegistrationIds, RegistrationTables } from "./registrations"

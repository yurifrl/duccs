import { statSync } from "node:fs"
import { pathToFileURL } from "node:url"

import {
  CORE_COMMAND_NAMES,
  type Commands,
  type BrowserSender,
  type CoreServices,
  type HookSubscription,
  type PluginLoadReport,
  type PluginManifest,
  type PluginPort,
  type PluginRegistrations,
  type StatePort,
} from "@duck/contracts"

import { type HookBus, isHookName } from "../hooks/bus"
import { describeError, type Logger, scopedLog } from "../log"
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
 *
 * A plugin also answers the wire commands its own part of the app names, and
 * loads or removes another plugin through `plugins` — so an install takes effect
 * without a restart (§2, §9, §11).
 */

export type PluginOrigin = "bundled" | "installed"

/** Where a plugin stopped: its manifest, its module, or its registrations. */
export type LoadStage = "manifest" | "module" | "registrations"

export interface LoadedPlugin {
  readonly generation: number
  id: string
  manifest: PluginManifest
  /** The folder the module was read from. */
  dir: string
  origin: PluginOrigin
  /** What it registered, by id; the plugin's own list to unregister. */
  registers: RegistrationIds
  /** The commands it claimed, so its unload leaves no handler behind (§11). */
  commands: string[]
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

/** A built-in arrives at the same registration gate as a discovered plugin. */
export interface BundledPlugin {
  manifest: PluginManifest
  register: NonNullable<PluginModule["default"]>
}

export interface PluginHostOptions {
  /** A sealed build supplies registrations directly and disables folder loading. */
  bundled?: readonly BundledPlugin[]
  onRegistrationsChanged?: () => void
  /** One-shot commands load registrations without arming long-lived plugin tasks. */
  runTasks?: boolean
  log: Logger
  bus: HookBus
  /** The build's version; the host refuses a plugin that needs another one. */
  appVersion: string
  /** What a plugin is handed, before the host adds the parts it scopes per plugin. */
  services: Omit<CoreServices, "ids" | "unload" | "commands" | "state" | "log" | "plugins">
  /**
   * Claims one wire command for a plugin and answers its release: a core
   * command name is refused, and so is a name another plugin already claimed,
   * so a command never has two sources of truth (§11).
   */
  registrar: Commands<() => void>
  /** A plugin's own key-value store, scoped to its id by the core (§2, §5). */
  stateFor(owner: string): StatePort
  /** The repo's `plugins/` folders, read last. */
  bundledDir?: string
  /** The data folder's `plugins/`, read first. */
  installedDir?: string
  /** A plugin's module, relative to its folder, in the order tried. */
  moduleFiles?: readonly string[]
  /**
   * The table set the host fills. The core builds it first, so it reads what a
   * plugin registers through the very objects that load mutates (§2).
   */
  tables?: RegistrationTables
}

export interface PluginHost {
  readonly generation: number
  /** Reads both folders and replaces the report; call again after an install. */
  load(): Promise<LoadReport>
  /** Loads one folder that is not in either scan root, as an install does (§2, §9). */
  loadFolder(dir: string): Promise<PluginLoadReport>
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
  /** The loader, as a plugin reaches it (§2, §9). */
  port(): PluginPort
  unloadAll(): void
}

/** The module a plugin folder carries: one function that returns its registrations. */
type PluginModule = {
  default?: (services: CoreServices) => PluginRegistrations | Promise<PluginRegistrations>
}

const CORE_COMMANDS: readonly string[] = CORE_COMMAND_NAMES

export function createPluginHost(options: PluginHostOptions): PluginHost {
  const { log, bus } = options
  const moduleFiles = options.moduleFiles ?? DEFAULT_MODULE_FILES
  const tables = options.tables ?? createTableSet()
  /** The services each registered tool runs with, by tool name (§5). */
  const toolServices = new Map<string, CoreServices>()
  /** Which plugin claimed which command, so a release names its owner (§11). */
  const claimed = new Map<string, string>()
  const loadedPlugins: LoadedPlugin[] = []
  let generation = 0
  let report: LoadReport = { plugins: [], failures: [] }

  function ids(): RegistrationIds {
    return { ...tableIds(), hooks: bus.entries().map((entry) => entry.hook) }
  }

  function tableIds(): Omit<RegistrationIds, "hooks"> {
    return {
      drivers: Object.keys(tables.drivers),
      tools: Object.keys(tables.tools),
      capabilities: Object.keys(tables.capabilities),
      renderers: Object.keys(tables.renderers),
      tabTypes: Object.keys(tables.tabTypes),
      triggers: Object.keys(tables.triggers),
      promptSections: Object.keys(tables.promptSections),
      saveTargets: Object.keys(tables.saveTargets),
      marketSources: Object.keys(tables.marketSources),
      providers: Object.keys(tables.providers),
      tasks: Object.keys(tables.tasks),
    }
  }

  /** The commands port one plugin sees: every claim carries its owner (§11). */
  function commandsOf(owner: string, releases: (() => void)[]): Commands {
    const lifetime = new AbortController()
    releases.push(() => lifetime.abort())
    const senders = new WeakMap<BrowserSender, BrowserSender>()
    function scoped(source: BrowserSender): BrowserSender {
      const existing = senders.get(source)
      if (existing) return existing
      const signal = AbortSignal.any([source.signal, lifetime.signal])
      const sender: BrowserSender = {
        ...source,
        signal,
        send(event) {
          if (event.pluginId !== owner || signal.aborted) throw new Error("Inactive plugin sender")
          source.send(event)
        },
      }
      senders.set(source, sender)
      return sender
    }
    function claim(id: string, register: () => () => void) {
      if (CORE_COMMANDS.includes(id)) throw new Error(`"${id}" is the core's command`)
      const held = claimed.get(id)
      if (held !== undefined) throw new Error(`"${id}" is already answered by plugin "${held}"`)
      const release = register()
      claimed.set(id, owner)
      releases.push(() => {
        release()
        if (claimed.get(id) === owner) claimed.delete(id)
      })
    }
    return {
      define: (id, definition, handler) => claim(id, () =>
        options.registrar.define(id, definition, (input, context) => handler(input, {
          ...context,
          sender: context.sender && scoped(context.sender),
          signal: context.signal ? AbortSignal.any([context.signal, lifetime.signal]) : lifetime.signal,
        }))),
      register: (id, handler) => claim(id, () => options.registrar.register(id, handler)),
    }
  }

  /** Removes one plugin from every table; the id lists are the plugin's own. */
  function makeUnload(
    pluginId: string,
    registers: RegistrationIds,
    armed: (() => void)[],
    releases: (() => void)[],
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
          log.error("plugins", "a task did not disarm", {
            id: pluginId,
            error: describeError(error),
          })
        }
      }
      for (const release of releases.splice(0)) release()
      dropTables(tables, registers)
      for (const name of registers.tools) toolServices.delete(name)
      bus.unregister(pluginId)
      const index = loadedPlugins.findIndex((plugin) => plugin.id === pluginId)
      if (index !== -1) {
        loadedPlugins.splice(index, 1)
        generation++
        options.onRegistrationsChanged?.()
      }
    }
  }

  /** Finds a folder in the bundled root, so `plugins.load` may name a bundled plugin (§2). */
  function bundledFolder(id: string): string | undefined {
    if (options.bundled || options.bundledDir === undefined) return undefined
    return listPluginFolders(options.bundledDir).find((dir) => {
      try {
        return readPluginManifest(dir).id === id
      } catch {
        return false
      }
    })
  }

  async function loadFolder(
    dir: string,
    origin: PluginOrigin,
  ): Promise<{ failure?: PluginFailure; plugin?: LoadedPlugin }> {
    if (options.bundled) {
      return { failure: { dir, origin, stage: "manifest", reason: "This host does not load plugins from disk." } }
    }
    let manifest: PluginManifest
    try {
      manifest = readPluginManifest(dir)
    } catch (error) {
      return { failure: { dir, origin, stage: "manifest", reason: describeError(error) } }
    }

    return activate(manifest, dir, origin, async () => {
      const file = findPluginModule(dir, moduleFiles)
      if (!file) throw new Error(`no module at ${moduleFiles.join(", ")}`)
      // A reinstalled module gets a fresh URL even if the folder name was reused.
      const href = `${pathToFileURL(file).href}?v=${statSync(file).mtimeMs}`
      return ((await import(href)) as PluginModule).default
    })
  }

  async function activate(
    manifest: PluginManifest,
    dir: string,
    origin: PluginOrigin,
    load: () => Promise<PluginModule["default"]>,
  ): Promise<{ failure?: PluginFailure; plugin?: LoadedPlugin }> {
    const pluginId = manifest.id
    if (loadedPlugins.some((plugin) => plugin.id === pluginId)) {
      log.info("plugins", "a plugin with this id already loaded; this folder is skipped", {
        id: pluginId,
        dir,
      })
      return {}
    }
    if (!satisfiesBuildVersion(options.appVersion, manifest.appVersion)) {
      return {
        failure: {
          dir,
          origin,
          pluginId,
          stage: "manifest",
          reason: `needs app ${manifest.appVersion}, this build is ${options.appVersion}`,
        },
      }
    }

    const registers = emptyIds()
    const releases: (() => void)[] = []
    let unload: () => void = () => {}
    let registrations: PluginRegistrations
    let services: CoreServices
    try {
      const register = await load()
      if (typeof register !== "function") {
        return {
          failure: {
            dir,
            origin,
            pluginId,
            stage: "module",
            reason: "the module has no default export function",
          },
        }
      }
      const { messageContext, access } = options.services
      function own(release: () => void) {
        releases.push(release)
        return release
      }
      services = {
        ...options.services,
        ...(access && {
          access: { ...access, subscribe: (listener) => own(access.subscribe(listener)) },
        }),
        ...(messageContext && {
          messageContext: {
            ...messageContext,
            register: (provider) => own(messageContext.register(provider)),
          },
        }),
        ids: ids(),
        commands: commandsOf(pluginId, releases),
        log: scopedLog(log, pluginId),
        state: options.stateFor(pluginId),
        plugins: pluginsPort(),
        unload: () => unload(),
      }
      registrations = await register(services)
    } catch (error) {
      // A plugin that claimed commands and then threw leaves nothing behind (§2).
      for (const release of releases.splice(0)) release()
      return { failure: { dir, origin, pluginId, stage: "module", reason: describeError(error) } }
    }

    const refusal = checkRegistrations(registrations, tables, manifest.view)
    if (refusal) {
      for (const release of releases.splice(0)) release()
      return { failure: { dir, origin, pluginId, stage: "registrations", reason: refusal } }
    }

    // Past the checks the plugin loads whole: commit its tables, then its hooks, then arm its tasks.
    const armed: (() => void)[] = []
    unload = makeUnload(pluginId, registers, armed, releases)
    commitTables(registrations, tables, registers)
    for (const subscription of (registrations.hooks ?? []) as HookSubscription[]) {
      if (!isHookName(subscription.hook)) continue
      bus.register(subscription, pluginId)
      registers.hooks.push(subscription.hook)
    }
    for (const name of registers.tools) toolServices.set(name, services)
    for (const task of options.runTasks === false ? [] : registrations.tasks ?? []) {
      try {
        armed.push(task.start(services, services.state))
      } catch (error) {
        log.error("plugins", `task "${task.id}" did not start`, {
          id: pluginId,
          error: describeError(error),
        })
      }
    }

    const plugin: LoadedPlugin = {
      generation: ++generation,
      id: pluginId,
      manifest,
      dir,
      origin,
      registers,
      commands: [...claimed.entries()]
        .filter(([, owner]) => owner === pluginId)
        .map(([name]) => name),
      unload,
    }
    log.info("plugins", "plugin loaded", { id: pluginId, origin, dir })
    loadedPlugins.push(plugin)
    options.onRegistrationsChanged?.()
    return { plugin }
  }

  /** One loaded plugin as the wire's load report carries it (§2, §9). */
  function reportOf(plugin: LoadedPlugin): PluginLoadReport {
    return {
      ok: true,
      plugin: {
        id: plugin.id,
        dir: plugin.dir,
        origin: plugin.origin,
        registers: {
          drivers: plugin.registers.drivers,
          tools: plugin.registers.tools,
          capabilities: plugin.registers.capabilities,
          renderers: plugin.registers.renderers,
          tabTypes: plugin.registers.tabTypes,
          triggers: plugin.registers.triggers,
          promptSections: plugin.registers.promptSections,
          saveTargets: plugin.registers.saveTargets,
          marketSources: plugin.registers.marketSources,
          providers: plugin.registers.providers,
          hooks: plugin.registers.hooks,
          tasks: plugin.registers.tasks,
        },
      },
    }
  }

  function failureReport(failure: PluginFailure): PluginLoadReport {
    return {
      ok: false,
      failure: {
        dir: failure.dir,
        origin: failure.origin,
        ...(failure.pluginId === undefined ? {} : { id: failure.pluginId }),
        stage: failure.stage,
        reason: failure.reason,
      },
    }
  }

  let port: PluginPort | undefined

  /** The loader a plugin sees, built once so every plugin holds the same one (§2, §9). */
  function pluginsPort(): PluginPort {
    port ??= {
      async load(dir) {
        const loaded = await loadFolder(dir, "installed")
        if (loaded.failure !== undefined) return failureReport(loaded.failure)
        if (loaded.plugin !== undefined) {
          report = { plugins: loadedPlugins.slice(), failures: report.failures }
          return reportOf(loaded.plugin)
        }
        const held = loadedPlugins.find((plugin) => plugin.dir === dir)
        if (held !== undefined) return reportOf(held)
        return failureReport({
          dir,
          origin: "installed",
          stage: "manifest",
          reason: "the folder names a plugin this core already loaded",
        })
      },

      async unload(id) {
        const plugin = loadedPlugins.find((candidate) => candidate.id === id)
        if (plugin === undefined) return
        plugin.unload()
        report = { plugins: loadedPlugins.slice(), failures: report.failures }
        const bundled = bundledFolder(id)
        if (bundled !== undefined) await loadFolder(bundled, "bundled")
      },

      async list() {
        return [...loadedPlugins.map(reportOf), ...report.failures.map(failureReport)]
      },
    }
    return port
  }

  return {
    get generation() { return generation },
    async load() {
      for (const plugin of [...loadedPlugins]) plugin.unload()
      const failures: PluginFailure[] = []
      // Registration order matters. Later capabilities can depend on the earlier registries.
      const refused = (failure?: PluginFailure) => {
        if (!failure) return
        failures.push(failure)
        log.error("plugins", "plugin refused", { ...failure })
      }
      if (options.bundled) {
        for (const { manifest, register } of options.bundled) {
          refused((await activate(manifest, manifest.id, "bundled", async () => register)).failure)
        }
      } else {
        const scan = async (root: string | undefined, origin: PluginOrigin) => {
          for (const dir of listPluginFolders(root)) refused((await loadFolder(dir, origin)).failure)
        }
        await scan(options.installedDir, "installed")
        await scan(options.bundledDir, "bundled")
      }
      report = { plugins: loadedPlugins.slice(), failures }
      return report
    },

    async loadFolder(dir) {
      const loaded = await loadFolder(dir, "installed")
      if (loaded.failure !== undefined) return failureReport(loaded.failure)
      if (loaded.plugin !== undefined) {
        report = { plugins: loadedPlugins.slice(), failures: report.failures }
        return reportOf(loaded.plugin)
      }
      const held = loadedPlugins.find((plugin) => plugin.dir === dir)
      if (held !== undefined) return reportOf(held)
      return failureReport({
        dir,
        origin: "installed",
        stage: "manifest",
        reason: "the folder names a plugin this core already loaded",
      })
    },

    report: () => report,
    plugins: () => loadedPlugins.slice(),
    registrations: () => tables,
    ids,
    servicesFor: (toolName) => toolServices.get(toolName),
    port: pluginsPort,
    unloadAll() {
      for (const plugin of [...loadedPlugins]) plugin.unload()
      report = { plugins: [], failures: [] }
    },
  }
}

export type { RegistrationIds, RegistrationTables } from "./registrations"

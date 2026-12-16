import { randomUUID } from "node:crypto"
import { homedir } from "node:os"
import {
  type ChangeCursor,
  COMMAND_NAMES,
  type CommandName,
  type CommandPayloads,
  type CommandReplies,
  type CoreServices,
  DOCUMENT_KINDS,
  type DocumentEnvelope,
  type DocumentWrite,
  type DuckSpec,
  type Engine,
  type EngineStorage,
  isEnabled,
  MAX_PARALLEL_TURNS_PER_ROOM,
  type PageServer,
  type PluginCommandName,
  type PluginViewRef,
  type ProjectPaths,
  type ProviderSource,
  REACTION_RECORD_TTL_DAYS,
  type RegisteredCapability,
  type RegisteredTabType,
  type Room,
  type SecretStore,
  type Settings,
  stepsOf,
  type SurfacePort,
  tabNameOf,
  type WakeEvent,
  type WakeRequest,
  YOU_AUTHOR,
} from "@duck/contracts"
import { type WatchRules, watchRules } from "@duck/contracts/watch-paths"
import { z } from "zod"

import {
  type CommandHandler,
  type CommandTable,
  CommandRefusedError,
  CommandUnavailableError,
  createCommandTable,
} from "./client/commands"
import { type ClientHub, createClientHub, type SnapshotPayload } from "./client/connection"
import { inRoom } from "./client/scope"
import { createTurnClock, type TurnClock } from "./ducks/clock"
import { type ChangeContext, turnInput } from "./ducks/input"

import { messageText, partText } from "./ducks/parts"
import { createDuckPorts } from "./ducks/ports"
import { createTurnQueue } from "./ducks/queue"
import { type DuckRegistry, openDuckRegistry } from "./ducks/registry"
import {
  conversationFor,
  type DuckCatalog,
  grantOf,
  grantsFor,
  mountsFor,
  parseConversation,
  resolveDuck,
  toolsOf,
} from "./ducks/resolve"
import { type RoutedWake, routeEvent, routeSpoken, routeWakes } from "./ducks/router"
import { createDuckSession, type DuckSession } from "./ducks/session"
import { createToolPipeline } from "./ducks/tool-pipeline"
import { createWaitTable } from "./engine/waits"
import { readWatchedFile, writeWatchedFile } from "./files"
import { createHookBus, type HookBus } from "./hooks/bus"
import { createLogger, describeError, type Logger } from "./log"
import { createPluginHost, type LoadReport, type PluginHost } from "./plugins/host"
import {
  checkRegistrations,
  commitTables,
  createTableSet,
  emptyIds,
  type RegistrationTables,
} from "./plugins/registrations"
import { fillSummaries, openRoomLog, type RoomLog } from "./rooms/log"
import { openReactionStore, type ReactionStore } from "./rooms/reactions"
import { openRoomStore, type RoomStore } from "./rooms/rooms"
import {
  ownDefinitionFolder,
  readSettingsFile,
  writeSettingsFile,
} from "@duck/contracts/settings-file"

import { openMarket } from "./market/dispatch"
import { openProviders } from "./providers/dispatch"
import { openSurfaceStore } from "./rooms/surfaces"
import { openWatchStore, type WatchStore } from "./rooms/watch"
import { type DocumentStore, openDocumentStore } from "./storage/documents"
import { acquireLock, type StorageLock, StorageLockError } from "./storage/lock"
import { migrate } from "./storage/migrations"
import { ensurePaths } from "./storage/paths"

/** A capability's own config as the wire carries it: JSON Schema, so the sheet builds a form (§3, §11). */
function configSchemaOf(schema: z.ZodTypeAny): Record<string, unknown> {
  return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>
}

/** Recursively scans source for `id` string properties (§6). */
function extractElementIds(source: unknown): string[] {
  const ids: string[] = []
  function walk(value: unknown): void {
    if (value === null || value === undefined || typeof value !== "object") return
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
    } else {
      for (const val of Object.values(value)) {
        walk(val)
      }
      if (
        "id" in (value as Record<string, unknown>) &&
        typeof (value as Record<string, unknown>).id === "string"
      ) {
        ids.push((value as Record<string, unknown>).id as string)
      }
    }
  }
  walk(source)
  return ids
}

/**
 * The core (§1, §2): the seven parts the app is made of, assembled from what the
 * composition root hands it. It opens no file, builds no engine and reads no
 * environment — the database arrives as the engine's `HostDatabase`, so the one
 * writer keeps every table in one file and one transaction (§5, §12).
 */

/** How many recent messages a room digest quotes (§3, §4). */
const DIGEST_MESSAGES = 20

export interface CoreOptions {
  /** The one database, as the composition root opened it (§5, §12). */
  storage: EngineStorage
  engine: Engine
  paths: ProjectPaths
  /** The token the client sends back in its `auth` frame (§11). */
  token: string
  pages: PageServer
  /** The build's version; the plugin host refuses a plugin that needs another (§2). */
  appVersion: string
  /** Where a provider's key is kept, outside the settings document (§11). */
  secrets: SecretStore
  settings?: Settings
  /**
   * The sources the composition root builds itself, before any plugin loads (§2, §3): the engine's
   * own model catalog is one. A plugin may not take the same source id.
   */
  providers?: readonly ProviderSource[]
  /** Where installed plugins live; `<data>/plugins` by default (§2). */
  installedPluginsDir?: string
  /** The repo's own `plugins/` folder, when the caller has one (§2). */
  bundledPluginsDir?: string
  /** A plugin's module, relative to its folder, in the order tried (§2). */
  pluginModuleFiles?: readonly string[]
  /** How long one hook handler may run, in ms; `HOOK_DEADLINE_MS` by default (§2). */
  hookDeadlineMs?: number
  /** How many database copies to keep; the schema module's default when unset (§12). */
  keepBackups?: number
  log?: Logger
  now?: () => number
}

export interface Core {
  readonly paths: ProjectPaths
  readonly engine: Engine
  readonly log: Logger
  readonly documents: DocumentStore
  readonly rooms: RoomStore
  readonly roomLog: RoomLog
  readonly surfaces: SurfacePort
  readonly watch: WatchStore
  readonly registry: DuckRegistry
  readonly session: DuckSession
  /** What each change made the ducks do, kept 30 days for the room's config page (§8). */
  readonly reactions: ReactionStore
  readonly hooks: HookBus
  readonly plugins: PluginHost
  readonly clients: ClientHub
  readonly commands: CommandTable
  /** What the host hands a plugin, before it adds `ids`, `unload` and the parts it scopes (§2). */
  readonly services: Omit<CoreServices, "ids" | "unload" | "log">
  /** Fires one event: routes it, runs the ducks it wakes, and follows their wakes (§4). */
  wake(event: WakeEvent, requested?: readonly WakeRequest[]): Promise<void>
  /** Answers a parked call by its conversation and call id (§5). */
  answer(conversationId: string, callId: string, value: unknown): Promise<boolean>
  /** Tells the plugins the window opened: the cursor it last saw and the time away (§2, §4). */
  opened(cursor: ChangeCursor, awayMs: number): Promise<void>
  /** Reads both plugin folders and seeds the ducks they register (§2, §3). */
  load(): Promise<LoadReport>
  /** Startup recovery on the engine, and the waits whose deadline passed (§5). */
  resume(): Promise<void>
  close(): void
}

/**
 * Puts the provider sources the composition root builds into the host's own table before any plugin
 * loads (§2, §3): the checks a plugin's registrations pass, so a duplicate id is refused the same way
 * and one table answers every provider question. The ids are nobody's to drop, so they go unrecorded.
 */
function seedProviders(tables: RegistrationTables, sources: readonly ProviderSource[]): void {
  if (sources.length === 0) return
  const registrations = { providers: [...sources] }
  const refused = checkRegistrations(registrations, tables)
  if (refused !== undefined) {
    throw new Error(`a provider source the app registers was refused: ${refused}`)
  }
  commitTables(registrations, tables, emptyIds())
}

export async function createCore(options: CoreOptions): Promise<Core> {
  const { engine, paths } = options
  const host = options.storage.host
  const now = options.now ?? Date.now
  const log = options.log ?? createLogger()
  // The lock file lives in the data folder, so the layout must exist first.
  ensurePaths(paths)
  let lock: StorageLock
  try {
    lock = acquireLock(paths.lock, paths.dataDir)
  } catch (error) {
    if (error instanceof StorageLockError) {
      log.error("core", "another core holds this data folder", { file: error.file })
    }
    throw error
  }

  try {
    return await assemble(lock)
  } catch (error) {
    lock.release()
    throw error
  }

  async function assemble(held: StorageLock): Promise<Core> {
    await migrate({
      host,
      file: paths.database,
      log,
      ...(options.keepBackups === undefined ? {} : { keepBackups: options.keepBackups }),
    })

    const documents = openDocumentStore({ engine, log })
    // An index written before the summary existed gets one as the core opens, so the first
    // snapshot's sidebar is whole (§12).
    await fillSummaries(documents)
    const rooms = openRoomStore({ documents, now })
    const roomLog = openRoomLog({
      documents,
      now,
      tabIds: async (roomId) => (await rooms.tabs(roomId)).map((tab) => tab.id),
    })
    const surfaces = openSurfaceStore({
      documents,
      host,
      tabName: (duckId, type) => tabTitle(duckId, type),
    })
    const registry = openDuckRegistry({ documents })

    const hooks = createHookBus({
      log,
      ...(options.hookDeadlineMs === undefined ? {} : { deadlineMs: options.hookDeadlineMs }),
    })
    const waits = createWaitTable()
    const queue = createTurnQueue({ roomLimit: MAX_PARALLEL_TURNS_PER_ROOM })
    const clock: TurnClock = createTurnClock()
    const reactions = openReactionStore({ host, now })
    const tables: RegistrationTables = createTableSet()
    seedProviders(tables, options.providers ?? [])

    // The sources the composition root builds go in before any plugin loads, so a turn resolves
    // against them from the first one, through the same checks a plugin's rows pass (§2, §3).
    const providers = openProviders({
      sources: () => Object.values(tables.providers),
      report: (sourceId, error) =>
        log.warn("providers", "a provider source could not answer", {
          id: sourceId,
          error: describeError(error),
        }),
      secrets: options.secrets,
    })
    const market = openMarket({
      sources: () => Object.values(tables.marketSources),
      report: (sourceId, error) =>
        log.warn("market", "a marketplace source could not list", { sourceId, error: String(error) }),
    })
    const catalog: DuckCatalog = {
      capabilities: tables.capabilities,
      drivers: tables.drivers,
      providers: tables.providers,
    }

    const pipeline = createToolPipeline({
      engine,
      hooks,
      log,
      waits,
      services: (toolName) => requireToolServices(toolName),
      tools: () => new Map(Object.entries(tables.tools)),
      owner: async (conversationId) => {
        const { roomId, duckId } = parseConversation(conversationId)
        const spec = await registry.get(duckId)
        if (spec === undefined) return undefined
        const grants = grantsFor(spec, catalog)
        return {
          spec,
          mounts: mountsFor(spec, { roomId, paths }),
          holds: new Set(toolsOf(grants).map((tool) => tool.name)),
          config: (toolName) => grantOf(grants, toolName)?.config,
        }
      },
      // A call that drafted a surface publishes it with the call's own result, so a
      // version never lands without the part that names it (§6 step 4).
      discards: (conversationId) => surfaces.discard(conversationId),
      promotes: (conversationId) => surfaces.promote(conversationId),
      write: async (writes) => {
        await documents.write(writes)
      },
      progress: (live) => {
        clock.mark(conversationFor(live.roomId, live.duckId), "partCommitted")
        clients.progress(live)
      },
    })

    const session = createDuckSession({
      engine,
      hooks,
      log,
      queue,
      pipeline,
      registry,
      documents,
      roomLog,
      catalog,
      waits,
      paths,
      clock,
      tabIds: async (roomId) => (await rooms.tabs(roomId)).map((tab) => tab.id),
      onTurn: (edge) => clients.turn(edge),
      ...(options.settings?.defaultModel === undefined
        ? {}
        : { defaultModel: options.settings.defaultModel }),
    })

    const ports = createDuckPorts({ engine, session, waits, log, registry, roster })

    const watch = openWatchStore({
      host,
      documents,
      roomLog,
      hooks,
      log,
      now,
      fanOut: (event, requests) => wake(event, requests),
      tabIds: async (roomId) => (await rooms.tabs(roomId)).map((tab) => tab.id),
      dataDir: paths.dataDir,
    })

    const commands = createCommandTable()

    const services: Omit<CoreServices, "ids" | "unload" | "log"> = {
      engine,
      pages: options.pages,
      watch,
      ducks: ports.ducks,
      turns: ports.turns,
      harness: ports.harness,
      surfaces,
      paths,
      renderers: { get: (id: string) => tables.renderers[id] },
      tabTypes: { get: (id: string) => tables.tabTypes[id] },
      save: {
        targets: () => Object.values(tables.saveTargets).map((t) => ({ id: t.id, name: t.name })),
        run: async () => {
          throw new CommandUnavailableError("save.run is not implemented")
        },
      },
      skills: {
        installed: async () => [],
        pathOf: async () => undefined,
        changed: () => {},
      },
      market: {
        sources: () => Object.values(tables.marketSources),
        resolve: async () => {
          throw new CommandUnavailableError("market sources are not loaded")
        },
        plugins: async () => [],
      },
      state: {
        get: async <T>(_key: string) => undefined as T | undefined,
        set: async (_key: string, _value: unknown) => {},
        delete: async (_key: string) => {},
        list: async <T>(_prefix: string) => [] as { key: string; value: T }[],
      },
      commands: {
        register: <K extends PluginCommandName>(
          name: K,
          handler: (payload: CommandPayloads[K]) => Promise<CommandReplies[K]> | CommandReplies[K],
        ) => {
          commands.on(
            name as unknown as CommandName,
            handler as unknown as CommandHandler<CommandName>,
          )
        },
      },
      plugins: {
        load: async (dir: string) => ({
          ok: false as const,
          failure: { dir, origin: "bundled" as const, stage: "manifest" as const, reason: "stub" },
        }),
        unload: async () => {},
        list: async () => [],
      },
    }

    const plugins = createPluginHost({
      log,
      bus: hooks,
      appVersion: options.appVersion,
      services,
      installedDir: options.installedPluginsDir ?? paths.plugins,
      ...(options.bundledPluginsDir === undefined ? {} : { bundledDir: options.bundledPluginsDir }),
      tables,
      claimCommand: (name, handler) =>
        commands.on(name as CommandName, handler as CommandHandler<CommandName>),
      stateFor: (owner) => {
        const store = new Map<string, unknown>()
        const pfx = `${owner}:`
        return {
          get: async <T>(key: string) => store.get(`${pfx}${key}`) as T | undefined,
          set: async (key, value) => {
            store.set(`${pfx}${key}`, value)
          },
          delete: async (key) => {
            store.delete(`${pfx}${key}`)
          },
          list: async <T>(prefix: string) => {
            const items: { key: string; value: T }[] = []
            for (const [k, v] of store) {
              if (k.startsWith(`${pfx}${prefix}`))
                items.push({ key: k.slice(pfx.length), value: v as T })
            }
            return items
          },
        }
      },
      ...(options.pluginModuleFiles === undefined
        ? {}
        : { moduleFiles: [...options.pluginModuleFiles] }),
    })
    const clients = createClientHub({
      token: options.token,
      log,
      commands,
      snapshot: snapshotOf,
    })
    documents.subscribe((changes) => clients.publish(changes))

    registerCommands()

    /** The services of the plugin that owns a tool; every registered tool has one (§5). */
    function requireToolServices(toolName: string): CoreServices {
      const owned = plugins.servicesFor(toolName)
      if (owned === undefined) throw new Error(`no plugin owns the tool "${toolName}"`)
      return owned
    }

    /** The roster of one room, each spec parsed from its live document (§3). */
    async function roster(roomId: string): Promise<DuckSpec[]> {
      const room = await rooms.get(roomId)
      if (room === undefined) return []
      const specs: DuckSpec[] = []
      for (const duckId of room.duckIds) {
        const spec = await registry.get(duckId)
        if (spec !== undefined) specs.push(spec)
      }
      return specs
    }

    /**
     * One causality (§4): route the event, then run each duck it wakes, following
     * the wakes its `duck.wake` hooks and its settled turn ask for, inside the
     * depth and fan-out bounds the router enforces.
     */
    async function wake(event: WakeEvent, requested: readonly WakeRequest[] = []): Promise<void> {
      const startedAt = now()
      const room = await rooms.get(event.roomId)
      if (room === undefined) {
        log.warn("core", "an event names a room that is gone", { roomId: event.roomId })
        return
      }
      const specs = await roster(event.roomId)
      const watchList = event.kind === "file" ? await watch.get(event.roomId) : undefined
      const routed = routeEvent({
        event,
        room,
        specs,
        fanOutPerSave: room.fanOutPerSave,
        ...(watchList === undefined ? {} : { watch: watchList }),
      })
      clock.mark(conversationFor(room.id, "*"), "event", startedAt)
      for (const target of routed) {
        clock.mark(conversationFor(room.id, target.duckId), "event", startedAt)
        clock.mark(conversationFor(room.id, target.duckId), "routed", now())
      }

      // The ducks one event wakes answer at the same time, each in its own conversation; the
      // queue lets the room run only so many at once. None of them reads what the others answer
      // to this event, so each gives its own view (§4).
      await together(routed.map((target) => fire(event, room, specs, [], target, startedAt)))
      await together(requested.map((request) => fire(event, room, specs, [], request, startedAt)))
    }

    /**
     * Waits for every wake to settle: one duck's failure stops no other. Each failure is logged,
     * and the first is the one the caller gets.
     */
    async function together(wakes: readonly Promise<void>[]): Promise<void> {
      const failures: unknown[] = []
      for (const wake of await Promise.allSettled(wakes)) {
        if (wake.status === "rejected") failures.push(wake.reason)
      }
      for (const failure of failures) {
        log.warn("ducks", "a wake failed", { error: failure instanceof Error ? failure.message : String(failure) })
      }
      if (failures.length > 0) throw failures[0]
    }

    async function fire(
      event: WakeEvent,
      room: Room,
      specs: readonly DuckSpec[],
      chain: readonly string[],
      target: RoutedWake | WakeRequest,
      startedAt: number,
    ): Promise<void> {
      const targets = "why" in target ? [target] : routeWakes([target], { room, specs, chain })
      for (const wakeTarget of targets) {
        const spec = specs.find((candidate) => candidate.id === wakeTarget.duckId)
        if (spec === undefined) continue
        const why = "why" in wakeTarget ? wakeTarget.why : "a hook asked for it"
        const watchList = event.kind === "file" ? await watch.get(room.id) : undefined
        // A hook that names its own text wins; otherwise the input builder says what happened.
        const injected = askedText(wakeTarget)
        const instruction =
          injected ??
          (await turnInput(spec, event, {
            ...(watchList === undefined ? {} : { watch: watchList }),
            ...(event.kind === "file" ? { change: await changeContext(room.id, event) } : {}),
            // A message is answered with the room's watched files in front of the duck (§4).
            ...(event.kind === "message" ? { files: (await watch.state(room.id)).files } : {}),
          }))
        const conversationId = conversationFor(room.id, spec.id)
        clock.start(conversationId, startedAt)
        const opted = await hooks.emit("duck.wake", { spec, event, input: instruction })
        if (opted.drop === true) {
          await reactions.record({
            roomId: room.id,
            ...(event.kind === "file" ? { changeId: event.change.id } : {}),
            duckId: spec.id,
            why,
            queue: queue.state(conversationId),
            hook: hookAnswer(opted),
            status: "dropped",
            tokens: 0,
            costUsd: 0,
            timings: clock.take(conversationId),
          })
          continue
        }
        const next = [...chain, spec.id]
        for (const extra of opted.wake ?? []) await fire(event, room, specs, next, extra, startedAt)

        const report = await session.run({
          roomId: room.id,
          duckId: spec.id,
          instruction,
          digest: await digestFor(room.id, specs),
          ref: `${event.id}:${spec.id}`,
        })
        await reactions.record({
          roomId: room.id,
          ...(event.kind === "file" ? { changeId: event.change.id } : {}),
          duckId: spec.id,
          why,
          queue: queue.state(conversationId),
          hook: hookAnswer(opted),
          status: report.outcome.status,
          tokens: report.outcome.tokens,
          costUsd: report.outcome.costUsd,
          timings: { ...report.timings, started: startedAt },
        })
        // The step breakdown, for the reaction record and a real run's numbers (§8).
        log.info("ducks", "turn settled", {
          duck: spec.id,
          promptChars: report.promptChars,
          inputChars: report.inputChars,
          ...report.timings,
        })
        for (const extra of report.wakes) await fire(event, room, specs, next, extra, startedAt)
        // What the duck said reaches the ducks that listen for others, when it allows that (§4).
        const said = report.parts.map(partText).filter((text) => text !== "").join("\n")
        if (said !== "") {
          const heard = routeSpoken({ speaker: spec, text: said, specs, chain: next })
          await together(heard.map((listener) => fire(event, room, specs, next, listener, startedAt)))
        }
      }
    }

    /** The change a file event carries, with the current text when the watch kept it (§4). */
    async function changeContext(
      roomId: string,
      event: Extract<WakeEvent, { kind: "file" }>,
    ): Promise<ChangeContext> {
      const state = await watch.state(roomId)
      const recorded = state.files.find((file) => file.path === event.change.path)
      return recorded?.content === undefined
        ? { change: event.change }
        : { change: event.change, content: recorded.content }
    }

    /** The room digest a blind duck is not shown: who said what, most recent last (§3). */
    async function digestFor(roomId: string, specs: readonly DuckSpec[]): Promise<string> {
      const messages = await roomLog.messages(roomId)
      if (messages.length === 0) return ""
      const names = new Map(specs.map((spec) => [spec.id, spec.name]))
      return messages
        .slice(-DIGEST_MESSAGES)
        .map((message) => {
          const author =
            message.author === YOU_AUTHOR
              ? YOU_AUTHOR
              : (names.get(message.author) ?? message.author)
          return `${author}: ${messageText(message)}`
        })
        .join("\n")
    }

    /**
     * Every document, or one room's share of them, and the view modules the
     * plugins ship, so a client paints what exists and loads what it draws (§11).
     */
    async function snapshotOf(roomId?: string): Promise<SnapshotPayload> {
      const documents_: DocumentEnvelope[] = []
      for (const kind of DOCUMENT_KINDS) {
        const listed = await documents.list(kind)
        documents_.push(...listed.filter((document) => inRoom(document, roomId)))
      }
      return { documents: documents_, views: viewsOf(), ...registrationsOf() }
    }

    /** What the host registered, as the client reads it: no capability is hardcoded (§3, §6, §11). */
    function registrationsOf(): Omit<SnapshotPayload, "documents" | "views"> {
      const tables = plugins.registrations()
      const capabilities: RegisteredCapability[] = Object.values(tables.capabilities)
        .map((capability) => ({
          id: capability.id,
          description: capability.description,
          configSchema: configSchemaOf(capability.configSchema),
          tabTypes: [...(capability.tabTypes ?? [])],
        }))
        .sort((a, b) => a.id.localeCompare(b.id))
      const tabTypes: RegisteredTabType[] = Object.values(tables.tabTypes)
        .map((tabType) => ({
          id: tabType.id,
          title: tabType.title,
          ...(tabType.renderer === undefined ? {} : { renderer: tabType.renderer }),
          ...(tabType.channel === undefined ? {} : { channel: tabType.channel }),
        }))
        .sort((a, b) => a.id.localeCompare(b.id))
      return {
        capabilities,
        tabTypes,
        renderers: Object.keys(tables.renderers).sort(),
        // Where the app shows `~/…`: only the core knows the folder it runs in (§7, §11).
        home: homedir(),
        definitionFolder: ownDefinitionFolder(paths),
      }
    }

    /** The prebuilt browser module each plugin ships, and the tab types it draws (§6). */
    function viewsOf(): PluginViewRef[] {
      const views: PluginViewRef[] = []
      for (const plugin of plugins.plugins()) {
        const path = plugin.manifest.view
        // A view is loaded for the tabs it draws; one that draws none would never be
        // imported, so it is not offered (§6).
        if (path === undefined || plugin.registers === undefined) continue
        if (plugin.registers.tabTypes.length === 0) continue
        views.push({ pluginId: plugin.id, path, tabTypes: [...plugin.registers.tabTypes] })
      }
      return views
    }

    /**
     * The name a duck's config gives its tab of one type (§3, §6); undefined when it sets none,
     * and the tab then takes the title of what the duck wrote.
     */
    async function tabTitle(duckId: string, type: string): Promise<string | undefined> {
      const spec = await registry.get(duckId)
      return spec === undefined ? undefined : tabNameOf(spec, type)
    }

    /**
     * The tabs a channel has by itself (§6): one per tab type a plugin marks as the channel's.
     * Asking twice opens nothing new, so a plugin added later reaches the channels made before it.
     */
    async function openChannelTabs(roomId: string): Promise<void> {
      const types = Object.values(plugins.registrations().tabTypes).filter(
        (tabType) => tabType.channel === true,
      )
      await Promise.all(
        types.map((tabType) =>
          rooms.openChannelTab({ roomId, type: tabType.id, title: tabType.title }),
        ),
      )
    }

    /** Carries a renamed tab into the tabs the duck already opened (§3, §6). */
    async function renameTabs(spec: DuckSpec): Promise<void> {
      const writes: DocumentWrite[] = []
      for (const room of await rooms.list()) {
        for (const tab of await rooms.tabs(room.id)) {
          if (tab.duckId !== spec.id) continue
          const name = tabNameOf(spec, tab.type)
          if (name === undefined || name === tab.title) continue
          writes.push({ kind: "tab", id: tab.id, body: { ...tab, title: name } })
        }
      }
      if (writes.length > 0) await documents.write(writes)
    }
    /** Every room's watch list as one rule set: what the editor may open and write (§7, §10). */
    async function watchedRules(): Promise<WatchRules> {
      const lists = await watch.lists()
      return watchRules(lists.flatMap((list) => list.watch.paths))
    }

    function registerCommands(): void {
      commands.on("room.create", async (payload) => {
        // A new channel starts with the ducks that are enabled, unless the caller names its own.
        const duckIds =
          payload.duckIds ?? (await registry.list()).filter(isEnabled).map((spec) => spec.id)
        const room = await rooms.create({ name: payload.name, duckIds })
        await openChannelTabs(room.id)
        return room
      })

      commands.on("room.open", async (payload, client) => {
        await rooms.markRead(payload.roomId)
        await client.snapshot(payload.roomId)
        return null
      })

      commands.on("room.read", async (payload) => {
        await rooms.markRead(payload.roomId)
        return null
      })

      commands.on("room.clear", async (payload) => {
        const room = await rooms.get(payload.roomId)
        if (room === undefined) throw new Error(`no room "${payload.roomId}"`)
        // The log and each duck's conversation are independent, so they go at once. A duck that
        // kept its context would answer the next message from a chat nobody can see (§4, §5).
        await Promise.all([
          roomLog.clear(room.id),
          ...room.duckIds.map((duckId) => engine.reset(conversationFor(room.id, duckId))),
        ])
        return null
      })

      commands.on("room.roster.add", async (payload) => {
        const room = await rooms.addDuck(payload.roomId, payload.duckId)
        return room
      })

      commands.on("room.roster.remove", async (payload) => {
        return rooms.removeDuck(payload.roomId, payload.duckId)
      })

      commands.on("message.post", async (payload) => {
        const room = await rooms.get(payload.roomId)
        if (room === undefined) throw new Error(`no room "${payload.roomId}"`)
        const message = await roomLog.append({
          roomId: room.id,
          author: YOU_AUTHOR,
          parts: [{ type: "text", text: payload.text }],
          ...(payload.threadRoot === undefined ? {} : { threadRoot: payload.threadRoot }),
          ...(payload.refs === undefined ? {} : { refs: payload.refs }),
        })
        const posted = await hooks.emit("room.message.posted", { message, room })
        await wake({ kind: "message", id: message.id, roomId: room.id, message }, posted.wake ?? [])
        return null
      })

      commands.on("surface.action", async (action) => {
        const stored = await surfaces.read(action.surfaceId)
        if (stored === undefined) throw new Error(`no surface "${action.surfaceId}"`)
        const raised = await hooks.emit("surface.action", {
          surfaceId: action.surfaceId,
          version: action.version,
          elementId: action.elementId,
          name: action.name,
          params: action.params,
        })
        // Three routes, in this order: a handler owns it, an `ask_user` is waiting
        // on it, or the duck that built the surface is woken with the press (§6).
        const outcome =
          raised.kind === "unhandled"
            ? {
                kind: "wake" as const,
                duckId: stored.surface.ownerDuckId,
                input: actionInput(action, stored.surface.version),
              }
            : raised
        if (outcome.kind === "wake") {
          await wake({
            kind: "call",
            id: `action_${action.surfaceId}`,
            roomId: stored.surface.roomId,
            duckId: outcome.duckId,
            input: outcome.input,
          })
        }
        return outcome
      })

      commands.on("surface.comment", async (comment) => {
        const draft = await hooks.emit("surface.comment", { comment })
        const stored = await surfaces.read(comment.surfaceId)
        if (stored === undefined) return null
        // A comment is a room message that points at the surface it is written on,
        // and the wake that follows is the `comment` trigger's, not a call (§6).
        await roomLog.append({
          roomId: stored.surface.roomId,
          author: YOU_AUTHOR,
          parts: [{ type: "text", text: comment.text }],
          refs: [{ kind: "surface", id: comment.surfaceId }],
        })
        await wake(
          {
            kind: "comment",
            id: `comment_${comment.surfaceId}`,
            roomId: stored.surface.roomId,
            comment,
          },
          draft.wake ?? [],
        )
        return null
      })

      commands.on("files.complete", async (payload) => {
        const answered = await hooks.emit("files.complete", { prefix: payload.prefix })
        return { choices: answered.choices ?? [] }
      })

      commands.on("files.pick", async (payload) => {
        const picked = await hooks.emit("files.pick", { roomId: payload.roomId })
        // A dialog that could not open is not a cancel: the person sees why (§7).
        if (picked.error !== undefined) throw new CommandRefusedError(picked.error)
        return { paths: picked.paths ?? [] }
      })

      commands.on("watch.get", async (payload) => {
        return watch.tree(payload.roomId)
      })

      commands.on("watch.set", async (payload) => {
        await watch.setList({ roomId: payload.roomId, paths: [...payload.paths] })
        return null
      })

      commands.on("duck.save", async (payload) => {
        if (payload.spec.id !== payload.duckId) {
          throw new Error(
            `this save names duck "${payload.duckId}" but carries "${payload.spec.id}"`,
          )
        }
        await registry.save(payload.spec)
        await renameTabs(payload.spec)
        return null
      })

      commands.on("duck.versions", async (payload) => {
        return { versions: await registry.versions(payload.duckId) }
      })

      commands.on("duck.rollback", async (payload) => {
        const rolled = await registry.rollback(payload.duckId, payload.version)
        return rolled.spec
      })
      commands.on("duck.memory.set", async (payload) => {
        await documents.write([
          {
            kind: "duck-memory",
            id: payload.duckId,
            body: { duckId: payload.duckId, entries: payload.entries },
          },
        ])
        return null
      })

      // The marketplace is every source the plugins registered, behind one list (§9).
      commands.on("market.list", async (payload) => ({ entries: await market.list(payload) }))
      commands.on("market.inspect", async (payload) => market.inspect(payload))
      commands.on("market.install", async (payload) => market.install(payload))
      commands.on("market.uninstall", async (payload) => {
        await market.uninstall(payload.entryId)
        return null
      })
      commands.on("market.update", async (payload) => market.update(payload.entryId))

      commands.on("surface.read", async (payload) => {
        const stored = await surfaces.read(payload.surfaceId, payload.version)
        if (stored === undefined) throw new Error(`surface "${payload.surfaceId}" not found`)
        const elementIds = extractElementIds(stored.source)
        return { surface: stored.surface, source: stored.source, elementIds }
      })

      commands.on("surface.versions", async (payload) => {
        const versions = await surfaces.versions(payload.surfaceId)
        return { versions }
      })

      commands.on("prompt.resolve", async (payload) => {
        const spec = await registry.get(payload.duckId)
        if (spec === undefined) throw new Error(`duck "${payload.duckId}" not found`)
        const defaultModel = options.settings?.defaultModel
        const resolved = await resolveDuck(spec, {
          roomId: payload.roomId ?? "",
          catalog,
          defaultModel,
          paths: {
            rooms: options.paths.rooms,
            ducks: options.paths.ducks,
            skills: options.paths.skills,
          },
        })
        return {
          duckId: payload.duckId,
          roomId: payload.roomId,
          system: resolved.system,
          sections: resolved.sections,
          tools: resolved.tools.map((t) => ({
            name: t.name,
            description: t.description,
            source: resolved.toolSources[t.name] ?? "",
          })),
          input: { instruction: "", digest: "", blind: false },
          model: resolved.model,
          estimate: { tokens: 0, costUsd: 0 },
        }
      })

      commands.on("replay.list", async (payload) => {
        const changes = await watch.changes(payload.roomId)
        return { changes }
      })

      commands.on("replay.run", async (payload) => {
        const spec = payload.spec ?? (await registry.get(payload.duckId))
        if (spec === undefined) throw new Error(`duck "${payload.duckId}" not found`)
        const allRooms = await rooms.list()
        const room = allRooms.find((r) => r.duckIds.includes(payload.duckId))
        if (room === undefined) throw new Error(`no room found for duck "${payload.duckId}"`)
        const changes = await watch.changes(room.id)
        const change = changes.find((c) => c.id === payload.changeId)
        if (change === undefined)
          throw new Error(`change "${payload.changeId}" not found in room "${room.id}"`)
        const conversationId = `scratch-replay-${randomUUID()}`
        const instruction = change.diff
          ? `File: ${change.path}\n\n${change.diff}`
          : `File: ${change.path}`
        const report = await session.run({
          roomId: room.id,
          duckId: payload.duckId,
          instruction,
          digest: `replay-${payload.changeId}`,
          ref: `replay-${randomUUID()}`,
          scratch: { conversationId, spec: payload.spec },
        })
        return {
          conversationId,
          parts: report.parts,
          timings: report.timings as Record<string, number>,
          tokens: report.outcome.tokens,
          costUsd: report.outcome.costUsd,
        }
      })

      commands.on("message.steps", async (payload) => {
        const message = (await roomLog.messages(payload.roomId)).find(
          (posted) => posted.id === payload.messageId,
        )
        if (message?.turn === undefined) return { steps: [] }
        const { after, until } = message.turn
        const entries = await engine.reader.entries(
          conversationFor(payload.roomId, message.author),
          after === undefined ? {} : { after },
        )
        const end = entries.findIndex((entry) => entry.id === until)
        return { steps: stepsOf(end < 0 ? entries : entries.slice(0, end + 1)) }
      })

      commands.on("reactions.list", async (payload) => {
        const records = await reactions.list(payload.roomId)
        const filtered =
          payload.eventId === undefined
            ? records
            : records.filter((r) => r.changeId === payload.eventId)
        const mapped = filtered.map((r) => ({
          id: r.id,
          roomId: r.roomId,
          eventId: r.changeId,
          duckId: r.duckId,
          why: r.why,
          queue: r.queue,
          hook: r.hook,
          status: r.status,
          tokens: r.tokens,
          costUsd: r.costUsd,
          timings: r.timings,
          at: r.at,
        }))
        return { records: mapped }
      })

      // The settings have one home, the file in the config folder (§11): a read answers what
      // the file holds, and a write lands in it, so the interface and an editor change one thing.
      commands.on("settings.get", async () => readSettingsFile(paths.settingsFile))

      commands.on("settings.set", async (payload) => {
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

      commands.on("providers.checkUpdate", async (payload) =>
        providers.checkUpdate(payload.providerId),
      )

      commands.on("file.read", async (payload) => {
        return readWatchedFile(payload.path, await watchedRules(), paths.dataDir)
      })

      commands.on("file.write", async (payload) => {
        return writeWatchedFile(payload.path, payload.text, await watchedRules(), paths.dataDir)
      })

      commands.on("routine.run", async (payload) => {
        const spec = await registry.get(payload.duckId)
        if (spec === undefined) throw new Error(`duck "${payload.duckId}" not found`)
        const routine = spec.routines.find((r) => r.id === payload.routineId)
        if (routine === undefined)
          throw new Error(`routine "${payload.routineId}" not found on duck "${payload.duckId}"`)
        const allRooms = await rooms.list()
        const room = allRooms.find((r) => r.duckIds.includes(payload.duckId))
        if (room === undefined) throw new Error(`no room found for duck "${payload.duckId}"`)
        await session.run({
          roomId: room.id,
          duckId: payload.duckId,
          instruction: routine.instruction,
          digest: `routine-${payload.routineId}`,
          ref: `routine-${randomUUID()}`,
        })
        return null
      })

      // Every command that has no handler yet is refused by name instead of
      // reaching the connection with the wrong shape (§11).
      for (const name of COMMAND_NAMES) {
        if (name !== "auth" && !commands.has(name)) {
          commands.on(name, async () => {
            throw new CommandUnavailableError(`"${name}" is not ready`)
          })
        }
      }
    }
    let closed = false
    return {
      paths,
      engine,
      log,
      documents,
      rooms,
      roomLog,
      surfaces,
      watch,
      registry,
      reactions,
      session,
      hooks,
      plugins,
      clients,
      commands,
      services,

      wake,

      answer: (conversationId, callId, value) => pipeline.answer(conversationId, callId, value),

      async load() {
        const loaded = await plugins.load()
        // The channels made before a plugin was there get the tabs it gives every channel (§6).
        await Promise.all((await rooms.list()).map((room) => openChannelTabs(room.id)))
        return loaded
      },

      async resume() {
        for (const expired of waits.expire(now())) {
          log.warn("tools", "a parked call outlived its deadline and is forgotten", {
            callId: expired.callId,
          })
        }
        await watch.pruneChanges(now() - REACTION_RECORD_TTL_DAYS * 24 * 60 * 60 * 1000)
      },

      /**
       * The window opened (§4): the hook decides whether any duck should catch up,
       * and the changes recorded while the window was closed come with the event,
       * so a duck woken for catch-up gets the whole batch in one turn.
       */
      async opened(cursor, awayMs) {
        const draft = await hooks.emit("app.opened", { cursor, awayMs })
        const requested = draft.wake ?? []
        const changes = await watch.changesSince(cursor.roomId, cursor.at)
        if (requested.length === 0 && changes.length === 0) return
        await wake(
          { kind: "app", id: `opened:${awayMs}`, roomId: cursor.roomId, changes },
          requested,
        )
      },

      close() {
        if (closed) return
        closed = true
        clients.closeAll()
        plugins.unloadAll()
        held.release()
      },
    }
  }
}

/** The text a hook asked its target to carry, when the target came from a hook (§2). */
function askedText(target: RoutedWake | WakeRequest): string | undefined {
  return target.input
}

/** What a `duck.wake` handler answered, as the reaction record keeps it (§2, §8). */
function hookAnswer(draft: { drop?: boolean; wake?: readonly WakeRequest[] }): {
  drop: boolean
  wake: string[]
} {
  return { drop: draft.drop === true, wake: (draft.wake ?? []).map((request) => request.duckId) }
}

/**
 * What the duck that owns a surface is told when nobody handled a press (§6):
 * the element, the component's action, its parameters, and the version pressed.
 */
function actionInput(
  action: {
    surfaceId: string
    version: number
    elementId: string
    name: string
    params: Record<string, unknown>
  },
  current: number,
): string {
  const params = JSON.stringify(action.params)
  const version =
    action.version === current
      ? `v${current}`
      : `v${action.version} (the surface is now v${current})`
  return [
    `\`${action.name}\` was pressed on element "${action.elementId}" of surface ${action.surfaceId} ${version}.`,
    `Parameters: ${params}`,
  ].join("\n")
}

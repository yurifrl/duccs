import { registerDucks } from "./operations/ducks"
import { registerMarket } from "./operations/market"
import { registerProviders } from "./operations/providers"
import { type PostedMessage, registerRooms } from "./operations/rooms"
import { registerSurfaces } from "./operations/surfaces"
import { registerWorkshop } from "./operations/workshop"
import { openFileLibrary } from "./file-library"
import { registerLibrary } from "./operations/library"
import { registerPages } from "./operations/pages"
import { fileMentions, openMentionWatch } from "./rooms/file-mentions"
import { asPosted, messageRefs } from "./rooms/message-refs"
import { absentPictureStore, openPictureStore } from "./rooms/pictures"
import { openSettings } from "./storage/settings"
import { openWorkspaces } from "./workspaces"
import { registerWorkspace } from "./operations/workspace"
import { openSave } from "./rooms/save"
import { installedSkills } from "./ducks/skills"
import { homedir } from "node:os"
import {
  CapabilityContributionsSchema,
  type ChangeCursor,
  CommandError,
  type HookDraft,
  type MessageContextProvider,
  type ProtectedTurn,
  type OperationPolicy,
  type CoreServices,
  CLIENT_DOCUMENT_KINDS,
  isClientDocument,
  isLibraryWorkspaceId,
  type DocumentEnvelope,
  CHANNEL_AGENT_ID,
  channelAgentSpec,
  type Delivery,
  type DuckPort,
  type HandOffOutcome,
  type HandOffRequest,
  hasChannelAgent,
  roomKindOf,
  runsIn,
  type DeliveryCause,
  type DuckSpec,
  DuckSpecSchema,
  RoomSchema,
  RoomLogIndexBodySchema,
  type Engine,
  type EngineStorage,
  DEFAULT_PARALLEL_TURNS_PER_ROOM,
  parallelLimitOf,
  type PageServer,
  type PluginViewRef,
  type ProjectPaths,
  type ProviderSource,
  REACTION_RECORD_TTL_DAYS,
  type RegisteredCapability,
  type RegisteredTabType,
  type Room,
  type SecretStore,
  type Settings,
  type SurfacePort,
  type TurnPicture,
  type WakeEvent,
  type WakeRequest,
  YOU_AUTHOR,
} from "@duck/contracts"

import {
  type CommandTable,
  CommandUnavailableError,
  createCommandTable,
} from "./client/commands"
import { type ClientHub, createClientHub, SESSION_FEATURES, type SnapshotPayload } from "./client/connection"
import { inRoom } from "./client/scope"
import { createTurnClock, type TurnClock } from "./ducks/clock"
import { type ChangeContext, turnInput, turnPictures } from "./ducks/input"

import { messageText, partText } from "./ducks/parts"
import { createDuckPorts } from "./ducks/ports"
import { createTurnQueue } from "./ducks/queue"
import { grantDocument } from "./ducks/grants"
import { type DuckRegistry, openDuckRegistry } from "./ducks/registry"
import {
  conversationFor,
  type DuckCatalog,
  grantOf,
  grantsFor,
  mountsFor,
  parseConversation,
  sourcesOf,
  toolsOf,
} from "./ducks/resolve"
import { isAddressed, type RoutedWake, threadDucks, routeEvent, routeSpoken, routeWakes } from "./ducks/router"
import { buildDebugSnapshot } from "./debug/snapshot"
import { createDebugTrace } from "./debug/trace"
import { createDuckSession, type DuckSession } from "./ducks/session"
import { createToolPipeline } from "./ducks/tool-pipeline"
import { createWaitTable } from "./engine/waits"
import { createHookBus, type HookBus } from "./hooks/bus"
import { createLogger, describeError, type Logger } from "./log"
import { createPluginHost, type BundledPlugin, type LoadReport, type PluginHost } from "./plugins/host"
import {
  checkRegistrations,
  configSchemaOf,
  commitTables,
  createTableSet,
  emptyIds,
  type RegistrationTables,
} from "./plugins/registrations"
import { fillSummaries, openRoomLog, type RoomLog } from "./rooms/log"
import { type DeliveryStore, openDeliveryStore } from "./rooms/deliveries"
import { openRoomStore, type RoomStore } from "./rooms/rooms"
import {
  ownDefinitionFolder,
} from "@duck/contracts/settings-file"

import { openMarket } from "./market/dispatch"
import { openProviders } from "./providers/dispatch"
import { openSurfaceStore } from "./rooms/surfaces"
import { openWatchStore, watchPermissions, type WatchStore } from "./rooms/watch"
import { type DocumentStore, openDocumentStore } from "./storage/documents"
import { acquireLock, type StorageLock, StorageLockError } from "./storage/lock"
import { migrate, POSTGRES_MIGRATIONS } from "./storage/migrations"
import { ensurePaths } from "./storage/paths"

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
  /** A composing app owns this lock through engine shutdown. */
  lock?: StorageLock
  runTasks?: boolean
  /** The token the client sends back in its `auth` frame (§11). */
  policy?: OperationPolicy
  requestLimits?: { perConnection: number; process: number }
  mcpToken?: string
  token: string
  pages: PageServer
  /** The build's version; the plugin host refuses a plugin that needs another (§2). */
  appVersion: string
  /** Where a provider's key is kept, outside the settings document (§11). */
  secrets: SecretStore
  settings?: Settings
  /** Provider policy belongs to the app. Apply it after storage is ready for settings reads. */
  selectDefaultModel?: (settings: Settings) => Promise<Settings["defaultModel"]>
  /**
   * The sources the composition root builds itself, before any plugin loads (§2, §3): the engine's
   * own model catalog is one. A plugin may not take the same source id.
   */
  providers?: readonly ProviderSource[]
  /** Definitions owned by this installation, reconciled after capabilities load. */
  bundledDucks?: readonly DuckSpec[]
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

/** The production owner is the database session. No plugin search or filesystem lock is available. */
export type ProductionCoreOptions = Omit<CoreOptions,
  "paths" | "lock" | "bundledPluginsDir" | "installedPluginsDir" | "pluginModuleFiles" | "keepBackups"
> & { paths?: never; bundled: readonly BundledPlugin[] }

export interface Core<Paths extends ProjectPaths | undefined = ProjectPaths> {
  readonly paths: Paths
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
  readonly deliveries: DeliveryStore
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
  idle(): Promise<void>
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

export function createCore(options: ProductionCoreOptions): Promise<Core<undefined>>
export function createCore(options: CoreOptions): Promise<Core>
export async function createCore(options: CoreOptions | ProductionCoreOptions): Promise<Core<ProjectPaths | undefined>> {
  const { engine, paths } = options
  const host = options.storage.host
  const now = options.now ?? Date.now
  const log = options.log ?? createLogger()
  const mode = paths ? "local" : "production"
  if (!paths) return assemble()
  // The lock file lives in the data folder, so the layout must exist first.
  ensurePaths(paths)
  if (options.lock) {
    if (options.lock.file !== paths.lock) throw new Error("Storage lock belongs to another data folder")
    return assemble()
  }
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

  async function assemble(held?: StorageLock): Promise<Core<ProjectPaths | undefined>> {
    await migrate({
      host, log,
      ...(options.paths
        ? { file: options.paths.database, keepBackups: options.keepBackups }
        : { migrations: POSTGRES_MIGRATIONS }),
    })

    const documents = openDocumentStore({ engine, log })
    const settings = openSettings(documents, paths?.settingsFile)
    const initial = options.settings ?? await settings.read()
    const chooseModel = options.selectDefaultModel ?? (async (value: Settings) => value.defaultModel)
    let defaultModel = await chooseModel(initial)
    let selection = 0
    // A slow lookup for an earlier key must not undo a newer selection.
    async function refreshDefaultModel() {
      const ticket = ++selection
      const next = await chooseModel(await settings.read())
      if (ticket === selection) defaultModel = next
    }
    const library = openFileLibrary(documents)
    const mentions = fileMentions(library, mode)
    // An index written before the summary existed gets one as the core opens, so the first
    // snapshot's sidebar is whole (§12).
    await fillSummaries(documents)
    const rooms = openRoomStore({ documents, now })
    const roomLog = openRoomLog({
      documents,
      now,
      markIds: rooms.markIds,
    })
    const tables: RegistrationTables = createTableSet()
    const surfaces = openSurfaceStore({ documents, host })
    const registry = openDuckRegistry({
      documents, capabilities: tables.capabilities, storageMode: mode, bundledDucks: options.bundledDucks,
    })

    const hooks = createHookBus({
      log,
      ...(options.hookDeadlineMs === undefined ? {} : { deadlineMs: options.hookDeadlineMs }),
    })
    const waits = createWaitTable()
    const queue = createTurnQueue({ roomLimit: DEFAULT_PARALLEL_TURNS_PER_ROOM })
    const clock: TurnClock = createTurnClock()
    const trace = createDebugTrace({ now })
    const mailbox = openDeliveryStore({ host, now })
    const pictures = paths ? openPictureStore({ dir: paths.pictures, now, log }) : absentPictureStore()
    // The start does not wait for the last run's expired uploads to go.
    void pictures.prune()
    // What the last run left unfinished (§4). A message the person posted whose turn never began is
    // answered once the plugins are loaded; anything else ended with the process, as its row now says.
    const unfinished = await mailbox.open()
    const waiting = unfinished.filter((delivery) => delivery.state === "queued" && delivery.resumable)
    await Promise.all(unfinished.filter((delivery) => !waiting.includes(delivery)).map(({ id, timings }) =>
      mailbox.settle(id, { state: "interrupted", tokens: 0, costUsd: 0, timings })))
    await roomLog.recover((messageId, duckId) =>
      waiting.some((delivery) => delivery.event.id === messageId && delivery.duckId === duckId))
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
      trace,
      services: (toolName) => requireToolServices(toolName),
      tools: () => new Map(Object.entries(tables.tools)),
      owner: async (conversationId) => {
        const { roomId, duckId } = parseConversation(conversationId)
        const spec = await specFor(roomId, duckId)
        if (spec === undefined) return undefined
        const grants = grantsFor(spec, catalog)
        return {
          spec,
          mounts: mountsFor(spec, grants, { roomId, paths }),
          holds: new Set(toolsOf(grants).map((tool) => tool.name)),
          config: (toolName) => grantOf(grants, toolName)?.config,
          grant: (toolName) => grantOf(grants, toolName),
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

    /** One room's kind; no room named, and a room that is gone, read as a channel. */
    const roomKind = async (roomId?: string) => roomKindOf(roomId === undefined ? undefined : await rooms.get(roomId))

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
      trace,
      markIds: rooms.markIds,
      roomKind,
      onTurn: (edge) => clients.turn(edge),
      get defaultModel() { return defaultModel },
    })

    async function authorizeConversation(roomId: string, duckId: string, logEpoch?: number) {
      const [current, epoch] = await Promise.all([
        rooms.get(roomId), logEpoch === undefined ? undefined : roomLog.epoch(roomId),
      ])
      if (!current || !runsIn(current, duckId) || epoch !== logEpoch) {
        throw new CommandError("revoked", "This conversation is no longer active.")
      }
    }
    const ports = createDuckPorts({ engine, session, waits, log, registry, roster, authorizeConversation, handOff, explain })

    const workspaces = paths && openWorkspaces(documents, rooms, paths.dataDir)
    const watch = paths ? openWatchStore({
      workspaces,
      host,
      documents,
      roomLog,
      hooks,
      log,
      now,
      fanOut: (event, requests) => wake(event, requests),
      markIds: rooms.markIds,
      dataDir: paths.dataDir,
    }) : openMentionWatch()

    const commands = createCommandTable(options.policy)
    const deliveries = new Set<Promise<void>>()
    /** The turns running now, by conversation: what a hand-off from one of them hands on. */
    const running = new Map<string, { event: WakeEvent; room: Room; specs: readonly DuckSpec[]; delivery: Delivery }>()
    let provider: MessageContextProvider | undefined

    const services: Omit<CoreServices, "ids" | "unload" | "log"> = {
      // A store that cannot answer reads as no key: the plugin then does without that provider.
      keys: { get: (providerId) => options.secrets.get(providerId).catch(() => undefined) },
      engine,
      pages: options.pages,
      watch,
      workspaces: workspaces && { forDuck: workspaces.forDuck },
      access: {
        bind(roomId, workspaceId, lifetime) {
          const bind = !workspaces || isLibraryWorkspaceId(workspaceId) ? library.bind : workspaces.bind
          return bind(roomId, workspaceId, lifetime)
        },
        async grants(roomId, duckId) {
          const [room, doc] = await Promise.all([rooms.get(roomId), documents.read("duck-spec", duckId)])
          if (!doc || !room?.duckIds.includes(duckId)) return
          const spec = DuckSpecSchema.safeParse(grantDocument(doc, tables.capabilities).body).data
          if (!spec || spec.id !== duckId || spec.blind || spec.enabled === false) return
          const model = spec.model ?? defaultModel
          return {
            version: doc.version, spec,
            ...(model && { model }),
            toolSources: sourcesOf(grantsFor(spec, catalog)),
          }
        },
        subscribe(listener) {
          return documents.subscribe((changes, retires) => {
            for (const doc of retires) if (doc.kind === "room") listener({ roomId: doc.id, members: [] })
            for (const doc of changes) {
              if (doc.kind === "duck-spec" && !doc.id.includes("@")) listener({ duckId: doc.id })
              if (doc.kind === "room") {
                const room = RoomSchema.safeParse(doc.body).data
                listener({ roomId: doc.id, members: room?.duckIds ?? [] })
              }
              if (doc.kind === "room-log-index") {
                const log = RoomLogIndexBodySchema.safeParse(doc.body).data
                if (log) listener({ roomId: log.roomId, logEpoch: log.logEpoch ?? 0 })
              }
            }
          })
        },
      },
      ducks: ports.ducks,
      turns: ports.turns,
      harness: ports.harness,
      surfaces,
      paths,
      renderers: { get: (id: string) => tables.renderers[id] },
      tabTypes: { get: (id: string) => tables.tabTypes[id] },
      save: openSave(tables.saveTargets, rooms, documents, surfaces, roomLog),
      skills: {
        installed: async () => paths ? installedSkills(paths.skills) : [],
        pathOf: async (name) => paths && installedSkills(paths.skills).find((entry) => entry.name === name)?.path,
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
      commands: { define: commands.define, register: commands.on },
      reviews: { append: roomLog.review },
      messageContext: {
        logEpoch: roomLog.epoch,
        register(candidate) {
          if (provider) throw new Error("A message context provider is already registered.")
          provider = candidate
          return () => { if (provider === candidate) provider = undefined }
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
      onRegistrationsChanged: () => {
        if (clients.connections() > 0) clients.registrations(registrationsOf())
      },
      log,
      bus: hooks,
      appVersion: options.appVersion,
      services,
      runTasks: options.runTasks,
      ...(options.paths ? {
        installedDir: options.installedPluginsDir ?? options.paths.plugins,
        bundledDir: options.bundledPluginsDir,
        moduleFiles: options.pluginModuleFiles,
      } : { bundled: options.bundled }),
      tables,
      registrar: { define: commands.define, register: commands.on },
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
    })
    const clients = createClientHub({
      token: options.token,
      mcpToken: options.mcpToken,
      log,
      commands,
      snapshot: snapshotOf,
      limits: options.requestLimits,
    })
    const clientDocument = (doc: DocumentEnvelope) => grantDocument(doc, tables.capabilities)
    documents.subscribe((changes, retires) => clients.publish(
      changes.filter(isClientDocument).map(clientDocument), retires.filter(isClientDocument),
    ))

    registerDucks({ commands, registry, rooms, documents, session, settings, capabilities: tables.capabilities })
    if (paths) registerMarket({ commands, market })
    registerProviders({ commands, providers, settings, local: !!paths, capabilities: tables.capabilities, refreshDefaultModel })
    registerRooms({
      commands, rooms, registry, roomLog, engine, openChannelTabs,
      revoke: async (roomId, duckId) => { await workspaces?.revoke(roomId, duckId) },
      pictures,
      prepareRefs: messageRefs({
        file: mentions.pin, duck: asPosted, surface: asPosted, picture: pictures.pin,
      }).pin,
      roster, deliver, provider: () => provider, queue,
      deleteRoom: async (roomId, deleteFiles) => {
        const room = await rooms.get(roomId)
        if (!room) throw new Error(`no room "${roomId}"`)
        const conversations = new Set([
          ...room.duckIds.map((duckId) => conversationFor(roomId, duckId)),
          ...queue.snapshot().entries.filter((entry) => entry.roomId === roomId).map((entry) => entry.conversationId),
        ])
        for (const id of conversations) queue.cancel(id)
        await Promise.all([...conversations].map((id) => queue.idle(id)))
        await Promise.all([...conversations].map((id) => engine.reset(id)))
        await workspaces?.unlinkRoom(roomId)
        const kinds = ["tab", "unread", "room-log-segment", "room-log-index", "room-watch", "surface"] as const
        const groups = await Promise.all(kinds.map((kind) => documents.list(kind)))
        const retires = groups.flat().filter((doc) => {
          const body = doc.body
          return typeof body === "object" && body !== null && "roomId" in body && body.roomId === roomId
        }).map(({ kind, id }) => ({ kind, id }))
        await library.deleteRoom(roomId, retires, deleteFiles)
        await Promise.all([watch.remove(roomId), mailbox.remove(roomId), pictures.removeRoom(roomId)])
      },
    })
    registerSurfaces({ commands, surfaces, renderers: services.renderers, hooks, roomLog, wake })
    registerWorkshop({
      commands, registry, catalog, paths, watch, rooms, roomKind, session, deliveries: mailbox,
      settings: { ...initial, get defaultModel() { return defaultModel } },
    })
    registerPages({ commands, documents })
    registerLibrary({ commands, library })
    if (paths && workspaces) registerWorkspace({ commands, paths, watch, documents, hooks, workspaces, library })
    commands.on("save.run", (input) => services.save.run(input))
    commands.on("save.targets", () => ({ targets: services.save.targets() }))
    commands.on("debug.snapshot", async () =>
      buildDebugSnapshot({
        now,
        roomLimit: DEFAULT_PARALLEL_TURNS_PER_ROOM,
        rooms,
        registry,
        queue,
        clock,
        waits,
        engine,
        trace,
        defaultModel,
        deliveries: mailbox,
        roomLog,
      }),
    )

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
      const specs = await Promise.all(room.duckIds.map((id) => registry.get(id)))
      return specs.filter((spec): spec is DuckSpec => spec !== undefined)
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
      const [specs, scope] = await Promise.all([
        roster(event.roomId),
        event.kind === "file" || event.kind === "app" ? watch.scope(room.id) : undefined,
      ])
      const routed = routeEvent({
        workspaces: scope?.workspaces,
        thread: event.kind === "message" && event.message.threadRoot
          ? threadDucks(await roomLog.messages(room.id), event.message.threadRoot) : undefined,
        event,
        room,
        specs,
        fanOutPerSave: room.fanOutPerSave,
        watch: scope?.watch,
      })
      clock.mark(conversationFor(room.id, "*"), "event", startedAt)
      for (const target of routed) {
        clock.mark(conversationFor(room.id, target.duckId), "event", startedAt)
        clock.mark(conversationFor(room.id, target.duckId), "routed", now())
      }

      // The ducks one event wakes answer at the same time, each in its own conversation; the
      // queue lets the room run only so many at once. None of them reads what the others answer
      // to this event, so each gives its own view (§4).
      const extra = routeWakes(requested, { room, specs })
      await together([...routed, ...extra].map((target) => fire(event, room, specs, [], target, startedAt)))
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

    // Start the selected turns in commit order. The log and socket never wait on a model or hook.
    function deliver(post: PostedMessage): void {
      const { event, room, specs, routed, reservation } = post
      const startedAt = now()
      const start = async () => {
        try {
          reservation?.bind(event.id)
          const selected = new Set(routed.map((item) => item.duckId))
          const posted = hooks.emit("room.message.posted", { message: event.message, room })
          const direct = routed.map(async (target) => {
            const turn = specs.find((spec) => spec.id === target.duckId)?.blind
              ? undefined : reservation?.turn(target.duckId)
            await fire(event, room, specs, [], target, startedAt, turn)
          })
          const extra = posted.then(({ wake }) => together(
            routeWakes(wake ?? [], { room, specs })
              .filter((item) => !selected.has(item.duckId))
              .map((item) => fire(event, room, specs, [], item, startedAt)),
          ))
          await together([...direct, extra])
        } catch {
          // Even a failed reservation binding is post-commit. Preserve the receipt and settle once.
          await Promise.all((event.message.deliveries ?? []).map(({ duckId }) =>
            roomLog.settle(room.id, { messageId: event.id, duckId }, "failed")))
        } finally {
          reservation?.release()
        }
      }
      const task = start().catch(() => log.error("ducks", "A posted question could not be settled.", {
        roomId: room.id, messageId: event.id,
      }))
      deliveries.add(task)
      void task.finally(() => deliveries.delete(task))
    }

    /**
     * The duck that runs under one id in one room (§3, §4): a duck of the library, or the room's own
     * agent, which no library holds and which is read off the room as it stands now. The one home
     * of that rule, for the turn and for the tools it calls.
     */
    async function specFor(roomId: string, duckId: string): Promise<DuckSpec | undefined> {
      if (duckId !== CHANNEL_AGENT_ID) return registry.get(duckId)
      const room = await rooms.get(roomId)
      return room && hasChannelAgent(room) ? channelAgentSpec(room, await roster(roomId)) : undefined
    }

    /** What a quick check found during the turn running in one conversation, kept with its delivery (§8). */
    async function explain({ conversationId, decision }: Parameters<DuckPort["explain"]>[0]): Promise<void> {
      const turn = running.get(conversationId)
      if (turn) await mailbox.explain(turn.delivery.id, decision)
    }

    /**
     * The channel agent hands the event its running turn is answering to ducks of the room (§4).
     * The recursion rule has this one home: only the channel's own agent hands off, and it hands to
     * the room's ducks, never to itself, so a duck that was handed an event cannot pass it on.
     */
    async function handOff({ roomId, conversationId, duckIds }: HandOffRequest): Promise<HandOffOutcome> {
      const turn = running.get(conversationId)
      if (!turn || conversationId !== conversationFor(roomId, CHANNEL_AGENT_ID)) {
        return { kind: "refused", reason: "Only the channel itself hands a message to a duck." }
      }
      const { event, room, specs, delivery } = turn
      const chosen = [...new Set(duckIds)].filter((duckId) => specs.some((spec) => spec.id === duckId))
      if (chosen.length === 0) return { kind: "refused", reason: "None of those ducks is in this channel." }
      const startedAt = now()
      for (const duckId of chosen) {
        // The ducks answer beside each other and the agent's turn does not wait for them.
        const task = fire(
          event, room, specs, [], { duckId, why: "the channel handed it the message", cause: "channel" },
          startedAt, undefined, delivery.id,
        ).catch((error: unknown) => log.error("ducks", "A handed-off turn failed.", { roomId, duckId, error: String(error) }))
        deliveries.add(task)
        void task.finally(() => deliveries.delete(task))
      }
      return { kind: "handed", duckIds: chosen }
    }

    /**
     * Starts the turns a restart found waiting (§4): each is the person's message handed to one duck,
     * so the message is read back from the log and the wake goes on from its stored row. A row whose
     * channel, duck or message is gone ends interrupted, in the row and on the message.
     */
    function resume(found: readonly Delivery[]): void {
      const startedAt = now()
      for (const delivery of found) {
        const task = (async () => {
          const { roomId, duckId, why } = delivery
          const [room, specs, messages] = await Promise.all([
            rooms.get(roomId), roster(roomId), roomLog.messages(roomId),
          ])
          const message = messages.find((posted) => posted.id === delivery.event.id)
          if (room && message && runsIn(room, duckId)) {
            const event = { kind: "message" as const, id: message.id, roomId, message }
            return fire(event, room, specs, [], { duckId, why }, startedAt, undefined, undefined, delivery)
          }
          await Promise.all([
            mailbox.settle(delivery.id, { state: "interrupted", tokens: 0, costUsd: 0, timings: delivery.timings }),
            roomLog.settle(roomId, { messageId: delivery.event.id, duckId }, "interrupted"),
          ])
        })().catch((error: unknown) => log.error("ducks", "A waiting turn could not be started again.", {
          roomId: delivery.roomId, duckId: delivery.duckId, error: String(error),
        }))
        deliveries.add(task)
        void task.finally(() => deliveries.delete(task))
      }
    }

    async function fire(
      event: WakeEvent,
      room: Room,
      specs: readonly DuckSpec[],
      chain: readonly string[],
      target: RoutedWake | WakeRequest,
      startedAt: number,
      protectedTurn?: ProtectedTurn,
      /** The delivery whose turn asked for this one. */
      causedBy?: string,
      /** The stored delivery this wake is, when a restart starts it again. */
      resumed?: Delivery,
    ): Promise<void> {
      const routed = "why" in target
      const wake = routed ? target : routeWakes([target], { room, specs, chain })[0]
      if (!wake) return
      const { duckId, why } = wake
      const conversationId = conversationFor(room.id, duckId)
      const lane = event.kind === "message" && !chain.length ? "manual" : "routine"
      // The delivery is on disk before the turn is offered, so what waits is never only in memory.
      let began = false
      // The room's own limit is the one its turns wait under, from the first one offered.
      queue.limit(room.id, parallelLimitOf(room))
      const delivery = resumed ?? await mailbox.enqueue({
        roomId: room.id,
        duckId,
        // A save is known by its change record, which is what its card and its replay name (§8).
        event: { kind: event.kind, id: event.kind === "file" ? event.change.id : event.id },
        cause: wake.cause ?? (!routed ? "hook" : chain.length ? "duck" : causeOf(event)),
        ...(causedBy === undefined ? {} : { causedBy }),
        why,
        lane,
        // Private context is never stored, so a turn that carries it cannot be started again.
        resumable: routed && !chain.length && event.kind === "message" && protectedTurn === undefined,
        queue: queue.state(conversationId),
      })
      const message = event.kind === "message" ? event.message : undefined
      const logEpoch = message?.receipt?.logEpoch
      const selected = !chain.length && message?.deliveries?.some((item) => item.duckId === duckId)
      const next = [...chain, duckId]
      let speaker: DuckSpec | undefined
      let opted: Partial<HookDraft["duck.wake"]> = {}
      // A turn another duck's turn woke it for is not the message being sent to it again.
      const secondhand = chain.length > 0
      const addressed = (spec: DuckSpec) =>
        !secondhand && event.kind === "message" && isAddressed(room, event.message, spec)
      /** The turn's pictures, by id: a retry and a hand-over to the model read none of them again. */
      const pictureReads = new Map<string, ReturnType<typeof pictures.read>>()

      async function picturesFor(spec: DuckSpec): Promise<TurnPicture[]> {
        const refs = turnPictures(spec, event, { addressed: addressed(spec), secondhand })
        const shown = await Promise.all(refs.map(async ({ id, name }) => {
          const reading = pictureReads.get(id) ?? pictures.read(room.id, id)
          pictureReads.set(id, reading)
          try {
            return [{ id, name, ...await reading }]
          } catch (error) {
            // The turn goes on without it: the text still names the picture.
            log.warn("pictures", "a picture could not be shown to a duck", { roomId: room.id, duckId, id, error: describeError(error) })
            return []
          }
        }))
        return shown.flat()
      }

      /** Resolve grants where the input is used. Only public text is ever sent to wake hooks. */
      async function inputFor(spec: DuckSpec, publicOnly: boolean, omitPath?: string): Promise<string> {
        const readFiles = !publicOnly && !spec.blind && event.kind === "message"
        const [scope, state, attached] = await Promise.all([
          event.kind === "message" || event.kind === "file" || event.kind === "app" ? watch.scope(room.id) : undefined,
          readFiles ? watch.state(room.id) : undefined,
          readFiles && !chain.length ? mentions.read(event.message, omitPath) : undefined,
        ])
        const permission = scope && watchPermissions(scope, duckId)
        if (event.kind === "file" && !permission?.(event.change.path)?.wake) {
          throw new CommandError("revoked", "The file no longer wakes this duck.")
        }
        const permitted = event.kind === "app"
          ? { ...event, changes: event.changes.filter(({ path }) => permission?.(path)?.wake) }
          : event
        if (event.kind === "app" && event.changes.length && permitted.kind === "app" && !permitted.changes.length) {
          throw new CommandError("revoked", "These changes no longer wake this duck.")
        }
        return turnInput(spec, permitted, {
          publicInput: opted.input ?? wake?.input,
          watch: scope?.watch,
          mentions: attached,
          files: state?.files.filter(({ path }) => permission?.(path)?.context),
          omitPath,
          addressed: addressed(spec),
          change: !publicOnly && !spec.blind && event.kind === "file" && permission?.(event.change.path)?.context
            ? await changeContext(room.id, event) : undefined,
        })
      }

      // What a hand-off from this turn hands on: the event it is answering.
      running.set(conversationId, { event, room, specs, delivery })
      const report = await session.run({
        roomId: room.id,
        duckId,
        spec: () => specFor(room.id, duckId),
        origin: event,
        lane,
        protectedTurn,
        answerTo: selected ? { messageId: event.id, duckId, actions: [] } : undefined,
        logEpoch,
        threadRoot: message?.threadRoot,
        ref: `${event.id}:${duckId}`,
        authorize: () => authorizeConversation(room.id, duckId, logEpoch),
        async before(spec) {
          speaker = spec
          began = true
          await mailbox.start(delivery.id)
          trace.note(conversationId, "routed", `event routed · ${why}`)
          clock.start(conversationId, startedAt)
          const input = await inputFor(spec, true)
          opted = await hooks.emit("duck.wake", { spec, event, input })
          return !opted.drop
        },
        async instruction(spec, omitPath) {
          const [instruction, digest, shown] = await Promise.all([
            inputFor(spec, false, omitPath), spec.blind ? "" : digestFor(room.id, specs), picturesFor(spec),
          ])
          return { instruction, digest, pictures: shown }
        },
      })
      running.delete(conversationId)
      // The app is closing and this turn never began: its row stays queued, and the next start runs it.
      if (closed && !began && delivery.resumable) return
      await mailbox.settle(delivery.id, {
        state: opted.drop ? "dropped" : report.outcome.status,
        hook: hookAnswer(opted),
        tokens: report.outcome.tokens,
        costUsd: report.outcome.costUsd,
        timings: { ...report.timings, started: startedAt },
      })
      if (!speaker || opted.drop) return
      log.info("ducks", "turn settled", {
        duck: duckId, promptChars: report.promptChars, inputChars: report.inputChars, ...report.timings,
      })
      const said = report.parts.map(partText).filter(Boolean).join("\n")
      const heard = said ? routeSpoken({ speaker, text: said, specs, chain: next }) : []
      const extras = routeWakes([...(opted.wake ?? []), ...report.wakes], { room, specs, chain: next })
      await together([...extras, ...heard].map((recipient) =>
        fire(event, room, specs, next, recipient, startedAt, undefined, delivery.id)))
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
      const groups = await Promise.all(CLIENT_DOCUMENT_KINDS.map((kind) => documents.list(kind)))
      return {
        ...SESSION_FEATURES,
        roomId,
        documents: groups.flat().filter((document) => inRoom(document, roomId)).map(clientDocument),
        ...registrationsOf(),
        storageMode: mode,
        pictures: pictures.available,
        ...(paths && { home: homedir(), definitionFolder: ownDefinitionFolder(paths) }),
      }
    }

    /** What the host registered, as the client reads it: no capability is hardcoded (§3, §6, §11). */
    function registrationsOf() {
      const tables = plugins.registrations()
      const owners = new Map(plugins.plugins().flatMap((plugin) =>
        plugin.registers.capabilities.map((id) => [id, plugin.id] as const),
      ))
      const capabilities: RegisteredCapability[] = Object.values(tables.capabilities)
        .map((capability) => ({
          ...CapabilityContributionsSchema.parse(capability),
          pluginId: owners.get(capability.id),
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
        generation: plugins.generation,
        views: viewsOf(),
      }
    }

    /** The prebuilt browser module each plugin ships, and the tab types it draws (§6). */
    function viewsOf(): PluginViewRef[] {
      const views: PluginViewRef[] = []
      for (const plugin of plugins.plugins()) {
        const path = plugin.manifest.view
        if (path === undefined) continue
        const { tabTypes, capabilities } = plugin.registers
        if (!tabTypes.length && !capabilities.some((id) => {
          const entry = tables.capabilities[id]
          return entry?.settingsEditor || entry?.panels?.length || entry?.editorExtensions?.length
        })) continue
        views.push({ pluginId: plugin.id, path, origin: plugin.origin, generation: plugin.generation, tabTypes: [...tabTypes] })
      }
      return views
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
      deliveries: mailbox,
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
        await registry.installBundled()
        // The channels made before a plugin was there get the tabs it gives every channel (§6).
        await Promise.all((await rooms.channels()).map((room) => openChannelTabs(room.id)))
        resume(waiting.splice(0))
        return loaded
      },

      async resume() {
        for (const expired of waits.expire(now())) {
          log.warn("tools", "a parked call outlived its deadline and is forgotten", {
            callId: expired.callId,
          })
        }
        await watch.pruneChanges(now() - REACTION_RECORD_TTL_DAYS * 24 * 60 * 60 * 1000)
        await mailbox.prune()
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

      async idle() {
        await commands.idle()
        while (deliveries.size) await Promise.all(deliveries)
        await queue.idle()
      },

      close() {
        if (closed) return
        closed = true
        clients.closeAll()
        queue.close()
        plugins.unloadAll()
        held?.release()
      },
    }
  }
}

/** What made a delivery the event itself asked for (§4). */
function causeOf(event: WakeEvent): DeliveryCause {
  switch (event.kind) {
    case "message":
      return "person"
    case "file":
    case "app":
      return "file"
    case "schedule":
      return "routine"
    case "turn":
      return "duck"
    case "call":
    case "action":
    case "comment":
      return "call"
  }
}

/** What a `duck.wake` handler answered, as the delivery keeps it (§2, §8). */
function hookAnswer(draft: { drop?: boolean; wake?: readonly WakeRequest[] }): {
  drop: boolean
  wake: string[]
} {
  return { drop: draft.drop === true, wake: (draft.wake ?? []).map((request) => request.duckId) }
}

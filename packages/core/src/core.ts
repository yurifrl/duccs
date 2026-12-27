import { registerDucks } from "./operations/ducks"
import { registerMarket } from "./operations/market"
import { registerProviders } from "./operations/providers"
import { type PostedMessage, registerRooms } from "./operations/rooms"
import { registerSurfaces } from "./operations/surfaces"
import { registerWorkshop } from "./operations/workshop"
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
  DOCUMENT_KINDS,
  type DocumentEnvelope,
  type DuckSpec,
  DuckSpecSchema,
  RoomSchema,
  RoomLogIndexBodySchema,
  type Engine,
  type EngineStorage,
  MAX_PARALLEL_TURNS_PER_ROOM,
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
  type WakeEvent,
  type WakeRequest,
  YOU_AUTHOR,
} from "@duck/contracts"

import {
  type CommandTable,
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
import { type RoutedWake, routeEvent, routeSpoken, routeWakes } from "./ducks/router"
import { buildDebugSnapshot } from "./debug/snapshot"
import { createDebugTrace } from "./debug/trace"
import { createDuckSession, type DuckSession } from "./ducks/session"
import { createToolPipeline } from "./ducks/tool-pipeline"
import { createWaitTable } from "./engine/waits"
import { createHookBus, type HookBus } from "./hooks/bus"
import { createLogger, describeError, type Logger } from "./log"
import { createPluginHost, type LoadReport, type PluginHost } from "./plugins/host"
import {
  checkRegistrations,
  configSchemaOf,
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
} from "@duck/contracts/settings-file"

import { openMarket } from "./market/dispatch"
import { openProviders } from "./providers/dispatch"
import { openSurfaceStore } from "./rooms/surfaces"
import { openWatchStore, watchPermissions, type WatchStore } from "./rooms/watch"
import { type DocumentStore, openDocumentStore } from "./storage/documents"
import { acquireLock, type StorageLock, StorageLockError } from "./storage/lock"
import { migrate } from "./storage/migrations"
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

export async function createCore(options: CoreOptions): Promise<Core> {
  const { engine, paths } = options
  const host = options.storage.host
  const now = options.now ?? Date.now
  const log = options.log ?? createLogger()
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

  async function assemble(held?: StorageLock): Promise<Core> {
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
    const tables: RegistrationTables = createTableSet()
    await roomLog.recover()
    const surfaces = openSurfaceStore({ documents, host })
    const registry = openDuckRegistry({ documents, capabilities: tables.capabilities })

    const hooks = createHookBus({
      log,
      ...(options.hookDeadlineMs === undefined ? {} : { deadlineMs: options.hookDeadlineMs }),
    })
    const waits = createWaitTable()
    const queue = createTurnQueue({ roomLimit: MAX_PARALLEL_TURNS_PER_ROOM })
    const clock: TurnClock = createTurnClock()
    const trace = createDebugTrace({ now })
    const reactions = openReactionStore({ host, now })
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
        const spec = await registry.get(duckId)
        if (spec === undefined) return undefined
        const grants = grantsFor(spec, catalog)
        return {
          spec,
          mounts: mountsFor(spec, { roomId, paths }),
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
      tabIds: async (roomId) => (await rooms.tabs(roomId)).map((tab) => tab.id),
      onTurn: (edge) => clients.turn(edge),
      ...(options.settings?.defaultModel === undefined
        ? {}
        : { defaultModel: options.settings.defaultModel }),
    })

    async function authorizeConversation(roomId: string, duckId: string, logEpoch?: number) {
      const [current, epoch] = await Promise.all([
        rooms.get(roomId), logEpoch === undefined ? undefined : roomLog.epoch(roomId),
      ])
      if (!current?.duckIds.includes(duckId) || epoch !== logEpoch) {
        throw new CommandError("revoked", "This conversation is no longer active.")
      }
    }
    const ports = createDuckPorts({ engine, session, waits, log, registry, roster, authorizeConversation })

    const workspaces = openWorkspaces(documents, rooms, paths.dataDir)
    const watch = openWatchStore({
      workspaces,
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

    const commands = createCommandTable(options.policy)
    const deliveries = new Set<Promise<void>>()
    let provider: MessageContextProvider | undefined

    const services: Omit<CoreServices, "ids" | "unload" | "log"> = {
      engine,
      pages: options.pages,
      watch,
      workspaces: { forDuck: workspaces.forDuck },
      access: {
        bind: workspaces.bind,
        async grants(roomId, duckId) {
          const [room, doc] = await Promise.all([rooms.get(roomId), documents.read("duck-spec", duckId)])
          if (!doc || !room?.duckIds.includes(duckId)) return
          const spec = DuckSpecSchema.safeParse(grantDocument(doc, tables.capabilities).body).data
          if (!spec || spec.id !== duckId || spec.blind || spec.enabled === false) return
          const model = spec.model ?? options.settings?.defaultModel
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
      save: openSave(tables.saveTargets, rooms, documents, surfaces),
      skills: {
        installed: async () => installedSkills(paths.skills),
        pathOf: async (name) => installedSkills(paths.skills).find((entry) => entry.name === name)?.path,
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
      installedDir: options.installedPluginsDir ?? paths.plugins,
      ...(options.bundledPluginsDir === undefined ? {} : { bundledDir: options.bundledPluginsDir }),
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
      ...(options.pluginModuleFiles === undefined
        ? {}
        : { moduleFiles: [...options.pluginModuleFiles] }),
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
    documents.subscribe((changes, retires) => clients.publish(changes.map(clientDocument), retires))

    registerDucks({ commands, registry, rooms, documents, session })
    registerMarket({ commands, market })
    registerProviders({ commands, providers, paths, documents, capabilities: tables.capabilities })
    registerRooms({
      commands, rooms, revoke: workspaces.revoke, registry, roomLog, engine, openChannelTabs,
      roster, deliver, provider: () => provider, cancel: queue.cancel,
      deleteRoom: async (roomId) => {
        const room = await rooms.get(roomId)
        if (!room) throw new Error(`no room "${roomId}"`)
        const conversations = new Set([
          ...room.duckIds.map((duckId) => conversationFor(roomId, duckId)),
          ...queue.snapshot().entries.filter((entry) => entry.roomId === roomId).map((entry) => entry.conversationId),
        ])
        for (const id of conversations) queue.cancel(id)
        await Promise.all([...conversations].map((id) => queue.idle(id)))
        await Promise.all([...conversations].map((id) => engine.reset(id)))
        await workspaces.unlinkRoom(roomId)
        const kinds = ["tab", "unread", "room-log-segment", "room-log-index", "room-watch", "surface"] as const
        const groups = await Promise.all(kinds.map((kind) => documents.list(kind)))
        const retires = groups.flat().filter((doc) => {
          const body = doc.body
          return typeof body === "object" && body !== null && "roomId" in body && body.roomId === roomId
        }).map(({ kind, id }) => ({ kind, id }))
        await documents.commit({ retires: [...retires, { kind: "room", id: roomId }] })
        await Promise.all([watch.remove(roomId), reactions.remove(roomId)])
      },
    })
    registerSurfaces({ commands, surfaces, hooks, roomLog, wake })
    registerWorkshop({ commands, registry, catalog, paths, settings: options.settings, watch, rooms, session, reactions })
    registerWorkspace({ commands, paths, watch, documents, hooks, workspaces })
    commands.on("save.run", (input) => services.save.run(input))
    commands.on("save.targets", () => ({ targets: services.save.targets() }))
    commands.on("debug.snapshot", async () =>
      buildDebugSnapshot({
        now,
        roomLimit: MAX_PARALLEL_TURNS_PER_ROOM,
        rooms,
        registry,
        queue,
        clock,
        waits,
        engine,
        trace,
        ...(options.settings?.defaultModel === undefined
          ? {}
          : { defaultModel: options.settings.defaultModel }),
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

    async function fire(
      event: WakeEvent,
      room: Room,
      specs: readonly DuckSpec[],
      chain: readonly string[],
      target: RoutedWake | WakeRequest,
      startedAt: number,
      protectedTurn?: ProtectedTurn,
    ): Promise<void> {
      const wake = "why" in target ? target : routeWakes([target], { room, specs, chain })[0]
      if (!wake) return
      const { duckId, why } = wake
      const conversationId = conversationFor(room.id, duckId)
      const message = event.kind === "message" ? event.message : undefined
      const logEpoch = message?.receipt?.logEpoch
      const selected = !chain.length && message?.deliveries?.some((item) => item.duckId === duckId)
      const next = [...chain, duckId]
      let speaker: DuckSpec | undefined
      let opted: Partial<HookDraft["duck.wake"]> = {}

      /** Resolve grants where the input is used. Only public text is ever sent to wake hooks. */
      async function inputFor(spec: DuckSpec, publicOnly: boolean, omitPath?: string): Promise<string> {
        const readFiles = !publicOnly && !spec.blind && event.kind === "message"
        const [scope, state] = await Promise.all([
          event.kind === "message" || event.kind === "file" || event.kind === "app" ? watch.scope(room.id) : undefined,
          readFiles ? watch.state(room.id) : undefined,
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
          files: state?.files.filter(({ path }) => permission?.(path)?.context),
          omitPath,
          change: !publicOnly && !spec.blind && event.kind === "file" && permission?.(event.change.path)?.context
            ? await changeContext(room.id, event) : undefined,
        })
      }

      const report = await session.run({
        roomId: room.id,
        duckId,
        origin: event,
        lane: event.kind === "message" && !chain.length ? "manual" : "routine",
        protectedTurn,
        answerTo: selected ? { messageId: event.id, duckId, actions: [] } : undefined,
        logEpoch,
        threadRoot: message?.threadRoot,
        ref: `${event.id}:${duckId}`,
        authorize: () => authorizeConversation(room.id, duckId, logEpoch),
        async before(spec) {
          speaker = spec
          trace.note(conversationId, "routed", `event routed · ${why}`)
          clock.start(conversationId, startedAt)
          const input = await inputFor(spec, true)
          opted = await hooks.emit("duck.wake", { spec, event, input })
          return !opted.drop
        },
        async instruction(spec, omitPath) {
          const [instruction, digest] = await Promise.all([
            inputFor(spec, false, omitPath), spec.blind ? "" : digestFor(room.id, specs),
          ])
          return { instruction, digest }
        },
      })
      await reactions.record({
        roomId: room.id,
        ...(event.kind === "file" ? { changeId: event.change.id } : {}),
        duckId, why,
        queue: queue.state(conversationId),
        hook: hookAnswer(opted),
        status: opted.drop ? "dropped" : report.outcome.status,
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
        fire(event, room, specs, next, recipient, startedAt)))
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
      const groups = await Promise.all(DOCUMENT_KINDS.map((kind) => documents.list(kind)))
      return {
        operations: true,
        cancellation: true,
        roomId,
        documents: groups.flat().filter((document) => inRoom(document, roomId)).map(clientDocument),
        ...registrationsOf(),
        home: homedir(),
        definitionFolder: ownDefinitionFolder(paths),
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

/** What a `duck.wake` handler answered, as the reaction record keeps it (§2, §8). */
function hookAnswer(draft: { drop?: boolean; wake?: readonly WakeRequest[] }): {
  drop: boolean
  wake: string[]
} {
  return { drop: draft.drop === true, wake: (draft.wake ?? []).map((request) => request.duckId) }
}

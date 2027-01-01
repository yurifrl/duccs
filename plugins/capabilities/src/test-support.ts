import {
  PageNamingSchema,
  type Commands,
  type CommitUnit,
  type ConversationId,
  type CoreServices,
  type DocumentKind,
  type DocumentWrite,
  type DuckCallRequest,
  type DuckInput,
  type DuckSpec,
  DuckSpecSchema,
  type Engine,
  type EngineReader,
  type ProjectPaths,
  type Renderer,
  type SaveRun,
  type StatePort,
  type StoredDocument,
  type StoredSurface,
  type Surface,
  type SurfacePort,
  SurfaceSchema,
  type SurfaceWriteInput,
  type ToolContext,
  tabTypeOf,
} from "@duck/contracts"

/**
 * The engine and the core's ports as a capability's tools use them: documents live in a map,
 * commits, duck calls, admitted turns and save runs are recorded, plugin state lives in another
 * map, and everything a tool does not touch is a stub so the fake stays a faithful
 * `CoreServices` and a contract change breaks this file, not a test.
 */
export interface FakeCore {
  services: CoreServices
  /** The documents written so far, keyed `<kind>/<id>`, as the reader returns them. */
  documents: Map<string, StoredDocument>
  /** Every commit the tools made, in order. */
  commits: CommitUnit[]
  /** Every duck call a tool asked the core to run, in order. */
  calls: DuckCallRequest[]
  /** Every turn a driver admitted, in order. */
  turns: DuckInput[]
  /** Every `save.run` the core was asked for, in order. */
  saved: SaveRun[]
  /** What a plugin wrote through `services.state`, so a test can see it. */
  stateHeld: Map<string, unknown>
}

const documentKey = (kind: DocumentKind, id: string): string => `${kind}/${id}`

/** The data folder's layout a test resolves against; nothing here touches the disk. */
const PATHS: ProjectPaths = {
  dataDir: "/home/u/Library/Application Support/DUCC",
  database: "/home/u/Library/Application Support/DUCC/duck.db",
  lock: "/home/u/Library/Application Support/DUCC/duck.lock",
  skills: "/home/u/Library/Application Support/DUCC/skills",
  plugins: "/home/u/Library/Application Support/DUCC/plugins",
  ducks: "/home/u/Library/Application Support/DUCC/ducks",
  rooms: "/home/u/Library/Application Support/DUCC/rooms",
  market: "/home/u/Library/Application Support/DUCC/market",
  pub: "/home/u/Library/Application Support/DUCC/pub",
  pictures: "/home/u/Library/Application Support/DUCC/pictures",
  configDir: "/home/u/Library/Application Support/DUCC",
  settingsFile: "/home/u/Library/Application Support/DUCC/settings.json",
}

/**
 * A `services.state` over a map, faithful to the port's JSON promise: what is written comes back
 * as a copy, so a plugin holding the value it wrote cannot see another plugin's next write (§2).
 */
function memoryState(): { port: StatePort; held: Map<string, unknown> } {
  const held = new Map<string, unknown>()
  return {
    held,
    port: {
      async get<T = unknown>(key: string): Promise<T | undefined> {
        return held.has(key) ? structuredClone(held.get(key) as T) : undefined
      },
      async set(key: string, value: unknown) {
        held.set(key, structuredClone(value))
      },
      async delete(key: string) {
        held.delete(key)
      },
      async list<T = unknown>(prefix: string) {
        return [...held.keys()]
          .filter((key) => key.startsWith(prefix))
          .sort()
          .map((key) => ({ key, value: structuredClone(held.get(key) as T) }))
      },
    },
  }
}

/**
 * A `services.surfaces` over maps (§6): versions accumulate per surface, a draft is held
 * per conversation and published as the next version by `promote`, and a read prefers the
 * draft while one is held, the way the real store does. Bytes are cloned rather than
 * hashed; no capability reads a hash, and a version's `sourceHash` is only a marker here.
 */
function memorySurfaces(): SurfacePort {
  const versions = new Map<string, StoredSurface[]>()
  const drafts = new Map<string, { surfaceId: string; input: SurfaceWriteInput }>()
  let minted = 0

  const latest = (surfaceId: string): StoredSurface | undefined => versions.get(surfaceId)?.at(-1)

  function publish(surface: Surface, source: unknown): StoredSurface {
    const stored = { surface, source: structuredClone(source) }
    versions.set(surface.id, [...(versions.get(surface.id) ?? []), stored])
    return stored
  }

  function nextVersion(surfaceId: string, input: SurfaceWriteInput): StoredSurface {
    const current = latest(surfaceId)
    if (current === undefined) throw new Error(`no surface "${surfaceId}" to write`)
    return publish(
      {
        ...current.surface,
        version: current.surface.version + 1,
        sourceHash: `sha256:${current.surface.version + 1}`,
        ...(input.title === undefined ? {} : { title: input.title }),
      },
      input.source,
    )
  }

  return {
    async create(input) {
      minted += 1
      return publish(
        SurfaceSchema.parse({
          id: `surface-${minted}`,
          roomId: input.roomId,
          ownerDuckId: input.duckId,
          renderer: input.renderer,
          placement: input.placement,
          ...PageNamingSchema.parse(input),
          title: input.title ?? "Untitled",
          version: 1,
          sourceHash: "sha256:1",
          ...(input.frame === undefined ? {} : { frame: input.frame }),
        }),
        input.source,
      )
    },
    async write(surfaceId, input) {
      return nextVersion(surfaceId, input)
    },
    async draft(conversationId, surfaceId, input) {
      const current = latest(surfaceId)
      if (current === undefined) throw new Error(`no surface "${surfaceId}" to draft`)
      drafts.set(conversationId, { surfaceId, input })
      return {
        surface: {
          ...current.surface,
          ...(input.title === undefined ? {} : { title: input.title }),
          draft: { sourceHash: "sha256:draft", at: 0 },
        },
        source: structuredClone(input.source),
      }
    },
    async promote(conversationId) {
      const held = drafts.get(conversationId)
      if (held === undefined) return []
      drafts.delete(conversationId)
      nextVersion(held.surfaceId, held.input)
      return []
    },
    async read(surfaceId, version) {
      if (version !== undefined) {
        return versions.get(surfaceId)?.find((stored) => stored.surface.version === version)
      }
      const current = latest(surfaceId)
      if (current === undefined) return undefined
      const held = [...drafts.values()].find((draft) => draft.surfaceId === surfaceId)
      if (held === undefined) return current
      return {
        surface: {
          ...current.surface,
          ...(held.input.title === undefined ? {} : { title: held.input.title }),
          draft: { sourceHash: "sha256:draft", at: 0 },
        },
        source: structuredClone(held.input.source),
      }
    },
    async versions(surfaceId) {
      return (versions.get(surfaceId) ?? []).map((stored) => stored.surface)
    },
    async list(roomId) {
      const shown: StoredSurface[] = []
      for (const held of versions.values()) {
        const current = held.at(-1)
        if (current !== undefined && current.surface.roomId === roomId) shown.push(current)
      }
      return shown
    },
    async listTabs(roomId) {
      const tabs = await this.list(roomId)
      return tabs
        .filter((stored) => stored.surface.placement === "tab")
        .map((stored) => ({
          tabId: `tab_${stored.surface.id}`,
          title: stored.surface.title,
          type: tabTypeOf(stored.surface.renderer),
          renderer: stored.surface.renderer,
          surfaceId: stored.surface.id,
          ownerDuckId: stored.surface.ownerDuckId,
          version: stored.surface.version,
        }))
    },
  }
}

/** What a test can hand the fake beyond the documents it seeds. */
export interface FakeCoreOptions {
  /** The save targets the app registered, which the fake port refuses every other id beyond (§10). */
  saveTargets?: string[]
  /**
   * The renderer core halves the host loaded, reachable the way a canvas reaches one:
   * by the renderer id it draws with (§6).
   */
  renderers?: Renderer[]
}

export function fakeCore(seed: DocumentWrite[] = [], options: FakeCoreOptions = {}): FakeCore {
  const documents = new Map<string, StoredDocument>()
  const commits: CommitUnit[] = []
  const calls: DuckCallRequest[] = []
  const turns: DuckInput[] = []
  const saved: SaveRun[] = []
  const { port: state, held: stateHeld } = memoryState()
  let version = 0

  const write = (document: DocumentWrite): void => {
    version += 1
    documents.set(documentKey(document.kind, document.id), {
      kind: document.kind,
      id: document.id,
      version,
      body: document.body,
    })
  }

  for (const document of seed) write(document)

  const reader: EngineReader = {
    async entries(_conversationId: ConversationId) {
      return []
    },
    async live() {
      return { text: "", calls: [], running: false }
    },
    async diagnostics() {
      return { running: false, nestedCalls: 0, compactions: 0 }
    },
    async pending() {
      return []
    },
    async idle() {},
    async document(kind: DocumentKind, id: string) {
      return documents.get(documentKey(kind, id))
    },
    async documents(kind: DocumentKind) {
      return { items: [...documents.values()].filter((document) => document.kind === kind) }
    },
  }

  const engine: Engine = {
    async configure() {},
    async submit() {},
    async commit(unit: CommitUnit) {
      commits.push(unit)
      for (const document of unit.documents ?? []) write(document)
      for (const retire of unit.retires ?? []) documents.delete(documentKey(retire.kind, retire.id))
    },
    async signal() {},
    async reset() {},
    watch() {
      return () => {}
    },
    async resume() {},
    reader,
  }

  /** The room's specs, parsed: the same shape the real roster answers with (§3). */
  const roster = (): DuckSpec[] => {
    const specs: DuckSpec[] = []
    for (const document of documents.values()) {
      if (document.kind !== "duck-spec") continue
      const parsed = DuckSpecSchema.safeParse(document.body)
      if (parsed.success) specs.push(parsed.data)
    }
    return specs
  }

  /**
   * The registrations the host would have resolved. A test that needs a save target names it here,
   * and the fake save port refuses every other id the way the core does (§10).
   */
  const ids = {
    drivers: [],
    tools: [],
    capabilities: [],
    renderers: [],
    tabTypes: [],
    triggers: [],
    promptSections: [],
    saveTargets: options.saveTargets ?? [],
    marketSources: [],
    providers: [],
    hooks: [],
    tasks: [],
  }

  const commands: Commands = {
    define() { throw new Error("no operation registration in this test") },
    register() {
      throw new Error("no command registration in this test")
    },
  }

  return {
    services: {
      ids,
      paths: PATHS,
      engine,
      watch: {
        lists: async () => [],
        onListsChanged: () => () => {},
        setList: async () => {},
        state: async () => ({ files: [] }),
        saveState: async () => {},
        openCard: async () => "card-1",
        settleCard: async () => {},
        noteDigest: async () => {},
        report: () => {},
      },
      ducks: {
        roster: async () => roster(),
        handOff: async () => ({ kind: "refused" as const, reason: "no channel agent in this test" }),
        explain: async () => {},
        async get(duckId) {
          return roster().find((spec) => spec.id === duckId)
        },
        async save(spec) {
          write({ kind: "duck-spec", id: spec.id, body: spec })
        },
        async call(request) {
          calls.push(request)
          const duck = roster().find((spec) => spec.id === request.duckId)
          if (!duck)
            return { kind: "refused", reason: `No duck with id ${request.duckId} is installed.` }
          return {
            kind: "started",
            conversationId: `${request.conversationId}>${request.duckId}`,
            name: duck.name,
          }
        },
      },
      harness: {
        open: async () => ({
          system: "",
          tools: [],
          mounts: {},
          call: async () => ({ output: "" }),
          say: () => {},
        }),
      },
      turns: {
        async run(input) {
          turns.push(input)
          return []
        },
      },
      pages: {
        file: () => "",
        page: () => "",
        publish: () => {},
        preview: () => "",
      },
      surfaces: memorySurfaces(),
      state,
      log: { debug() {}, info() {}, warn() {}, error() {} },
      commands,
      skills: {
        installed: async () => [],
        pathOf: async () => undefined,
        changed: () => {},
      },
      market: {
        sources: () => [],
        async resolve() {
          throw new Error("no market source in this test")
        },
        plugins: async () => [],
      },
      plugins: {
        async load() {
          throw new Error("no plugin loader in this test")
        },
        async unload() {},
        list: async () => [],
      },
      save: {
        targets: () => ids.saveTargets.map((id) => ({ id, name: id })),
        async run(request) {
          if (!ids.saveTargets.includes(request.target)) {
            throw new Error(`No save target is named ${request.target}, so nothing was written.`)
          }
          saved.push(request)
          return { path: `/saved/${request.target}/${request.id}.md` }
        },
      },
      renderers: {
        get: (id) => (options.renderers ?? []).find((renderer) => renderer.renderer === id),
      },
      tabTypes: { get: () => undefined },
      unload: () => {},
    },
    documents,
    commits,
    calls,
    turns,
    saved,
    stateHeld,
  }
}

/** The context one tool call is handed, over the fake core, with the fields a test cares about. */
export function callContext(core: FakeCore, overrides: Partial<ToolContext> = {}): ToolContext {
  return {
    roomId: "room-1",
    duckId: "dana",
    conversationId: "room-1/dana",
    callId: "call-1",
    config: undefined,
    mounts: {},
    progress: () => {},
    services: core.services,
    ...overrides,
  }
}

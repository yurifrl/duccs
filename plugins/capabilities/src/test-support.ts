import {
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
  type StoredDocument,
  type ToolContext,
} from "@duck/contracts"

/**
 * The engine and the core's ports as a capability's tools use them: documents live in a map,
 * commits are recorded, duck calls and admitted turns are recorded, and everything a tool does
 * not touch is a stub so the fake stays a faithful `CoreServices` and a contract change breaks
 * this file, not a test.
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
}

const documentKey = (kind: DocumentKind, id: string): string => `${kind}/${id}`

export function fakeCore(seed: DocumentWrite[] = []): FakeCore {
  const documents = new Map<string, StoredDocument>()
  const commits: CommitUnit[] = []
  const calls: DuckCallRequest[] = []
  const turns: DuckInput[] = []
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
    },
    async signal() {},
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

  /** No surface stands behind a capability's own tools in a test, so a write is refused (§6). */
  const noSurfaces = async () => {
    throw new Error("no surfaces in this test")
  }

  return {
    services: {
      ids: {
        drivers: [],
        tools: [],
        capabilities: [],
        ducks: [],
        renderers: [],
        tabTypes: [],
        triggers: [],
        promptSections: [],
        saveTargets: [],
        marketSources: [],
        hooks: [],
        tasks: [],
      },
      engine,
      watch: {
        projectRoot: "/project",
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
        async call(request) {
          calls.push(request)
          const duck = roster().find((spec) => spec.id === request.duckId)
          if (!duck) return { kind: "refused", reason: `No duck with id ${request.duckId} is installed.` }
          return {
            kind: "started",
            conversationId: `${request.conversationId}>${request.duckId}`,
            name: duck.name,
          }
        },
      },
      turns: {
        async run(input) {
          turns.push(input)
          return []
        },
      },
      pages: { file: () => "", page: () => "", publish: () => {} },
      surfaces: {
        create: noSurfaces,
        write: noSurfaces,
        draft: noSurfaces,
        promote: async () => [],
        read: async () => undefined,
        versions: async () => [],
        list: async () => [],
        listTabs: async () => [],
      },
      unload: () => {},
    },
    documents,
    commits,
    calls,
    turns,
  }
}

/** The context one tool call is handed, over the fake core, with the fields a test cares about. */
export function callContext(
  core: FakeCore,
  overrides: Partial<ToolContext> = {},
): ToolContext {
  return {
    roomId: "room-1",
    duckId: "dana",
    conversationId: "room-1/dana",
    callId: "call-1",
    mounts: {},
    progress: () => {},
    services: core.services,
    ...overrides,
  }
}

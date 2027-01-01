import {
  CommandError,
  checkVersion,
  type CommandName,
  type OperationClient,
  CommandNameSchema,
  directWith,
  COMMAND_PAYLOAD_SCHEMAS,
  type CommandPayloads,
  type DebugAgent,
  type DebugSnapshot,
  type DocumentEnvelope,
  type DocumentKind,
  type DuckSpec,
  DuckSpecSchema,
  InstalledSkillSchema,
  isChannel,
  isEnabled,
  MAX_PARALLEL_TURNS_PER_ROOM,
  MAX_PATH_CHOICES,
  MAX_TREE_FILES,
  type Message,
  markIdsOf,
  MessageSchema,
  messageDigest,
  RoomLogIndexBodySchema,
  MODEL_DRIVER_ID,
  type PathChoice,
  pictureType,
  type ProviderKey,
  type Room,
  requireChannel,
  roomLabel,
  RoomSchema,
  roomsInOrder,
  SurfaceSchema,
  type Tab,
  TabSchema,
  updatedPage,
  updatedRoomLayout,
  tabNameOf,
  type WatchList,
  WatchListSchema,
  SYSTEM_AUTHOR,
  YOU_AUTHOR,
  WIRE_VERSION,
  type WireEvent,
  type WatchEntry,
  type WatchTree,
} from "@duck/contracts"
import { z } from "zod"

import {
  MOCK_CAPABILITIES,
  MOCK_DOCUMENTS,
  MOCK_FOUND_PROVIDERS,
  MOCK_HOME,
  MOCK_MARKET_ENTRIES,
  MOCK_PATHS,
  MOCK_SAVED,
  MOCK_PROVIDERS,
  MOCK_PROVIDER_SOURCES,
  MOCK_REGISTRY_ENTRIES,
  MOCK_SETTINGS,
  MOCK_TAB_TYPES,
  MOCK_WATCHES,
  mockDuckSpec,
  roomLogIndexBody,
} from "./fixture"
import type { Link, LinkState, Reply } from "@duck/client"

/** The mark a sample entry carries when it names more than one file (§6). */
const GLOB_MARK = /[*?[\]{}!]/

/** A sample entry's static prefix: what sits before the first segment that matches anything (§6). */
function prefixOf(path: string): string {
  const segments = path.split("/")
  const magic = segments.findIndex((segment) => GLOB_MARK.test(segment))
  return magic < 0 ? path : segments.slice(0, magic).join("/")
}

/** `~/…` as the mock's own disk spells paths: the demo home its sample files sit under (§6, §7). */
function expandHome(typed: string): string {
  if (typed === "~") return MOCK_HOME
  return typed.startsWith("~/") ? `${MOCK_HOME}${typed.slice(1)}` : typed
}

/** The folders the sample file list implies, so a typed prefix can be drilled into (§7). */
const MOCK_FOLDERS: readonly string[] = (() => {
  const folders = new Set<string>()
  for (const path of MOCK_PATHS) {
    const segments = path.split("/")
    for (let at = 2; at < segments.length; at += 1) folders.add(segments.slice(0, at).join("/"))
  }
  return [...folders].sort()
})()

/**
 * A stand-in for the core, for tests and for running the app with no engine
 * behind it (§11). It holds the fixture documents in memory, answers every
 * command the wire names with the reply shape the core would, and pushes a
 * `patch` after each write — so the client's whole path, snapshot, reply and
 * patch, runs against it exactly as it runs against the core.
 *
 * It also carries the one control no core needs: `simulateSave`, the watcher's
 * file event (§4), because a mock has no watcher to fire one.
 */
type Held = DocumentEnvelope

const clone = (documents: readonly DocumentEnvelope[]): Map<string, Held> => {
  const held = new Map<string, Held>()
  for (const document of documents) held.set(`${document.kind}/${document.id}`, { ...document })
  return held
}

/** How long the mock's watcher waits before the duck answers a save, in ms. */
export const MOCK_SAVE_REPLY_MS = 700

/** The bodies this module reads back out of its own documents. */
const SegmentBodySchema = z.object({
  roomId: z.string(),
  index: z.number().int().nonnegative(),
  messages: z.array(MessageSchema),
})
type SegmentBody = z.infer<typeof SegmentBodySchema>

const WatchBodySchema = z.object({ roomId: z.string(), watch: WatchListSchema })

export type MockLink = Link & Pick<OperationClient, "invoke"> & {
  /** The watcher's one event: an edit card, an unread mark, then a duck answer. */
  simulateSave(roomId: string): void
}

export function openMock(
  onEvent: (event: WireEvent) => void,
  onState: (state: LinkState, detail?: string) => void,
): MockLink {
  onState("connecting")

  const documents = clone(MOCK_DOCUMENTS)
  for (const [roomId, paths] of Object.entries(MOCK_WATCHES)) {
    const watch: Held = {
      kind: "room-watch",
      id: `room-watch/${roomId}`,
      version: 1,
      body: { roomId, watch: { roomId, paths } },
    }
    documents.set(`${watch.kind}/${watch.id}`, watch)
  }
  /** Each duck's spec versions in save order, so `duck.versions` has an answer (§3). */
  const history = new Map<string, DuckSpec[]>()
  for (const document of MOCK_DOCUMENTS) {
    if (document.kind !== "duck-spec") continue
    const spec = DuckSpecSchema.safeParse(document.body)
    if (spec.success && !history.has(spec.data.id)) history.set(spec.data.id, [spec.data])
  }
  /** The mock's one workspace: the files the watch lists name, with text to read (§7, §10). */
  const files = new Map<string, string>(MOCK_PATHS.map((path) => [path, `// ${path}\n`]))
  // The settings document and the registry entries the person installed, so a control on the
  // providers page changes what the next read answers instead of doing nothing (§3, §11).
  let stored = MOCK_SETTINGS
  const installed = new Set<string>()
  // Preview only needs to know whether a control was used. Discard the typed value.
  const keyIds = new Set<string>()
  const recordKey = ({ provider, value }: { provider: string; value: string | null }) => {
    if (value === null) keyIds.delete(provider)
    else keyIds.add(provider)
  }
  /** The variable a sample engine provider would fall back to, as the core's own rows name it (§3, §11). */
  const sampleKeyEnv: Record<string, string> = {
    openrouter: "OPENROUTER_API_KEY",
    gemini: "GEMINI_API_KEY",
  }

  /** Where a sample provider's key stands: saved by the person, in the environment, or nowhere (§11). */
  const sampleKey = async (providerId: string): Promise<ProviderKey> => {
    if (keyIds.has(providerId)) return { saved: true }
    const source = sampleKeyEnv[providerId]
    return source === undefined ? { saved: false } : { saved: false, source }
  }
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let closed = false
  let counter = 0

  const all = (): DocumentEnvelope[] => [...documents.values()]

  const deliver = () => {
    if (closed) return
    onState("live")
    onEvent({
      v: WIRE_VERSION,
      type: "snapshot",
      payload: {
        documents: all(),
        views: [],
        capabilities: MOCK_CAPABILITIES,
        tabTypes: MOCK_TAB_TYPES,
        renderers: [],
        home: MOCK_HOME,
        definitionFolder: `${MOCK_HOME}/.config/ducc/ducks`,
      },
    })
  }

  const held = (kind: DocumentKind, id: string) => documents.get(`${kind}/${id}`)

  /** One document as this write leaves it: the body it carries, a version past the last. */
  const wrote = (kind: DocumentKind, id: string, body: unknown): Held => ({
    kind,
    id,
    version: (held(kind, id)?.version ?? 0) + 1,
    body,
  })

  /** One event for several writes; a `patch` carries written documents only. */
  const commitAll = (changes: readonly Held[]) => {
    if (changes.length === 0) return
    for (const change of changes) documents.set(`${change.kind}/${change.id}`, change)
    onEvent({ v: WIRE_VERSION, type: "patch", payload: { changes: [...changes] } })
  }

  const commit = (kind: DocumentKind, id: string, body: unknown) => {
    commitAll([wrote(kind, id, body)])
  }

  const roomBody = (roomId: string) => {
    const body = held("room", roomId)?.body
    const room = RoomSchema.safeParse(body)
    return room.success ? room.data : undefined
  }

  const rooms = (): Room[] =>
    all().flatMap((document) => {
      if (document.kind !== "room") return []
      const room = RoomSchema.safeParse(document.body)
      return room.success ? [room.data] : []
    })

  const ducks = (): DuckSpec[] =>
    all().flatMap((document) => {
      if (document.kind !== "duck-spec") return []
      const spec = DuckSpecSchema.safeParse(document.body)
      return spec.success ? [spec.data] : []
    })

  /** The sample debug snapshot: every room's ducks, with a few active states so the views draw without a core (§8). */
  const debugSnapshot = (): DebugSnapshot => {
    const specs = new Map(ducks().map((spec) => [spec.id, spec]))
    const agents: DebugAgent[] = []
    for (const room of rooms()) {
      for (const duckId of room.duckIds) {
        const spec = specs.get(duckId)
        if (spec === undefined) continue
        const model = spec.model
        agents.push({
          conversationId: `${room.id}#${duckId}`,
          roomId: room.id,
          roomName: roomLabel(room, (id) => specs.get(id)?.name),
          duckId,
          duckName: spec.name,
          ...(model === undefined ? {} : { model: `${model.provider}/${model.model}` }),
          queue: "idle",
          phase: "idle",
          timeoutMs: spec.limits.turnTimeoutMs,
          timings: {},
          live: { textLength: 0, calls: [], running: false },
          engine: { running: false, nestedCalls: 0, compactions: 0 },
          waits: [],
          trace: [],
        })
      }
    }
    // A few active sample agents, so the debug views show every state in the sample build: a
    // model request that has not answered yet, a running tool, a parked call and a queued turn.
    const stamp = Date.now()
    const model = agents[0]
    if (model !== undefined) {
      model.queue = "running"
      model.phase = "model"
      model.startedAt = stamp - 104_000
      model.timeoutMs = 120_000
      model.timings = { event: stamp - 104_000, routed: stamp - 103_600, submitted: stamp - 103_400 }
      model.live = { textLength: 0, calls: [], running: true }
      model.engine = { running: true, turns: 0, generationAttempt: 2, nestedCalls: 0, compactions: 0 }
      model.trace = [
        { at: stamp - 104_000, source: "routed", text: "event routed · message posted in #one-pass" },
        { at: stamp - 103_400, source: "engine", text: `submitted to engine · ${model.model ?? "default model"}` },
        { at: stamp - 103_300, source: "provider", text: "provider refused the turn (model_error: 503) — retry 1" },
      ]
    }
    const tool = agents[1]
    if (tool !== undefined) {
      tool.queue = "running"
      tool.phase = "tool"
      tool.startedAt = stamp - 12_000
      tool.timeoutMs = 120_000
      tool.timings = { event: stamp - 12_000, routed: stamp - 11_800, submitted: stamp - 11_700, firstToken: stamp - 11_500 }
      tool.live = {
        textLength: 84,
        calls: [{ callId: "call-1", name: "grep_files", state: "running" }],
        running: true,
      }
      tool.engine = { running: true, turns: 1, generationAttempt: 1, nestedCalls: 0, compactions: 0 }
      tool.trace = [
        { at: stamp - 12_000, source: "routed", text: "event routed · message posted in #one-pass" },
        { at: stamp - 11_980, source: "engine", text: `submitted to engine · ${tool.model ?? "default model"}` },
        { at: stamp - 11_500, source: "engine", text: "first token · 84 char(s)" },
        { at: stamp - 11_400, source: "engine", text: "first call · grep_files" },
        { at: stamp - 11_300, source: "tool", text: "grep_files started" },
      ]
    }
    const parked = agents[2]
    if (parked !== undefined) {
      parked.queue = "running"
      parked.phase = "parked"
      parked.startedAt = stamp - 192_000
      parked.timeoutMs = 120_000
      parked.timings = { event: stamp - 192_000, routed: stamp - 191_700, submitted: stamp - 191_500, firstToken: stamp - 191_000, firstCall: stamp - 190_800 }
      parked.live = {
        textLength: 120,
        calls: [{ callId: "call-2", name: "wait_for_save", state: "waiting" }],
        running: true,
      }
      parked.engine = { running: true, turns: 1, generationAttempt: 1, nestedCalls: 0, compactions: 0 }
      parked.waits = [{ callId: "call-2", name: "wait_for_save", until: stamp + 110_000 }]
      parked.trace = [
        { at: stamp - 192_000, source: "routed", text: "event routed · message posted in #files" },
        { at: stamp - 191_980, source: "engine", text: `submitted to engine · ${parked.model ?? "default model"}` },
        { at: stamp - 190_800, source: "tool", text: "wait_for_save started" },
        { at: stamp - 190_700, source: "tool", text: "wait_for_save parked" },
      ]
    }
    const queued = agents[3]
    if (queued !== undefined) {
      queued.queue = "queued"
      queued.phase = "queued"
      queued.startedAt = stamp - 2_000
      queued.timings = { event: stamp - 2_000, routed: stamp - 1_990 }
      queued.trace = [
        { at: stamp - 2_000, source: "routed", text: "event routed · message posted in #one-pass" },
        { at: stamp - 1_990, source: "core", text: "waiting for a room slot" },
      ]
    }

    // One message of the sample channel, routed by its own agent: the check picked one duck and
    // passed over the rest, and a second duck was handed the message and waits for a place.
    const routes: DebugSnapshot["routes"] = [
      {
        eventId: "sample-route",
        roomId: agents[0]?.roomId ?? "sample",
        roomName: agents[0]?.roomName ?? "sample",
        at: stamp - 4_000,
        text: "make me a page that shows two pointers walking a sorted array",
        steps: [
          {
            id: "s1", duckId: "channel", duckName: agents[0]?.roomName ?? "sample", cause: "person",
            why: "the channel decides who answers", state: "ok",
            decision: { certainty: 0.6, scores: { html: 0.92, canvas: 0.64, duck: 0.55, structures: 0.23, docs: 0.04, channel: 0.41 } },
          },
          { id: "s2", duckId: "html", duckName: "HTML Duck", cause: "channel", causedBy: "s1", why: "the channel handed it the message", state: "running" },
          { id: "s3", duckId: "canvas", duckName: "Canvas Duck", cause: "channel", causedBy: "s1", why: "the channel handed it the message", state: "queued", hold: "about to start" },
        ],
      },
    ]

    return { generatedAt: stamp, roomLimit: MAX_PARALLEL_TURNS_PER_ROOM, agents, routes }
  }

  /**
   * The sample list as the files tab draws it (§6). The sample data has no disk behind it, so an
   * entry's kind and the files it covers are read from the sample file list; the core reads both
   * from the disk instead.
   */
  const mockTree = (roomId: string): WatchTree => {
    const entries: WatchEntry[] = (watchOf(roomId)?.paths ?? []).map((path) => {
      const prefix = prefixOf(path)
      const glob = prefix !== path
      const covers = [...files.keys()].filter((file) => file.startsWith(`${prefix}/`))
      const kind: WatchEntry["kind"] = glob
        ? "glob"
        : MOCK_PATHS.some((file) => file.startsWith(`${path}/`))
          ? "folder"
          : "file"
      const listed = kind === "file" ? [path] : covers
      return {
        path,
        kind,
        folder: glob ? prefix : path.replace(/\/[^/]*$/, "") || "/",
        files: listed.slice(0, MAX_TREE_FILES).map((file) => {
          const saved = MOCK_SAVED[file]
          return saved === undefined ? { path: file } : { path: file, at: saved }
        }),
        total: listed.length,
      }
    })
    return { roomId, entries }
  }

  const tabsOf = (roomId: string): Tab[] => {
    const tabs: Tab[] = []
    for (const document of all()) {
      if (document.kind !== "tab") continue
      const tab = TabSchema.safeParse(document.body)
      if (tab.success && tab.data.roomId === roomId) tabs.push(tab.data)
    }
    return tabs
  }

  const watchOf = (roomId: string): WatchList | undefined => {
    const watch = WatchBodySchema.safeParse(held("room-watch", `room-watch/${roomId}`)?.body)
    return watch.success ? watch.data.watch : undefined
  }

  /** The room's one segment, found by its own body rather than by its id text (§12). */
  const segmentOf = (roomId: string): { document: Held; body: SegmentBody } | undefined => {
    let found: { document: Held; body: SegmentBody } | undefined
    for (const document of all()) {
      if (document.kind !== "room-log-segment") continue
      const segment = SegmentBodySchema.safeParse(document.body)
      if (!segment.success || segment.data.roomId !== roomId) continue
      if (found !== undefined && found.body.index >= segment.data.index) continue
      found = { document, body: segment.data }
    }
    return found
  }

  const messagesOf = (roomId: string): Message[] => segmentOf(roomId)?.body.messages ?? []

  const epochOf = (roomId: string) => {
    const index = RoomLogIndexBodySchema.safeParse(held("room-log-index", `room-log-index/${roomId}`)?.body)
    return index.success ? index.data.logEpoch ?? 0 : 0
  }

  /** The segment and the index that lists it, written together so a reader never lags (§12). */
  const logWrites = (roomId: string, messages: Message[], logEpoch = epochOf(roomId)): Held[] => {
    const segment = segmentOf(roomId)
    const index = segment?.body.index ?? 1
    const id = segment?.document.id ?? `${roomId}:${index}`
    return [
      wrote("room-log-segment", id, { roomId, index, messages }),
      wrote("room-log-index", `room-log-index/${roomId}`, { ...roomLogIndexBody(roomId, index, messages), logEpoch }),
    ]
  }

  /**
   * A mark is a cursor, not a queue (§4): it says when a tab last read the room.
   * The core writes the chat's and one per tab in the commit that moves them, and deletes none.
   */
  const unreadWrites = (roomId: string, at: number): Held[] =>
    markIdsOf(tabsOf(roomId)).map((tabId) =>
      wrote("unread", `${roomId}:${tabId}`, { roomId, tabId, at }),
    )

  const roomOfSurface = (surfaceId: string): string | undefined => {
    for (const document of all()) {
      if (document.kind !== "surface") continue
      const body: unknown = document.body
      if (typeof body !== "object" || body === null || !("id" in body)) continue
      if (body.id !== surfaceId) continue
      return "roomId" in body && typeof body.roomId === "string" ? body.roomId : undefined
    }
    return undefined
  }

  const message = (roomId: string, author: string, parts: Message["parts"]): Message => {
    counter += 1
    return { id: `${roomId}-mock-${counter}`, roomId, author, at: Date.now(), parts }
  }

  /**
   * One message, committed with its segment and index; a duck's message also
   * moves every mark of the room to the moment it landed, as the core's log does (§4).
   */
  const commitMessage = (posted: Message, movesMarks: boolean): void => {
    commitAll([
      ...logWrites(posted.roomId, [...messagesOf(posted.roomId), posted]),
      ...(movesMarks ? unreadWrites(posted.roomId, posted.at) : []),
    ])
  }

  /**
   * A duck's turn as the wire streams it: the edge that opens the row, every part
   * at the slot it keeps, then the message the turn posts (§11).
   */
  const turn = (roomId: string, duckId: string, parts: Message["parts"]): void => {
    const turnId = `turn-${++counter}`
    onEvent({
      v: WIRE_VERSION,
      type: "turn",
      payload: { roomId, duckId, turnId, state: "started" },
    })
    parts.forEach((part, slot) => {
      onEvent({
        v: WIRE_VERSION,
        type: "progress",
        payload: { roomId, duckId, turnId, slot, part },
      })
    })
    commitMessage(message(roomId, duckId, parts), true)
  }

  /** Runs something a breath later, unless the transport closed first. */
  const later = (ms: number, run: () => void): void => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      if (!closed) run()
    }, ms)
    timers.add(timer)
  }

  /**
   * A message's path (§4): every duck that sees the room reads it and thinks at once, and a
   * direct message reaches its duck even when that duck sees only what is addressed to it; the
   * first answers and the rest stay silent, each leaving a little after the one before.
   */
  const simulateRead = (roomId: string): void => {
    const room = roomBody(roomId)
    const readers = ducks().filter(
      (duck) => room?.duckIds.includes(duck.id) === true && (!duck.blind || !isChannel(room)),
    )
    readers.forEach((duck, index) => {
      const turnId = `turn-${++counter}`
      const edge = (state: "started" | "settled"): void =>
        onEvent({ v: WIRE_VERSION, type: "turn", payload: { roomId, duckId: duck.id, turnId, state } })
      edge("started")
      later(900 + index * 700, () => {
        edge("settled")
        if (index === 0) {
          commitMessage(message(roomId, duck.id, [{ type: "text", text: "That one is mine. What did you expect it to do?" }]), true)
        }
      })
    })
  }

  /**
   * The watcher's path (§4): the system's edit card now, the marks each tab's cursor
   * moves to, and the duck's answer — stats, then code — a breath later.
   */
  const simulateSave = (roomId: string) => {
    const duck = roomBody(roomId)?.duckIds[0] ?? "duck"
    turn(roomId, SYSTEM_AUTHOR, [
      {
        type: "data-edit",
        data: {
          file: "main.go",
          stat: "+4 −1",
          title: "one pass, not two",
          blurb:
            "The index loop reads the array twice. The range loop hands you both on one walk, and the compiler stops you from reaching past the end.",
          hunks: [
            { kind: "hunk", text: "@@ -1,4 +1,6 @@" },
            { kind: "ctx", text: " func TwoNumberSum(array []int, target int) []int {" },
            { kind: "del", text: "-\tfor i := 0; i < len(array); i++ {" },
            { kind: "add", text: "+\tfor i, v := range array {" },
            { kind: "ctx", text: " \t\twant := target - v" },
          ],
        },
      },
    ])

    const timer = setTimeout(() => {
      timers.delete(timer)
      if (closed) return
      turn(roomId, duck, [
        {
          type: "text",
          text: "main.go changed. One walk, two lanes — the loop hands you the position and the value on the same step.",
        },
        {
          type: "data-stats",
          data: {
            items: [
              { label: "passes", value: "2 → 1" },
              { label: "lines", value: "+4 −1" },
              { label: "bounds checks", value: "0" },
            ],
          },
        },
        {
          type: "data-code",
          data: {
            lang: "go",
            file: "main.go",
            lines: [
              "for i, v := range array {",
              "    if v == target-array[i] {",
              "        return []int{i}",
              "    }",
              "}",
            ],
            notes: [{ line: 1, text: "one walk; the position rides along" }],
          },
        },
      ])
    }, MOCK_SAVE_REPLY_MS)
    timers.add(timer)
  }

  /** The one answer the mock gives a command that needs a fetched source (§9). */
  const unsourced = (command: string) => ({
    ok: false as const,
    error: {
      code: "unsupported",
      message: `${command} is not available yet: no market source is loaded`,
    },
  })

  /**
   * The answer for a command the mock cannot honestly serve: it holds documents,
   * not an engine, a prompt assembler or a source of published bytes (§8, §9).
   */
  const unanswerable = (command: string) => ({
    ok: false as const,
    error: {
      code: "unsupported",
      message: `${command} needs a core behind the socket; the mock answers documents only`,
    },
  })

  /** Only commands the fixture can serve need a mock handler (§11). */
  const handlers: {
    [K in CommandName]?: (payload: CommandPayloads[K]) => Reply<K> | Promise<Reply<K>>
  } = {
    auth: () => {
      deliver()
      return { ok: true, payload: null }
    },
    "room.list": () => ({ ok: true, payload: { rooms: roomsInOrder(rooms()) } }),
    "duck.list": () => ({ ok: true, payload: { ducks: ducks().map(({ id, name }) => ({ id, name })) } }),
    "message.list": ({ roomId, after, limit = 50 }) => {
      const messages = messagesOf(roomId)
      const start = messages.findIndex((message) => message.id === after) + 1
      return { ok: true, payload: { messages: messages.slice(start, start + limit) } }
    },
    "room.create": ({ name, duckIds }) => {
      const created = RoomSchema.safeParse({
        id: `room_${crypto.randomUUID()}`,
        name,
        // A new channel starts with the ducks that are enabled, as the core's does (§3).
        duckIds:
          duckIds ??
          ducks()
            .filter(isEnabled)
            .map((spec) => spec.id),
        fanOutPerSave: 4,
      })
      if (!created.success) {
        return {
          ok: false,
          error: { code: "invalid", message: created.error.issues[0]?.message ?? "bad room" },
        }
      }
      const room = created.data
      const opened = message(room.id, "duck", [{ type: "text", text: `#${room.name} is open.` }])
      commitAll([
        wrote("room", room.id, room),
        // The tabs every channel has by itself, as the core opens them (§6).
        ...MOCK_TAB_TYPES.filter((type) => type.channel === true).map((type) => {
          const id = `${room.id}-${type.id}`
          return wrote("tab", id, { id, roomId: room.id, type: type.id, title: type.title })
        }),
        ...logWrites(room.id, [opened]),
      ])
      return { ok: true, payload: room }
    },
    "room.direct.open": ({ duckId }) => {
      const duck = ducks().find(({ id }) => id === duckId)
      if (duck === undefined) throw new CommandError("invalid", "No such duck.")
      const opened = directWith(rooms(), duckId)
      if (opened !== undefined) return { ok: true, payload: opened }
      const room = RoomSchema.parse({
        id: `room_${crypto.randomUUID()}`,
        kind: "direct",
        name: duck.name,
        duckIds: [duckId],
        fanOutPerSave: 4,
      })
      commit("room", room.id, room)
      return { ok: true, payload: room }
    },
    "room.open": ({ roomId }) => {
      commitAll(unreadWrites(roomId, Date.now()))
      // The room's documents are already in the store; the snapshot is the
      // answer the contract names, and re-reading it cannot drift (§11).
      deliver()
      return { ok: true, payload: null }
    },
    "room.read": ({ roomId }) => {
      // Reading moves the chat's mark and each tab's to now; the patch carries the cursors (§4).
      commitAll(unreadWrites(roomId, Date.now()))
      return { ok: true, payload: null }
    },
    "room.delete": ({ roomId }) => {
      const retires = all().filter((doc) => doc.kind === "room" && doc.id === roomId ||
        typeof doc.body === "object" && doc.body !== null && "roomId" in doc.body && doc.body.roomId === roomId)
        .map(({ kind, id }) => ({ kind, id }))
      for (const item of retires) documents.delete(`${item.kind}/${item.id}`)
      onEvent({ v: WIRE_VERSION, type: "patch", payload: { changes: [], retires } })
      return { ok: true, payload: null }
    },
    "room.clear": ({ roomId }) => {
      commitAll(logWrites(roomId, [], epochOf(roomId) + 1))
      return { ok: true, payload: null }
    },
    "room.layout.set": (update) => {
      const room = roomBody(update.roomId)
      if (!room) throw new CommandError("unknown-room", "No room with that id")
      const layout = updatedRoomLayout(room, update)
      commit("room", room.id, { ...room, layout })
      return { ok: true, payload: { revision: layout.revision } }
    },
    "room.settings.set": ({ roomId, settings }) => {
      const room = roomBody(roomId)
      if (!room) throw new CommandError("unknown-room", "No room with that id")
      const next: Room = { ...requireChannel(room), ...settings }
      commit("room", room.id, next)
      return { ok: true, payload: next }
    },
    "room.roster.add": ({ roomId, duckId }) => {
      const room = roomBody(roomId)
      if (room === undefined) {
        return { ok: false, error: { code: "unknown-room", message: "no room with that id" } }
      }
      const next: Room = {
        ...requireChannel(room),
        duckIds: room.duckIds.includes(duckId) ? room.duckIds : [...room.duckIds, duckId],
      }
      commitAll([wrote("room", roomId, next)])
      return { ok: true, payload: next }
    },
    "room.roster.remove": ({ roomId, duckId }) => {
      const room = roomBody(roomId)
      if (room === undefined) {
        return { ok: false, error: { code: "unknown-room", message: "no room with that id" } }
      }
      const next: Room = { ...requireChannel(room), duckIds: room.duckIds.filter((id) => id !== duckId) }
      commit("room", roomId, next)
      return { ok: true, payload: next }
    },
    "message.post": async (post) => {
      const room = roomBody(post.roomId)
      if (room === undefined) {
        return { ok: false, error: { code: "unknown-room", message: `no room "${post.roomId}"` } }
      }
      // The preview has no authenticated window, capture authority or private plugin operations.
      if (post.contextId || post.ticket) {
        throw new CommandError("unavailable", "Sharing editor context requires the local app.")
      }
      const { sendId, logEpoch } = post
      const receipt = sendId && logEpoch !== undefined
        ? { sendId, logEpoch, digest: await messageDigest(post) }
        : undefined
      if (receipt && receipt.logEpoch !== epochOf(room.id)) {
        throw new CommandError("stale", "This chat was cleared. Review the draft before sending again.")
      }
      const messages = messagesOf(room.id)
      if (receipt) {
        const prior = messages.find((item) => item.receipt?.sendId === receipt.sendId)
        if (prior && prior.receipt?.digest !== receipt.digest) {
          throw new CommandError("conflict", "This send ID already belongs to a different message.")
        }
        if (prior) return { ok: true, payload: { messageId: prior.id, logEpoch: receipt.logEpoch } }
      }
      const posted = message(room.id, YOU_AUTHOR, [{ type: "text", text: post.text }])
      if (receipt) posted.receipt = receipt
      if (post.threadRoot !== undefined) {
        const parent = messages.find(({ id }) => id === post.threadRoot)
        const root = parent?.threadRoot ? messages.find(({ id }) => id === parent.threadRoot) : parent
        if (!root || root.threadRoot) throw new CommandError("stale", "This thread no longer exists.")
        posted.threadRoot = root.id
      }
      if (post.refs !== undefined) {
        posted.refs = post.refs.map(ref => ref.kind === "picture" ? { ...ref, mediaType: pictureType(ref.id) } : ref)
      }
      // The post lands with the marks it raises, in the same patch (§4).
      commitMessage(posted, true)
      if (post.threadRoot === undefined) simulateRead(room.id)
      return { ok: true, payload: receipt ? { messageId: posted.id, logEpoch: receipt.logEpoch } : null }
    },
    "duck.get": ({ duckId }) => {
      const doc = held("duck-spec", duckId)
      const spec = ducks().find(duck => duck.id === duckId)
      return { ok: true, payload: doc && spec ? { spec, version: doc.version } : null }
    },
    "duck.save": (save) => {
      const spec = DuckSpecSchema.safeParse(save.spec)
      if (!spec.success) {
        return {
          ok: false,
          error: { code: "invalid-spec", message: spec.error.issues[0]?.message ?? "bad spec" },
        }
      }
      if (save.spec.id !== save.duckId) {
        return {
          ok: false,
          error: {
            code: "invalid-spec",
            message: `this save names duck "${save.duckId}" but carries "${save.spec.id}"`,
          },
        }
      }
      checkVersion(save.expectedVersion, held("duck-spec", save.duckId)?.version ?? 0)
      const versions = history.get(save.duckId) ?? []
      history.set(save.duckId, [...versions, spec.data])
      // A renamed tab reaches the tabs the duck already opened, as the core does (§6).
      const renamed: Held[] = []
      for (const document of all()) {
        if (document.kind !== "tab") continue
        const tab = TabSchema.safeParse(document.body)
        if (!tab.success || tab.data.pinned !== undefined || tab.data.duckId !== save.duckId) continue
        const name = tabNameOf(spec.data, tab.data.type)
        if (name === undefined || name === tab.data.title) continue
        renamed.push(wrote("tab", document.id, { ...tab.data, title: name }))
      }
      commitAll([wrote("duck-spec", save.duckId, spec.data), ...renamed])
      return { ok: true, payload: null }
    },
    "duck.versions": ({ duckId }) => ({
      ok: true,
      payload: { versions: (history.get(duckId) ?? []).map((_, index) => index + 1) },
    }),
    "duck.rollback": async ({ duckId, version, expectedVersion }) => {
      const spec = (history.get(duckId) ?? [])[version - 1]
      if (spec === undefined) {
        return {
          ok: false,
          error: { code: "unknown-version", message: `no version ${version} of duck "${duckId}"` },
        }
      }
      // A rollback is a save of an older spec, so it becomes a version too (§3).
      const saved = await answer("duck.save", { duckId, spec, expectedVersion })
      return saved.ok ? { ok: true, payload: { spec, version: expectedVersion + 1 } } : saved
    },
    "duck.export": ({ duckId }) => {
      const spec = DuckSpecSchema.safeParse(held("duck-spec", duckId)?.body)
      if (!spec.success) {
        return {
          ok: false,
          error: { code: "unknown-duck", message: `no duck "${duckId}"` },
        }
      }
      // The entry fields a catalog adds around the spec; the mock invents no author (§9).
      return {
        ok: true,
        payload: {
          spec: spec.data,
          entry: {
            name: spec.data.name,
            tagline: spec.data.title,
            description: spec.data.description,
            author: YOU_AUTHOR,
            license: "MIT",
            tags: [],
            tier: "community",
          },
        },
      }
    },
    "duck.import": () => ({
      ok: false,
      error: {
        code: "unsupported",
        message: "import is not available yet: no market source is loaded",
      },
    }),
    "duck.memory.set": ({ duckId, entries }) => {
      commit("duck-memory", duckId, { duckId, entries: [...entries] })
      return { ok: true, payload: null }
    },
    "watch.get": ({ roomId }) => ({ ok: true, payload: mockTree(roomId) }),
    "page.update": (update) => {
      const document = held("tab", update.tabId)
      checkVersion(update.expectedVersion, document?.version ?? 0)
      if (!document) return { ok: false, error: { code: "unsupported", message: "Missing page" } }
      commit("tab", document.id, updatedPage(document.body, update))
      return { ok: true, payload: null }
    },
    "watch.set": (set) => {
      // The list is stored exactly as it arrived; the watcher trims nothing (§4).
      commit("room-watch", `room-watch/${set.roomId}`, {
        roomId: set.roomId,
        watch: { roomId: set.roomId, paths: [...set.paths] },
      })
      return { ok: true, payload: null }
    },
    // The sample disk is the fixture's file list and the folders above it, so a path typed the way
    // the person types it completes: what sits just below the typed prefix, folders first (§6, §7).
    "files.complete": ({ prefix }) => {
      const typed = expandHome(prefix.trim())
      const cut = typed.lastIndexOf("/")
      const parent = typed.slice(0, Math.max(cut, 0))
      const start = typed.slice(cut + 1)
      const rest = (path: string): string | undefined =>
        path.startsWith(`${parent}/`) ? path.slice(parent.length + 1) : undefined
      const below = (paths: readonly string[], kind: "folder" | "file"): PathChoice[] => {
        const choices: PathChoice[] = []
        for (const path of paths) {
          const name = rest(path)
          if (name === undefined || name.includes("/") || !name.startsWith(start)) continue
          choices.push({ path, kind })
        }
        return choices
      }
      const choices = [...below(MOCK_FOLDERS, "folder"), ...below(MOCK_PATHS, "file")]
      return { ok: true, payload: { choices: choices.slice(0, MAX_PATH_CHOICES) } }
    },
    // The mock has no native dialog to run, so it answers as if one had: the
    // two fixture paths the room is not watching yet, which is what the person
    // pressing browse would most plausibly choose (§7).
    "files.pick": ({ roomId }) => {
      const watched = watchOf(roomId)?.paths ?? []
      const paths = MOCK_PATHS.filter((path) => !watched.includes(path)).slice(0, 2)
      return { ok: true, payload: { paths } }
    },
    "file.read": ({ path }) => {
      const text = files.get(path)
      if (text === undefined) {
        return { ok: false, error: { code: "not-found", message: `no file at ${path}` } }
      }
      return { ok: true, payload: { path, text, truncated: false } }
    },
    "file.write": ({ path, text, expected }) => {
      if (expected !== undefined && (files.get(path) ?? null) !== expected) {
        return { ok: false, error: { code: "not-found", message: "File changed on disk or already exists." } }
      }
      files.set(path, text)
      return { ok: true, payload: { path, bytes: new TextEncoder().encode(text).byteLength } }
    },
    "surface.action": () => ({ ok: true, payload: { kind: "handled", version: 1 } }),
    "surface.comment": (comment) => {
      // A comment is always accepted; one on a surface the mock never saw still
      // resolves with no payload rather than failing the command (§6).
      const roomId = roomOfSurface(comment.surfaceId)
      if (roomId === undefined) return { ok: true, payload: null }
      const posted = message(roomId, YOU_AUTHOR, [{ type: "text", text: comment.text }])
      posted.refs = [{ kind: "surface", id: comment.surfaceId }]
      commitMessage(posted, false)
      return { ok: true, payload: null }
    },
    // The demo's shelf is a fixture, so listing answers from it; every command
    // that needs a fetched source says so rather than inventing one (§9).
    "market.list": ({ kind, query }) => {
      const needle = query?.trim().toLowerCase() ?? ""
      return {
        ok: true,
        payload: {
          entries: MOCK_MARKET_ENTRIES.filter(
            (entry) =>
              (kind === undefined || entry.kind === kind) &&
              (needle === "" ||
                entry.name.toLowerCase().includes(needle) ||
                entry.tagline.toLowerCase().includes(needle)),
          ),
        },
      }
    },
    // A row of the fixture's own shelf can be looked at with no source behind it; a pasted address
    // names something no fixture holds, so it keeps saying so (§9).
    "market.inspect": (target) => {
      const entry =
        "entryId" in target
          ? MOCK_MARKET_ENTRIES.find((row) => row.id === target.entryId)
          : undefined
      if (entry === undefined) return unsourced("inspect")
      return {
        ok: true,
        payload: {
          kind: entry.kind,
          name: entry.name,
          entryId: entry.id,
          commit: entry.source.ref,
          needs: [],
          ...(entry.kind === "duck" ? { spec: mockDuckSpec(entry) } : {}),
        },
      }
    },
    "market.install": () => unsourced("install"),
    "market.uninstall": () => unsourced("uninstall"),
    "market.update": () => unsourced("update"),
    // A surface's bytes live with the core's store, so the mock names the gap
    // rather than drawing an empty canvas (§6).
    "surface.versions": ({ surfaceId }) => ({
      ok: true,
      payload: {
        versions: [...documents.values()].flatMap((document) => {
          if (document.kind !== "surface") return []
          const parsed = SurfaceSchema.safeParse(document.body)
          return parsed.success && parsed.data.id === surfaceId ? [parsed.data] : []
        }),
      },
    }),
    "skill.list": () => ({
      ok: true,
      payload: {
        skills: [...documents.values()].flatMap((document) => {
          if (document.kind !== "skill") return []
          const parsed = InstalledSkillSchema.safeParse(document.body)
          return parsed.success ? [parsed.data] : []
        }),
      },
    }),
    "replay.list": () => ({ ok: true, payload: { changes: [] } }),
    "reactions.list": () => ({ ok: true, payload: { records: [] } }),
    "message.steps": () => ({ ok: true, payload: { steps: [] } }),
    "debug.snapshot": () => ({ ok: true, payload: debugSnapshot() }),
    "settings.get": () => ({ ok: true, payload: stored }),
    "providers.key.set": key => {
      recordKey(key)
      return { ok: true, payload: null }
    },
    "settings.set": async ({ settings, key }) => {
      if (key !== undefined) recordKey(key)
      stored = settings
      return { ok: true, payload: null }
    },
    // The providers the sample project has, plus whatever it installed from the registry (§3).
    "providers.list": async () => {
      const rows = [
        ...MOCK_PROVIDERS,
        ...MOCK_REGISTRY_ENTRIES.filter((entry) => installed.has(entry.id)).map((entry) => ({
          id: entry.id,
          name: entry.name,
          driver: "acp",
          status: { state: "connected" as const, line: `ACP agent · ${entry.id} acp` },
          models: [],
          custom: true,
        })),
      ]
      return {
        ok: true,
        payload: {
          // A bundled provider runs a model, so its row says where the key stands (§3, §11).
          providers: await Promise.all(
            rows.map(async (row) =>
              row.driver === MODEL_DRIVER_ID ? { ...row, key: await sampleKey(row.id) } : row,
            ),
          ),
          sources: MOCK_PROVIDER_SOURCES.map((source) =>
            source.id === "acp"
              ? { ...source, providers: [...source.providers, ...installed] }
              : source,
          ),
          keyStoreAvailable: true,
        },
      }
    },
    "providers.scan": () => ({ ok: true, payload: { providers: MOCK_FOUND_PROVIDERS } }),
    "providers.registry.search": ({ query }) => {
      const needle = query.trim().toLowerCase()
      return {
        ok: true,
        payload: {
          entries: MOCK_REGISTRY_ENTRIES.filter(
            (entry) =>
              needle === "" ||
              entry.name.toLowerCase().includes(needle) ||
              entry.description.toLowerCase().includes(needle),
          ),
        },
      }
    },
    "providers.registry.install": ({ entryId }) => {
      installed.add(entryId)
      return { ok: true, payload: null }
    },
    "providers.registry.remove": ({ entryId }) => {
      installed.delete(entryId)
      return { ok: true, payload: null }
    },
    "providers.restart": () => ({ ok: true, payload: null }),
    "providers.checkUpdate": ({ providerId }) => {
      const provider = MOCK_PROVIDERS.find((row) => row.id === providerId)
      return { ok: true, payload: provider?.version ?? { version: "0.0.0" } }
    },
    "save.targets": () => ({ ok: true, payload: { targets: [] } }),
  }

  const answer = async <K extends CommandName>(
    command: K,
    payload: CommandPayloads[K],
  ): Promise<Reply<K>> => {
    if (closed) return { ok: false, error: { code: "closed", message: "the mock is closed" } }
    try {
      return await (handlers[command]?.(payload) ?? unanswerable(command))
    } catch (error) {
      if (!(error instanceof CommandError)) throw error
      return { ok: false, error: { code: error.code, message: error.message } }
    }
  }

  const tick = setTimeout(deliver, 0)

  return {
    async invoke(id, input, signal) {
      if (signal?.aborted) return { ok: false, error: { code: "cancelled", message: "Request cancelled" } }
      const name = CommandNameSchema.safeParse(id)
      if (!name.success) return { ok: false, error: { code: "unavailable", message: "Operation unavailable in mock." } }
      const parsed = COMMAND_PAYLOAD_SCHEMAS[name.data].safeParse(input)
      if (!parsed.success) return { ok: false, error: { code: "invalid", message: "Invalid operation input." } }
      return answer(name.data, parsed.data)
    },
    request: answer,
    simulateSave,
    close() {
      closed = true
      clearTimeout(tick)
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
    },
  }
}

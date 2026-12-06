import { z } from "zod"

import {
  DuckSpecSchema,
  MessageSchema,
  RoomSchema,
  TabSchema,
  UnreadSchema,
  WatchListSchema,
  WIRE_VERSION,
  type CommandName,
  type CommandPayloads,
  type DocumentEnvelope,
  type DocumentKind,
  type DuckSpec,
  type InstallReport,
  type MarketEntryKind,
  type Message,
  type Room,
  type WireEvent,
} from "@duck/contracts"

import { MOCK_DOCUMENTS, MOCK_PATHS, MOCK_PROJECT, MOCK_WATCHES } from "./fixture"
import type { Link, LinkState, Reply } from "./socket"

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
const SegmentBodySchema = z.object({ roomId: z.string(), messages: z.array(MessageSchema) })
const IndexBodySchema = z.object({ roomId: z.string(), segments: z.array(z.string()) })

export type MockLink = Link & {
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
    const id = `room-watch/${roomId}`
    documents.set(id, {
      kind: "room-watch",
      id,
      version: 1,
      body: { roomId, paths },
    })
  }
  /** Each duck's saved specs, in save order, so `duck.versions` has an answer. */
  const history = new Map<string, DuckSpec[]>()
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
      payload: { project: MOCK_PROJECT, documents: all() },
    })
  }

  const held = (kind: DocumentKind, id: string) => documents.get(`${kind}/${id}`)

  /** One write: bump the version, keep the body, and push it as a patch. */
  const commit = (kind: DocumentKind, id: string, body: unknown) => {
    const change: Held = { kind, id, version: (held(kind, id)?.version ?? 0) + 1, body }
    documents.set(`${kind}/${id}`, change)
    onEvent({ v: WIRE_VERSION, type: "patch", payload: { changes: [change] } })
  }

  /** One event for several writes; a `patch` carries written documents only. */
  const commitAll = (changes: readonly Held[]) => {
    for (const change of changes) documents.set(`${change.kind}/${change.id}`, change)
    onEvent({ v: WIRE_VERSION, type: "patch", payload: { changes: [...changes] } })
  }

  const roomBody = (roomId: string) => {
    const body = held("room", `room/${roomId}`)?.body
    const room = RoomSchema.safeParse(body)
    return room.success ? room.data : undefined
  }

  const watchesOf = (roomId: string): string[] => {
    const watch = WatchListSchema.safeParse(held("room-watch", `room-watch/${roomId}`)?.body)
    return watch.success ? watch.data.paths : (MOCK_WATCHES[roomId] ?? [])
  }

  /** The room's log is one segment named by its index (§12); both grow together. */
  const segmentId = (roomId: string): string => {
    const index = IndexBodySchema.safeParse(held("room-log-index", `room-log-index/${roomId}`)?.body)
    return index.success && index.data.segments.length > 0
      ? index.data.segments[index.data.segments.length - 1]
      : `room-log-segment/room-log/${roomId}/0`
  }

  const messagesOf = (roomId: string): Message[] => {
    const segment = SegmentBodySchema.safeParse(held("room-log-segment", segmentId(roomId))?.body)
    return segment.success ? segment.data.messages : []
  }

  const append = (messages: readonly Message[]) => {
    const roomId = messages[0]?.roomId
    if (roomId === undefined) return
    commit("room-log-segment", segmentId(roomId), {
      roomId,
      messages: [...messagesOf(roomId), ...messages],
    })
  }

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

  const unreadFor = (roomId: string): Held => {
    const tabId = `tab/${roomId}-files`
    const tab = TabSchema.safeParse(held("tab", tabId)?.body)
    const key = tab.success ? tab.data.id : `${roomId}-files`
    return {
      kind: "unread",
      id: `unread/${roomId}/${key}`,
      version: (held("unread", `unread/${roomId}/${key}`)?.version ?? 0) + 1,
      body: { roomId, tabId: key, at: Date.now() },
    }
  }

  /**
   * The watcher's path (§4): an edit card now, an unread mark on the room's
   * files tab, and the duck's answer — stats, then code — a breath later.
   */
  const simulateSave = (roomId: string) => {
    const duck = roomBody(roomId)?.duckIds[0] ?? "duck"
    append([
      message(roomId, duck, [
        {
          type: "text",
          text: "main.go changed. One walk, two lanes — the loop hands you the position and the value on the same step.",
        },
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
      ]),
    ])
    commitAll([unreadFor(roomId)])

    const timer = setTimeout(() => {
      timers.delete(timer)
      if (closed) return
      append([
        message(roomId, duck, [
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
        ]),
      ])
    }, MOCK_SAVE_REPLY_MS)
    timers.add(timer)
  }

  const slug = (name: string): string =>
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")

  /** One handler per command, each with its own payload type: no casts (§11). */
  const handlers: { [K in CommandName]: (payload: CommandPayloads[K]) => Reply<K> } = {
    auth: () => {
      deliver()
      return { ok: true, payload: null }
    },
    "room.create": ({ name, duckIds }) => {
      const id = slug(name)
      if (id.length === 0) {
        return { ok: false, error: { code: "invalid", message: "a room needs a name" } }
      }
      const room: Room = { id, name: name.trim(), duckIds: duckIds ?? [], fanOutPerSave: 1 }
      const segment = `room-log-segment/${id}/0001`
      commitAll([
        { kind: "room", id: `room/${id}`, version: 1, body: room },
        {
          kind: "room-log-index",
          id: `room-log-index/${id}`,
          version: 1,
          body: { roomId: id, segments: [segment] },
        },
        {
          kind: "room-log-segment",
          id: segment,
          version: 1,
          body: {
            roomId: id,
            messages: [message(id, "duck", [{ type: "text", text: `#${room.name} is open.` }])],
          },
        },
      ])
      return { ok: true, payload: room }
    },
    "room.open": () => {
      // The room's documents are already in the store; the snapshot is the
      // answer the contract names, and re-reading it cannot drift (§11).
      deliver()
      return { ok: true, payload: null }
    },
    "room.read": ({ roomId }) => {
      // A patch carries written documents only, so a cleared mark arrives as the
      // snapshot this answers with (§4).
      let cleared = false
      for (const [key, document] of documents) {
        if (document.kind !== "unread") continue
        const unread = UnreadSchema.safeParse(document.body)
        if (!unread.success || unread.data.roomId !== roomId) continue
        documents.delete(key)
        cleared = true
      }
      if (cleared) deliver()
      return { ok: true, payload: null }
    },
    "room.roster.add": ({ roomId, duckId }) => {
      const room = roomBody(roomId)
      if (room === undefined) {
        return { ok: false, error: { code: "unknown-room", message: "no room with that id" } }
      }
      const next: Room = {
        ...room,
        duckIds: room.duckIds.includes(duckId) ? room.duckIds : [...room.duckIds, duckId],
      }
      commit("room", `room/${roomId}`, next)
      return { ok: true, payload: next }
    },
    "room.roster.remove": ({ roomId, duckId }) => {
      const room = roomBody(roomId)
      if (room === undefined) {
        return { ok: false, error: { code: "unknown-room", message: "no room with that id" } }
      }
      const next: Room = { ...room, duckIds: room.duckIds.filter((id) => id !== duckId) }
      commit("room", `room/${roomId}`, next)
      return { ok: true, payload: next }
    },
    "message.post": (post) => {
      const posted = message(post.roomId, "you", [{ type: "text", text: post.text }])
      if (post.threadRoot !== undefined) posted.threadRoot = post.threadRoot
      if (post.refs !== undefined) posted.refs = post.refs
      append([posted])
      return { ok: true, payload: null }
    },
    "duck.save": (save) => {
      const spec = DuckSpecSchema.safeParse(save.spec)
      if (!spec.success) {
        return {
          ok: false,
          error: { code: "invalid-spec", message: spec.error.issues[0]?.message ?? "bad spec" },
        }
      }
      const versions = history.get(save.duckId) ?? []
      history.set(save.duckId, [...versions, spec.data])
      commit("duck-spec", `duck-spec/${save.duckId}`, spec.data)
      return { ok: true, payload: null }
    },
    "duck.versions": ({ duckId }) => ({
      ok: true,
      payload: { versions: (history.get(duckId) ?? []).map((_, index) => index + 1) },
    }),
    "duck.rollback": ({ duckId, version }) => {
      const spec = (history.get(duckId) ?? [])[version - 1]
      if (spec === undefined) {
        return { ok: false, error: { code: "unknown-version", message: "no spec at that version" } }
      }
      commit("duck-spec", `duck-spec/${duckId}`, spec)
      return { ok: true, payload: spec }
    },
    "watch.get": ({ roomId }) => ({
      ok: true,
      payload: { roomId, paths: watchesOf(roomId) },
    }),
    "watch.set": (set) => {
      commit("room-watch", `room-watch/${set.roomId}`, {
        roomId: set.roomId,
        paths: set.paths.filter((path) => path.trim().length > 0),
      })
      return { ok: true, payload: null }
    },
    "files.search": (search) => {
      const query = search.query.trim().toLowerCase()
      const matches = (query
        ? MOCK_PATHS.filter((path) => path.toLowerCase().includes(query))
        : MOCK_PATHS
      )
        .slice(0, 12)
        .map((path) => ({ path }))
      return { ok: true, payload: { matches } }
    },
    "surface.action": () => ({ ok: true, payload: { kind: "handled", version: 1 } }),
    "surface.comment": (comment) => {
      const roomId = roomOfSurface(comment.surfaceId)
      if (roomId === undefined) {
        return {
          ok: false,
          error: { code: "unknown-surface", message: "no surface with that id" },
        }
      }
      const posted = message(roomId, "you", [{ type: "text", text: comment.text }])
      posted.refs = [{ kind: "surface", id: comment.surfaceId }]
      append([posted])
      return { ok: true, payload: null }
    },
    install: (install) => {
      const kind: MarketEntryKind = install.kind
      const report: InstallReport = {
        entryId: `${kind}:${install.source}`,
        commit: "mock",
        needs: ["a core behind the socket installs for real"],
        ok: false,
      }
      return { ok: true, payload: report }
    },
  }

  const answer = <K extends CommandName>(command: K, payload: CommandPayloads[K]): Reply<K> =>
    closed
      ? { ok: false, error: { code: "closed", message: "the mock is closed" } }
      : handlers[command](payload)

  const tick = setTimeout(deliver, 0)

  return {
    request: (command, payload) => Promise.resolve(answer(command, payload)),
    simulateSave,
    close() {
      closed = true
      clearTimeout(tick)
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
    },
  }
}

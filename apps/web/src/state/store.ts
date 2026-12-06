import { z } from "zod"
import {
  DuckMemorySchema,
  DuckSpecSchema,
  MessageSchema,
  ProjectSchema,
  RoomSchema,
  SurfaceSchema,
  TabSchema,
  UnreadSchema,
  WatchListSchema,
  type DocumentEnvelope,
  type DocumentKind,
  type DuckSpec,
  type MemoryEntry,
  type Message,
  type Project,
  type Room,
  type Surface,
  type Tab,
  type WatchList,
} from "@duck/contracts"

/** The files a room watches, from the `room-watch` document the core sends (§4). */
export function watchOf(store: Store, roomId: string | undefined): WatchList | undefined {
  if (!roomId) return undefined
  return parseAll(store, "room-watch", WatchListSchema).find((watch) => watch.roomId === roomId)
}

/**
 * The client's whole state: the project the core named, and the documents it
 * has sent, keyed by kind and id. Nothing here is invented locally (§11) — the
 * store only ever holds what a `snapshot` or a `patch` carried, and a selector
 * reads it through the contract's own schema so a malformed body never reaches
 * a component.
 */
export type DocumentKey = `${DocumentKind}/${string}`

export type Store = {
  readonly project: Project | undefined
  readonly documents: ReadonlyMap<DocumentKey, DocumentEnvelope>
}

export function keyOf(kind: DocumentKind, id: string): DocumentKey {
  return `${kind}/${id}`
}

export const EMPTY_STORE: Store = { project: undefined, documents: new Map() }

/** A snapshot replaces the store: the core just told us everything it holds. */
export function applySnapshot(
  snapshot: { project: Project; documents: readonly DocumentEnvelope[] },
  previous: Store = EMPTY_STORE,
): Store {
  const documents = new Map<DocumentKey, DocumentEnvelope>()
  for (const document of snapshot.documents) {
    documents.set(keyOf(document.kind, document.id), document)
  }
  // The project name is the client's own reading of the snapshot's `project`;
  // a body that does not parse leaves the last known name alone.
  const project = ProjectSchema.safeParse(snapshot.project)
  return { project: project.success ? project.data : previous.project, documents }
}

/** A patch merges, and a change older than what we hold is dropped (§11). */
export function applyPatch(store: Store, changes: readonly DocumentEnvelope[]): Store {
  const documents = new Map(store.documents)
  for (const change of changes) {
    const key = keyOf(change.kind, change.id)
    const held = documents.get(key)
    if (held && held.version >= change.version) continue
    documents.set(key, change)
  }
  return { project: store.project, documents }
}

function bodiesOf(store: Store, kind: DocumentKind): unknown[] {
  const bodies: unknown[] = []
  for (const document of store.documents.values()) {
    if (document.kind === kind) bodies.push(document.body)
  }
  return bodies
}

function parseAll<T>(store: Store, kind: DocumentKind, schema: z.ZodType<T>): T[] {
  const parsed: T[] = []
  for (const body of bodiesOf(store, kind)) {
    const result = schema.safeParse(body)
    if (result.success) parsed.push(result.data)
  }
  return parsed
}

/** Every room the core sent, in the order the snapshot carried them. */
export function rooms(store: Store): Room[] {
  return parseAll(store, "room", RoomSchema)
}

/** Every duck the core sent; the roster and the library both read this. */
export function ducks(store: Store): DuckSpec[] {
  return parseAll(store, "duck-spec", DuckSpecSchema)
}

export function findRoom(store: Store, roomId: string | undefined): Room | undefined {
  if (!roomId) return undefined
  return rooms(store).find((room) => room.id === roomId)
}

export function findDuck(store: Store, duckId: string | undefined): DuckSpec | undefined {
  if (!duckId) return undefined
  return ducks(store).find((duck) => duck.id === duckId)
}

/** A duck's memories, from its own document: the sheet shows and edits them (§3). */
export function memoriesOf(store: Store, duckId: string | undefined): MemoryEntry[] {
  if (!duckId) return []
  const memory = parseAll(store, "duck-memory", DuckMemorySchema).find((entry) => entry.duckId === duckId)
  return memory?.entries ?? []
}

/** The tabs beside one room's chat, in the order the core sent them (§6). */
export function tabsOfRoom(store: Store, roomId: string | undefined): Tab[] {
  if (!roomId) return []
  return parseAll(store, "tab", TabSchema).filter((tab) => tab.roomId === roomId)
}

/** The unread marks of one room, by tab id; the room's own dot is "any of them" (§4). */
export function unreadOfRoom(store: Store, roomId: string | undefined): Map<string, number> {
  const marks = new Map<string, number>()
  if (!roomId) return marks
  for (const mark of parseAll(store, "unread", UnreadSchema)) {
    if (mark.roomId === roomId) marks.set(mark.tabId, mark.at)
  }
  return marks
}

export function findSurface(store: Store, surfaceId: string | undefined): Surface | undefined {
  if (!surfaceId) return undefined
  return parseAll(store, "surface", SurfaceSchema).find((surface) => surface.id === surfaceId)
}

export function surfacesOfRoom(store: Store, roomId: string | undefined): Surface[] {
  if (!roomId) return []
  return parseAll(store, "surface", SurfaceSchema).filter((surface) => surface.roomId === roomId)
}

/**
 * The two room-log bodies `packages/contracts` names but does not shape (§12):
 * the index names the segments, and a segment carries a gap-free slice of the
 * log. The client decodes them here, and this is the one place that reads them.
 */
const LogIndexBodySchema = z.object({
  roomId: z.string().min(1),
  segments: z.array(z.string().min(1)),
})

const LogSegmentBodySchema = z.object({
  roomId: z.string().min(1),
  messages: z.array(MessageSchema),
})

/** One room's log in reading order: the index's segments, then each segment's messages. */
export function messagesOfRoom(store: Store, roomId: string | undefined): Message[] {
  if (!roomId) return []

  const segments = new Map<string, Message[]>()
  for (const document of store.documents.values()) {
    if (document.kind !== "room-log-segment") continue
    const result = LogSegmentBodySchema.safeParse(document.body)
    if (!result.success || result.data.roomId !== roomId) continue
    segments.set(document.id, result.data.messages)
  }

  const messageIds = new Set<string>()
  const ordered: Message[] = []
  const take = (messages: Message[]) => {
    for (const message of messages) {
      if (messageIds.has(message.id)) continue
      messageIds.add(message.id)
      ordered.push(message)
    }
  }

  let indexed = false
  for (const body of bodiesOf(store, "room-log-index")) {
    const result = LogIndexBodySchema.safeParse(body)
    if (!result.success || result.data.roomId !== roomId) continue
    indexed = true
    for (const segmentId of result.data.segments) take(segments.get(segmentId) ?? [])
  }

  // A room whose index has not arrived yet still reads in document order, which
  // is the order the snapshot carried its segments in.
  if (!indexed) for (const messages of segments.values()) take(messages)

  return ordered
}

/** A room's last message, for the sidebar's preview line (§6). */
export function lastMessageOfRoom(store: Store, roomId: string): Message | undefined {
  return messagesOfRoom(store, roomId).at(-1)
}

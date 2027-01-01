import {
  DOCUMENT_BODY_SCHEMAS,
  libraryFile,
  type StorageMode,
  type LibraryFile,
  type DocumentEnvelope,
  type DocumentKind,
  type DuckSpec,
  type InstalledPlugin,
  type InstalledSkill,
  type MarketCatalog,
  type MemoryEntry,
  type Message,
  type PluginViewRef,
  type RegisteredCapability,
  type RegistrationHeader,
  type RegisteredTabType,
  type Room,
  roomsInOrder,
  type Settings,
  type Surface,
  type Tab,
  tabsInOrder,
  type WatchList,
  WatchListSchema,
} from "@duck/contracts"
import type { z } from "zod"

/** Only file metadata travels in snapshots. Opening a file requires its channel. */
export function libraryFiles(store: Store): LibraryFile[] {
  const files: LibraryFile[] = []
  for (const document of store.documents.values()) {
    if (document.kind !== "library-file") continue
    try {
      files.push(libraryFile(document))
    } catch {
      reportInvalid(store, document)
    }
  }
  return files
}

/** Saved folders arrive through the same snapshot and patches as channels. */
export function workspaces(store: Store) {
  return bodiesOf(store, "workspaces")[0]?.folders ?? []
}

/**
 * The files a room watches, from its `room-watch` document (§4). The contract
 * names the list under `watch`; a core that sends the list itself is read the
 * same way here, at the one place the document is opened.
 */
export function watchOf(store: Store, roomId: string | undefined): WatchList | undefined {
  if (!roomId) return undefined
  for (const body of bodiesOf(store, "room-watch")) {
    if (body.roomId !== roomId) continue
    const list = WatchListSchema.safeParse(body.watch ?? body)
    if (list.success) return list.data
  }
  return undefined
}

/**
 * The client's whole state: the documents the core has sent, keyed by kind and id.
 * Nothing here is invented locally (§11) — the store only ever holds what a
 * `snapshot` or a `patch` carried, and a selector reads it through the contract's
 * own schema so a malformed body never reaches a component.
 */
export type DocumentKey = `${DocumentKind}/${string}`

/**
 * What a snapshot says about the host rather than the documents (§11, §6): the
 * plugin views a tab may load, the capabilities a duck's sheet may offer, the
 * tab types and renderers the host registered. A plugin change replaces the
 * whole registration header without replacing the user's documents.
 */
export type SnapshotHeader = {
  readonly generation?: number
  readonly views: readonly PluginViewRef[]
  readonly capabilities: readonly RegisteredCapability[]
  readonly tabTypes: readonly RegisteredTabType[]
  readonly renderers: readonly string[]
  /**
   * The core's home folder, so a path reads as `~/…` here: the page cannot know
   * it, and every path the app shows is absolute (§7, §11).
   */
  readonly storageMode?: StorageMode
  /** Whether this core can keep pictures; absent from an older host, which cannot. */
  readonly pictures?: boolean
  readonly home?: string
  /** The person's own folder of definition files, as the core names it (§9). */
  readonly definitionFolder?: string
}

export const EMPTY_HEADER: SnapshotHeader = {
  views: [],
  capabilities: [],
  tabTypes: [],
  renderers: [],
}

export type Store = {
  readonly documents: ReadonlyMap<DocumentKey, DocumentEnvelope>
  readonly header: SnapshotHeader
  /**
   * The document versions already named in the log, as `kind/id@version` (§11). A selector runs on
   * every render, so a document the contract refuses is reported once here rather than once per
   * read; it travels with the store because it records what was said, not what is shown.
   */
  readonly reported: Set<string>
}

export function keyOf(kind: DocumentKind, id: string): DocumentKey {
  return `${kind}/${id}`
}

/** The optimistic base for an edit. A missing document can only be created. */
export function documentVersion(store: Store, kind: DocumentKind, id: string): number {
  return store.documents.get(keyOf(kind, id))?.version ?? 0
}

export const EMPTY_STORE: Store = {
  documents: new Map(),
  header: EMPTY_HEADER,
  reported: new Set(),
}

/**
 * A snapshot replaces the store: the core just told us everything it holds. A
 * `room` snapshot is the answer `room.open` gives, and it carries that room's
 * documents alone, so it merges into what we hold instead of replacing it.
 */
export type SnapshotScope = "all" | "room"

export function applySnapshot(
  snapshot: {
    roomId?: string
    generation?: number
    documents: readonly DocumentEnvelope[]
    views?: readonly PluginViewRef[]
    capabilities?: readonly RegisteredCapability[]
    tabTypes?: readonly RegisteredTabType[]
    renderers?: readonly string[]
    storageMode?: StorageMode
    pictures?: boolean
    home?: string
    definitionFolder?: string
  },
  previous: Store = EMPTY_STORE,
  scope: SnapshotScope = snapshot.roomId === undefined ? "all" : "room",
): Store {
  const documents =
    scope === "all" ? new Map<DocumentKey, DocumentEnvelope>() : new Map(previous.documents)
  for (const document of snapshot.documents) {
    const key = keyOf(document.kind, document.id)
    const held = documents.get(key)
    if (held !== undefined && held.version > document.version) continue
    documents.set(key, document)
  }
  const header =
    scope === "all" && (snapshot.generation ?? 0) >= (previous.header.generation ?? 0)
      ? {
          generation: snapshot.generation,
          views: snapshot.views ?? [],
          capabilities: snapshot.capabilities ?? [],
          tabTypes: snapshot.tabTypes ?? [],
          renderers: snapshot.renderers ?? [],
          storageMode: snapshot.storageMode,
          pictures: snapshot.pictures,
          home: snapshot.home,
          definitionFolder: snapshot.definitionFolder,
        }
      : previous.header
  // A copy, so the store owns the record: `EMPTY_STORE` is the default a first snapshot replaces,
  // and a shared set would carry one store's reports into another's log.
  return { documents, header, reported: new Set(previous.reported) }
}

/** A patch merges, and a change older than what we hold is dropped (§11). */
export function applyPatch(
  store: Store,
  changes: readonly DocumentEnvelope[],
  registrations?: RegistrationHeader,
  retires: readonly { kind: DocumentKind; id: string }[] = [],
): Store {
  const header = registrations && (registrations.generation ?? 0) > (store.header.generation ?? 0)
    ? { ...store.header, ...registrations }
    : store.header
  if (changes.length === 0 && retires.length === 0) return header === store.header ? store : { ...store, header }
  const documents = new Map(store.documents)
  for (const retired of retires) documents.delete(keyOf(retired.kind, retired.id))
  for (const change of changes) {
    const key = keyOf(change.kind, change.id)
    const held = documents.get(key)
    if (held && held.version >= change.version) continue
    documents.set(key, change)
  }
  return { documents, header, reported: new Set(store.reported) }
}

/**
 * Every body of one kind, each read through the schema the contract names for
 * it. One kind carries a historical copy beside the current one — a duck's
 * spec — so a reader that means "what is true now" names the ids it wants.
 */
function bodiesOfIn<K extends DocumentKind>(
  store: Store,
  kind: K,
  keep: (id: string) => boolean,
): Array<z.infer<(typeof DOCUMENT_BODY_SCHEMAS)[K]>> {
  const schema = DOCUMENT_BODY_SCHEMAS[kind]
  const bodies: Array<z.infer<(typeof DOCUMENT_BODY_SCHEMAS)[K]>> = []
  for (const document of store.documents.values()) {
    if (document.kind !== kind || !keep(document.id)) continue
    // The map is per kind; a reader generic over the kind sees the union of
    // bodies, so the one place it narrows back is here.
    const parsed = schema.safeParse(document.body) as z.ZodSafeParseResult<
      z.infer<(typeof DOCUMENT_BODY_SCHEMAS)[K]>
    >
    if (parsed.success) {
      bodies.push(parsed.data)
      continue
    }
    reportInvalid(store, document)
  }
  return bodies
}

/** Skip a malformed document and report its identity only once per version. */
function reportInvalid(store: Store, document: DocumentEnvelope) {
  const version = `${document.kind}/${document.id}@${document.version}`
  if (store.reported.has(version)) return
  store.reported.add(version)
  console.warn(`dropped a ${document.kind} the contract will not read: ${version}`)
}

function bodiesOf<K extends DocumentKind>(
  store: Store,
  kind: K,
): Array<z.infer<(typeof DOCUMENT_BODY_SCHEMAS)[K]>> {
  return bodiesOfIn(store, kind, () => true)
}

/** Every room the core sent: channels first, then direct messages, each in the snapshot's order. */
export function rooms(store: Store): Room[] {
  return roomsInOrder(bodiesOf(store, "room"))
}

/**
 * Every duck the core sent; the roster and the library both read this. A save
 * also commits the spec as `duck-spec/<id>@<version>`, the copy a rollback
 * reads, so the snapshot carries two of each and only the bare id is current.
 */
export function ducks(store: Store): DuckSpec[] {
  return bodiesOfIn(store, "duck-spec", (id) => !id.includes("@"))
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
  const memory = bodiesOf(store, "duck-memory").find((entry) => entry.duckId === duckId)
  return memory?.entries ?? []
}

/** The tabs beside one room's chat: the channel's own first, then the ducks' (§6). */
export function tabsOfRoom(store: Store, roomId: string | undefined): Tab[] {
  if (!roomId) return []
  return tabsInOrder(bodiesOf(store, "tab").filter((tab) => tab.roomId === roomId))
}

/** The unread marks of one room, by tab id or `CHAT_MARK`; the room's own dot is "any of them" (§4). */
export function unreadOfRoom(store: Store, roomId: string | undefined): Map<string, number> {
  const marks = new Map<string, number>()
  if (!roomId) return marks
  for (const mark of bodiesOf(store, "unread")) {
    if (mark.roomId === roomId) marks.set(mark.tabId, mark.at)
  }
  return marks
}

/**
 * Whether a mark still reports something unread. The core raises a mark with
 * the message that raised it and moves it forward to `now` when the room is
 * read, so a tab is unread while the room's last message is at or after the
 * mark (§4).
 */
export function isUnread(at: number, lastAt: number | undefined): boolean {
  return lastAt !== undefined && lastAt >= at
}

export function findSurface(store: Store, surfaceId: string | undefined): Surface | undefined {
  if (!surfaceId) return undefined
  return bodiesOf(store, "surface").find((surface) => surface.id === surfaceId)
}

export function surfacesOfRoom(store: Store, roomId: string | undefined): Surface[] {
  if (!roomId) return []
  return bodiesOf(store, "surface").filter((surface) => surface.roomId === roomId)
}

/**
 * One room's log in reading order: the index names the segments in order, and a
 * segment carries its slice of the messages, keyed by the header's index (§12).
 */
export function messagesOfRoom(store: Store, roomId: string | undefined): Message[] {
  if (!roomId) return []

  const segments = new Map<number, Message[]>()
  for (const body of bodiesOf(store, "room-log-segment")) {
    if (body.roomId !== roomId) continue
    const held = segments.get(body.index) ?? []
    segments.set(body.index, [...held, ...body.messages])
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
    if (body.roomId !== roomId) continue
    indexed = true
    for (const header of body.segments) take(segments.get(header.index) ?? [])
  }

  // A room whose index has not arrived yet still reads segment by segment.
  if (!indexed) {
    for (const [, messages] of [...segments].sort(([a], [b]) => a - b)) take(messages)
  }

  return ordered
}

/** The three values the sidebar paints for a room: how much it holds, the line it ends on, its dot (§4, §6). */
export interface RoomListing {
  logEpoch?: number
  count: number
  /** The newest message a person or duck wrote, cut to one line; absent from a room that holds none. */
  preview?: string
  unread: boolean
}

/**
 * The sidebar's values for every room, read from each room's log index alone: the headers' counts,
 * the summary's line, and its newest time against each tab's mark. A room nobody has open has no
 * segments in the store, which is what the summary on the index is for (§11, §12), so one pass
 * over the documents answers the whole sidebar whatever room a connection holds open.
 */
export function roomListings(store: Store): Map<string, RoomListing> {
  const listings = new Map<string, RoomListing>()
  const newest = new Map<string, number>()
  for (const index of bodiesOf(store, "room-log-index")) {
    const listing: RoomListing = {
      count: index.segments.reduce((total, header) => total + header.count, 0),
      unread: false,
    }
    if (index.logEpoch !== undefined) listing.logEpoch = index.logEpoch
    if (index.last !== undefined) {
      newest.set(index.roomId, index.last.at)
      if (index.last.preview !== undefined) listing.preview = index.last.preview
    }
    listings.set(index.roomId, listing)
  }
  for (const mark of bodiesOf(store, "unread")) {
    if (!isUnread(mark.at, newest.get(mark.roomId))) continue
    const listing = listings.get(mark.roomId)
    if (listing !== undefined) listing.unread = true
  }
  return listings
}

/** The project's settings document; the sheet writes it whole (§11). */
export function settingsOf(store: Store): Settings | undefined {
  return bodiesOf(store, "settings")[0]
}

/** The cached market catalog, as the last `market.list` left it (§9). */
export function marketCatalogOf(store: Store): MarketCatalog | undefined {
  return bodiesOf(store, "market-catalog")[0]
}

/** Every installed skill, by name (§9). */
export function skillsOf(store: Store): InstalledSkill[] {
  return bodiesOf(store, "skill")
}

/** Every installed plugin, by id, enabled or not (§2, §9). */
export function pluginsOf(store: Store): InstalledPlugin[] {
  return bodiesOf(store, "plugin")
}

/**
 * A duck's saved spec versions, newest last. A save commits the spec twice: the
 * current `duck-spec/<id>` and a timestamped copy `duck-spec/<id>@<version>`,
 * which is what `duck.rollback` reads (§3, §8).
 */
export function duckVersions(store: Store, duckId: string): DuckSpec[] {
  return bodiesOfIn(store, "duck-spec", (id) => id.startsWith(`${duckId}@`))
}

import { randomUUID } from "node:crypto"

import {
  directWith,
  markIdsOf,
  MAX_FANOUT_PER_SAVE,
  type Room,
  requireChannel,
  RoomSchema,
  roomsOfKind,
  type RoomLayoutUpdate,
  type RoomSettingsUpdate,
  type StoredRoomLayout,
  updatedRoomLayout,
  type Tab,
  TabSchema,
  isChannelTab,
  tabsInOrder,
  type Unread,
  UnreadSchema,
} from "@duck/contracts"

import type { DocumentStore } from "../storage/documents"
import { unreadDocumentId } from "./log"

/**
 * Rooms, their members, their tabs and how far the chat and each tab have been read (§1, §4).
 *
 * The unread document is a cursor, not a flag: it holds the time a message
 * raised the tab, and reading the tab moves it to the reading time, so a tab is
 * unread while its newest message is newer than its cursor. That keeps the
 * mark and the message in one commit. A tab and its unread mark are retired only
 * when an old duck-owned copy of a channel tab is reconciled with the channel's
 * own (§6).
 */

export interface CreateRoomInput {
  name: string
  duckIds?: string[]
  fanOutPerSave?: number
}

export interface OpenDirectInput {
  duckId: string
  /** The duck's name now, kept for when the duck is gone; clients show the live one (`roomLabel`). */
  name: string
}

export interface CreateTabInput {
  roomId: string
  /** The duck that owns the tab; left out for a tab the channel has by itself (§6). */
  duckId?: string
  /** `canvas.json-render`, `canvas.openui`, `html`, `markdown` or `files` (§6). */
  type: string
  title: string
}

export interface RoomStoreOptions {
  documents: DocumentStore
  now?: () => number
}

export interface RoomStore {
  create(input: CreateRoomInput): Promise<Room>
  /** The direct message with one duck, made the first time it is asked for and never twice. */
  openDirect(input: OpenDirectInput): Promise<Room>
  get(roomId: string): Promise<Room | undefined>
  /** Every room, direct messages included. */
  list(): Promise<Room[]>
  /** One channel; refuses a direct message, so a caller can ask before it changes anything. */
  channel(roomId: string): Promise<Room>
  channels(): Promise<Room[]>
  setLayout(update: RoomLayoutUpdate): Promise<StoredRoomLayout>
  /** Writes the settings named and leaves the rest as they are. */
  setSettings(update: RoomSettingsUpdate): Promise<Room>
  addDuck(roomId: string, duckId: string): Promise<Room>
  removeDuck(roomId: string, duckId: string): Promise<Room>
  createTab(input: CreateTabInput): Promise<Tab>
  /** The channel's own tab of one type, made the first time it is asked for and never twice (§6). */
  openChannelTab(input: Omit<CreateTabInput, "duckId">): Promise<Tab>
  tabs(roomId: string): Promise<Tab[]>
  /** What a message raises and reading the room clears: the chat's own mark, then one per tab (§4). */
  markIds(roomId: string): Promise<string[]>
  unread(roomId: string): Promise<Unread[]>
  /** Moves every cursor of one room to now: the chat's and each tab's. */
  markRead(roomId: string, tabId?: string): Promise<Unread[]>
}

/** A label and its edit revision must come from the same document read. */
export async function roomTabs(documents: Pick<DocumentStore, "list">, roomId: string) {
  const stored = await documents.list("tab")
  return tabsInOrder(stored.map(({ body, version }) => ({ ...TabSchema.parse(body), version }))
    .filter(tab => tab.roomId === roomId))
}

export function openRoomStore(options: RoomStoreOptions): RoomStore {
  const { documents } = options
  const now = options.now ?? Date.now

  function update<T extends Room>(roomId: string, change: (room: Room) => T): Promise<T> {
    const key = { kind: "room" as const, id: roomId }
    return documents.mutate([key], ([document]) => {
      if (!document) throw new Error(`no room "${roomId}"`)
      const current = RoomSchema.parse(document.body)
      const result = change(current)
      if (result === current) return { result }
      return { unit: { documents: [{ ...key, body: result }] }, result }
    })
  }

  /** A change only a channel takes, checked against the same read the change is made to. */
  function updateChannel(roomId: string, change: (room: Room) => Room): Promise<Room> {
    return update(roomId, (room) => change(requireChannel(room)))
  }

  async function readRoom(roomId: string): Promise<Room | undefined> {
    const document = await documents.read("room", roomId)
    return document === undefined ? undefined : RoomSchema.parse(document.body)
  }

  async function listRooms(): Promise<Room[]> {
    const stored = await documents.list("room")
    return stored.map((document) => RoomSchema.parse(document.body))
  }

  async function tabsOf(roomId: string): Promise<Tab[]> {
    return (await roomTabs(documents, roomId)).map(({ version: _version, ...tab }) => tab)
  }
  async function markIds(roomId: string): Promise<string[]> {
    const [room, tabs] = await Promise.all([documents.read("room", roomId), tabsOf(roomId)])
    // A room that is gone has no chat to mark, so opening one leaves no mark behind.
    return room === undefined ? [] : markIdsOf(tabs)
  }

  return {
    create(input) {
      const room = RoomSchema.parse({
        id: `room_${randomUUID()}`,
        name: input.name,
        duckIds: input.duckIds ?? [],
        fanOutPerSave: input.fanOutPerSave ?? MAX_FANOUT_PER_SAVE,
      })
      const key = { kind: "room" as const, id: room.id }
      return documents.mutate([{ ...key, expectedVersion: 0 }], () => ({
        unit: { documents: [{ ...key, body: room }] },
        result: room,
      }))
    },

    openDirect({ duckId, name }) {
      const room = RoomSchema.parse({
        id: `room_${randomUUID()}`,
        kind: "direct",
        name,
        duckIds: [duckId],
        fanOutPerSave: MAX_FANOUT_PER_SAVE,
      })
      const key = { kind: "room" as const, id: room.id }
      // The new id is random, so reserving it alone would let two opens both find nothing and both
      // write. The duck is reserved, and never written, so the opens for one duck take turns.
      return documents.mutate([{ kind: "duck-spec", id: duckId }, { ...key, expectedVersion: 0 }], async () => {
        const held = directWith(await listRooms(), duckId)
        if (held !== undefined) return { result: held }
        return { unit: { documents: [{ ...key, body: room }] }, result: room }
      })
    },

    get: readRoom,
    list: listRooms,

    async channel(roomId) {
      const room = await readRoom(roomId)
      if (room === undefined) throw new Error(`no room "${roomId}"`)
      return requireChannel(room)
    },

    async channels() {
      return roomsOfKind(await listRooms(), "channel")
    },

    async setLayout(input) {
      const next = await update(input.roomId, (room) => ({
        ...room, layout: updatedRoomLayout(room, input),
      }))
      return next.layout
    },

    setSettings({ roomId, settings }) {
      return updateChannel(roomId, (room) => ({ ...room, ...settings }))
    },

    addDuck(roomId, duckId) {
      return updateChannel(roomId, (room) => room.duckIds.includes(duckId)
        ? room
        : { ...room, duckIds: [...room.duckIds, duckId] })
    },

    removeDuck(roomId, duckId) {
      return updateChannel(roomId, (room) => room.duckIds.includes(duckId)
        ? { ...room, duckIds: room.duckIds.filter((id) => id !== duckId) }
        : room)
    },

    async createTab(input) {
      const tab = TabSchema.parse({
        id: `tab_${randomUUID()}`,
        roomId: input.roomId,
        duckId: input.duckId,
        type: input.type,
        title: input.title,
      })
      await documents.write([{ kind: "tab", id: tab.id, body: tab }])
      return tab
    },

    async openChannelTab(input) {
      const tabs = (await documents.list("tab"))
        .map((document) => TabSchema.parse(document.body))
        .filter((tab) => tab.roomId === input.roomId && tab.type === input.type)
      const held = tabs.find(isChannelTab)
      if (held !== undefined) {
        const legacy = tabs.filter((tab) => !isChannelTab(tab))
        if (legacy.length > 0) {
          await documents.commit({
            retires: legacy.flatMap((tab) => [
              { kind: "tab" as const, id: tab.id },
              { kind: "unread" as const, id: unreadDocumentId(input.roomId, tab.id) },
            ]),
          })
        }
        return held
      }
      const [legacy, ...obsolete] = tabs
      if (legacy !== undefined) {
        // A duck-owned tab made before the channel owned this tab type becomes the channel's own (§6).
        const { duckId: _owner, ...rest } = legacy
        const adopted = TabSchema.parse(rest)
        await documents.commit({
          documents: [{ kind: "tab", id: adopted.id, body: adopted }],
          ...(obsolete.length === 0
            ? {}
            : {
                retires: obsolete.flatMap((tab) => [
                  { kind: "tab" as const, id: tab.id },
                  { kind: "unread" as const, id: unreadDocumentId(input.roomId, tab.id) },
                ]),
              }),
        })
        return adopted
      }
      return this.createTab(input)
    },

    tabs: tabsOf,
    markIds,

    async unread(roomId) {
      const stored = await documents.list("unread")
      return stored
        .map((document) => UnreadSchema.parse(document.body))
        .filter((mark) => mark.roomId === roomId)
    },

    async markRead(roomId, tabId) {
      const at = now()
      const ids = tabId === undefined ? await markIds(roomId) : [tabId]
      const marks = ids.map((id) => UnreadSchema.parse({ roomId, tabId: id, at }))
      // A room that is gone has no marks, and nothing to commit.
      if (marks.length === 0) return marks
      await documents.write(
        marks.map((mark) => ({ kind: "unread", id: unreadDocumentId(roomId, mark.tabId), body: mark })),
      )
      return marks
    },
  }
}

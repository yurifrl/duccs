import { randomUUID } from "node:crypto"

import {
  MAX_FANOUT_PER_SAVE,
  type Room,
  RoomSchema,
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
 * Rooms, their members, their tabs and how far each tab has been read (§1, §4).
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
  get(roomId: string): Promise<Room | undefined>
  list(): Promise<Room[]>
  setLayout(update: RoomLayoutUpdate): Promise<StoredRoomLayout>
  /** Writes the settings named and leaves the rest as they are. */
  setSettings(update: RoomSettingsUpdate): Promise<Room>
  addDuck(roomId: string, duckId: string): Promise<Room>
  removeDuck(roomId: string, duckId: string): Promise<Room>
  createTab(input: CreateTabInput): Promise<Tab>
  /** The channel's own tab of one type, made the first time it is asked for and never twice (§6). */
  openChannelTab(input: Omit<CreateTabInput, "duckId">): Promise<Tab>
  tabs(roomId: string): Promise<Tab[]>
  unread(roomId: string): Promise<Unread[]>
  /** Moves every tab's cursor of one room to now. */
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

  async function writeCursor(roomId: string, tabId: string, at: number): Promise<Unread> {
    const unread: Unread = UnreadSchema.parse({ roomId, tabId, at })
    await documents.write([{ kind: "unread", id: unreadDocumentId(roomId, tabId), body: unread }])
    return unread
  }
  async function tabsOf(roomId: string): Promise<Tab[]> {
    return (await roomTabs(documents, roomId)).map(({ version: _version, ...tab }) => tab)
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

    async get(roomId) {
      const document = await documents.read("room", roomId)
      return document === undefined ? undefined : RoomSchema.parse(document.body)
    },

    async list() {
      const stored = await documents.list("room")
      return stored.map((document) => RoomSchema.parse(document.body))
    },

    async setLayout(input) {
      const next = await update(input.roomId, (room) => ({
        ...room, layout: updatedRoomLayout(room, input),
      }))
      return next.layout
    },

    setSettings({ roomId, settings }) {
      return update(roomId, (room) => ({ ...room, ...settings }))
    },

    addDuck(roomId, duckId) {
      return update(roomId, (room) => room.duckIds.includes(duckId)
        ? room
        : { ...room, duckIds: [...room.duckIds, duckId] })
    },

    removeDuck(roomId, duckId) {
      return update(roomId, (room) => room.duckIds.includes(duckId)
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

    async unread(roomId) {
      const stored = await documents.list("unread")
      return stored
        .map((document) => UnreadSchema.parse(document.body))
        .filter((mark) => mark.roomId === roomId)
    },

    async markRead(roomId, tabId) {
      const at = now()
      if (tabId !== undefined) return [await writeCursor(roomId, tabId, at)]
      const marks: Unread[] = []
      for (const tab of await tabsOf(roomId)) marks.push(await writeCursor(roomId, tab.id, at))
      return marks
    },
  }
}

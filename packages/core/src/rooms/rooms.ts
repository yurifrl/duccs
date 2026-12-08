import { randomUUID } from "node:crypto"

import {
  MAX_FANOUT_PER_SAVE,
  type Room,
  RoomSchema,
  type Tab,
  TabSchema,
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
 * store append-only — the engine port has no document delete — and keeps the
 * mark and the message in one commit.
 */

export interface CreateRoomInput {
  name: string
  duckIds?: string[]
  fanOutPerSave?: number
}

export interface CreateTabInput {
  roomId: string
  /** `canvas.json-render`, `canvas.openui`, `html`, `markdown` or `files` (§6). */
  type: string
  title: string
  duckId?: string
}

export interface RoomStoreOptions {
  documents: DocumentStore
  now?: () => number
}

export interface RoomStore {
  create(input: CreateRoomInput): Promise<Room>
  get(roomId: string): Promise<Room | undefined>
  list(): Promise<Room[]>
  addDuck(roomId: string, duckId: string): Promise<Room>
  removeDuck(roomId: string, duckId: string): Promise<Room>
  createTab(input: CreateTabInput): Promise<Tab>
  /** The duck's tab of one type, created on the first call and renamed when the title changed (§6). */
  openTab(input: CreateTabInput & { duckId: string }): Promise<Tab>
  tabs(roomId: string): Promise<Tab[]>
  unread(roomId: string): Promise<Unread[]>
  /** Moves every tab's cursor of one room to now. */
  markRead(roomId: string, tabId?: string): Promise<Unread[]>
}

export function openRoomStore(options: RoomStoreOptions): RoomStore {
  const { documents } = options
  const now = options.now ?? Date.now

  async function require(roomId: string): Promise<Room> {
    const document = await documents.read("room", roomId)
    if (document === undefined) throw new Error(`no room "${roomId}"`)
    return RoomSchema.parse(document.body)
  }

  async function save(room: Room): Promise<Room> {
    const parsed = RoomSchema.parse(room)
    await documents.write([{ kind: "room", id: parsed.id, body: parsed }])
    return parsed
  }

  async function writeCursor(roomId: string, tabId: string, at: number): Promise<Unread> {
    const unread: Unread = UnreadSchema.parse({ roomId, tabId, at })
    await documents.write([{ kind: "unread", id: unreadDocumentId(roomId, tabId), body: unread }])
    return unread
  }
  async function tabsOf(roomId: string): Promise<Tab[]> {
    const stored = await documents.list("tab")
    return stored
      .map((document) => TabSchema.parse(document.body))
      .filter((tab) => tab.roomId === roomId)
  }

  return {
    create(input) {
      const room = RoomSchema.parse({
        id: `room_${randomUUID()}`,
        name: input.name,
        duckIds: input.duckIds ?? [],
        fanOutPerSave: input.fanOutPerSave ?? MAX_FANOUT_PER_SAVE,
      })
      return save(room)
    },

    async get(roomId) {
      const document = await documents.read("room", roomId)
      return document === undefined ? undefined : RoomSchema.parse(document.body)
    },

    async list() {
      const stored = await documents.list("room")
      return stored.map((document) => RoomSchema.parse(document.body))
    },

    async addDuck(roomId, duckId) {
      const room = await require(roomId)
      if (room.duckIds.includes(duckId)) return room
      return save({ ...room, duckIds: [...room.duckIds, duckId] })
    },

    async removeDuck(roomId, duckId) {
      const room = await require(roomId)
      return save({ ...room, duckIds: room.duckIds.filter((id) => id !== duckId) })
    },

    async createTab(input) {
      const tab = TabSchema.parse({
        id: `tab_${randomUUID()}`,
        roomId: input.roomId,
        type: input.type,
        title: input.title,
        ...(input.duckId === undefined ? {} : { duckId: input.duckId }),
      })
      await documents.write([{ kind: "tab", id: tab.id, body: tab }])
      return tab
    },

    async openTab(input) {
      const held = (await tabsOf(input.roomId)).find(
        (tab) => tab.duckId === input.duckId && tab.type === input.type && tab.surfaceId === undefined,
      )
      if (held === undefined) return this.createTab(input)
      if (held.title === input.title) return held
      const renamed = TabSchema.parse({ ...held, title: input.title })
      await documents.write([{ kind: "tab", id: renamed.id, body: renamed }])
      return renamed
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

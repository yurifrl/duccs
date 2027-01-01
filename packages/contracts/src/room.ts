import { z } from "zod"

import { checkVersion, CommandError } from "./command-error"
import type { ChannelWorkspace } from "./workspace"
import { ModelRefSchema } from "./duck"
import { DEFAULT_PARALLEL_TURNS_PER_ROOM, MAX_FANOUT_PER_SAVE, MAX_PARALLEL_TURNS_PER_ROOM } from "./limits"
import type { Message, MessagePart } from "./message"
import { PageNamingSchema, type SurfaceAction, type SurfaceComment, SurfaceRendererSchema } from "./surface"

const PanelKey = z.string().min(1)

const PanelGroupSchema = z.strictObject({
  id: PanelKey,
  panels: z.array(PanelKey).min(1),
  active: PanelKey,
  edge: z.enum(["left", "right", "bottom", "center"]),
  size: z.number().finite().positive(),
  order: z.number().int().nonnegative(),
}).refine((group) => group.panels.includes(group.active), "Active panel must belong to its group")

/** Only the wide arrangement is stored. A plugin can be absent when its layout is read. */
export const RoomLayoutSchema = z.strictObject({
  schema: z.literal(1),
  groups: z.array(PanelGroupSchema).min(1),
  activeGroup: PanelKey,
  collapsed: z.array(PanelKey),
}).refine(({ groups, activeGroup, collapsed }) => {
  const ids = new Set(groups.map(({ id }) => id))
  const panels = groups.flatMap((group) => group.panels)
  return ids.has(activeGroup) && ids.size === groups.length &&
    new Set(panels).size === panels.length && new Set(collapsed).size === collapsed.length
}, "Group IDs and panel keys must be unique and the active group must exist")
export type RoomLayout = z.infer<typeof RoomLayoutSchema>

const StoredRoomLayoutSchema = RoomLayoutSchema.safeExtend({
  revision: z.number().int().positive(),
})
export type StoredRoomLayout = z.infer<typeof StoredRoomLayoutSchema>

export const RoomLayoutUpdateSchema = z.strictObject({
  roomId: z.string().min(1),
  /** Zero creates a layout. Null explicitly resets an unreadable one. */
  expectedRevision: z.number().int().nonnegative().nullable(),
  layout: RoomLayoutSchema,
})
export type RoomLayoutUpdate = z.infer<typeof RoomLayoutUpdateSchema>

/**
 * The channel's own agent (§4): what decides which ducks a message goes to. It is not a duck in the
 * library; a channel has it, and these are its settings. Off, every duck in the channel reads every
 * message, as a channel without one does.
 */
export const ChannelAgentSchema = z.strictObject({
  enabled: z.boolean(),
  /** Lines the person adds, in plain words; the agent reads them beside the description. */
  rules: z.array(z.string().trim().min(1)),
  /** How sure the quick check must be before a duck wakes, from 0 to 1. */
  certainty: z.number().min(0).max(1),
  /** The model it answers with when the quick check hands the message to it; the app's own when absent. */
  model: ModelRefSchema.optional(),
})
export type ChannelAgent = z.infer<typeof ChannelAgentSchema>

/** What a person sets on a channel besides its name, its ducks and its layout (§4). */
export const RoomSettingsSchema = z.strictObject({
  /** What the channel is for. The channel agent reads it as its instructions. */
  description: z.string(),
  /** How many ducks run a turn here at the same time. */
  parallelLimit: z.number().int().min(1).max(MAX_PARALLEL_TURNS_PER_ROOM),
  agent: ChannelAgentSchema,
})
export type RoomSettings = z.infer<typeof RoomSettingsSchema>

/** One change to a channel's settings: only what is named is written. */
export const RoomSettingsUpdateSchema = z.strictObject({
  roomId: z.string().min(1),
  settings: RoomSettingsSchema.partial(),
})
export type RoomSettingsUpdate = z.infer<typeof RoomSettingsUpdateSchema>

/** What a room is: a channel, or the direct message with one duck. Clients list the kinds in this order. */
export const RoomKindSchema = z.enum(["channel", "direct"])
export type RoomKind = z.infer<typeof RoomKindSchema>

/** One room's identity and settings (§1, §4). */
export const RoomSchema = z.object({
  ...RoomSettingsSchema.partial().shape,
  id: z.string().min(1),
  /** Absent on a room stored before there were kinds; `roomKindOf` reads it. */
  kind: RoomKindSchema.optional(),
  name: z.string().min(1),
  /** Retain even unreadable layout data until the user explicitly resets it. */
  layout: z.unknown().optional(),
  /** The room's members, in roster order. */
  duckIds: z.array(z.string().min(1)),
  /** Ducks that may start per save without a model call (§4). */
  fanOutPerSave: z.number().int().positive().max(MAX_FANOUT_PER_SAVE),
})
export type Room = z.infer<typeof RoomSchema>

/** A room's kind. This is the one place a missing kind, or no room at all, is read as a channel. */
export function roomKindOf(room: Pick<Room, "kind"> | undefined): RoomKind {
  return room?.kind ?? "channel"
}

export function isChannel(room: Pick<Room, "kind">): boolean {
  return roomKindOf(room) === "channel"
}

/** The same room, when it is a channel; refuses any other kind, which has no members or settings to change. */
export function requireChannel(room: Room): Room {
  if (isChannel(room)) return room
  throw new CommandError("invalid", "A direct message holds one duck and has no channel settings.")
}

export function roomsOfKind<T extends Pick<Room, "kind">>(rooms: readonly T[], kind: RoomKind): T[] {
  return rooms.filter((room) => roomKindOf(room) === kind)
}

/** Rooms in the order every client lists them: by kind, each group as given. */
export function roomsInOrder<T extends Pick<Room, "kind">>(rooms: readonly T[]): T[] {
  return RoomKindSchema.options.flatMap((kind) => roomsOfKind(rooms, kind))
}

/** The one duck a direct message is with. */
export function directDuckId({ duckIds: [duckId] }: Pick<Room, "duckIds">): string | undefined {
  return duckId
}

/** The direct message with one duck, when there is one. */
export function directWith<T extends Pick<Room, "kind" | "duckIds">>(rooms: readonly T[], duckId: string): T | undefined {
  return roomsOfKind(rooms, "direct").find((room) => directDuckId(room) === duckId)
}

type DuckNameOf = (duckId: string) => string | undefined

const ROOM_LABELS: Record<RoomKind, (room: Pick<Room, "name" | "duckIds">, nameOf: DuckNameOf) => string> = {
  channel: (room) => `#${room.name}`,
  // The duck's current name, so a renamed duck is not shown under its old one.
  direct: (room, nameOf) => {
    const duckId = directDuckId(room)
    return (duckId === undefined ? undefined : nameOf(duckId)) ?? room.name
  },
}

/** What every client calls a room. `nameOf` answers a duck's name, or nothing when the duck is gone. */
export function roomLabel(room: Pick<Room, "kind" | "name" | "duckIds">, nameOf: DuckNameOf): string {
  return ROOM_LABELS[roomKindOf(room)](room, nameOf)
}

const ROOM_PHRASES: Record<RoomKind, (label: string) => string> = {
  channel: (label) => label,
  direct: (label) => `direct message with ${label}`,
}

/** How a sentence names a room: a direct message's label alone would read as its duck. */
export function roomPhrase(kind: RoomKind, label: string): string {
  return ROOM_PHRASES[kind](label)
}

/** How many ducks run a turn in this room at once: its own setting, or the app's (§4). */
export function parallelLimitOf(room: Pick<Room, "parallelLimit">): number {
  return room.parallelLimit ?? DEFAULT_PARALLEL_TURNS_PER_ROOM
}

/** No layout yet is distinct from a damaged or newer layout. */
export function readRoomLayout(room: Room): StoredRoomLayout | undefined | null {
  if (room.layout === undefined) return undefined
  const parsed = StoredRoomLayoutSchema.safeParse(room.layout)
  return parsed.success ? parsed.data : null
}

/** Membership changes leave the independent layout revision alone. */
export function updatedRoomLayout(room: Room, update: RoomLayoutUpdate): StoredRoomLayout {
  const saved = readRoomLayout(room)
  const revision = saved === null ? null : saved?.revision ?? 0
  checkVersion(update.expectedRevision, revision)
  return StoredRoomLayoutSchema.parse({ ...update.layout, revision: (revision ?? 0) + 1 })
}

/** A tab beside the chat; the type says what it can show (§6). */
export const TabSchema = z.object({
  ...PageNamingSchema.shape,
  /** Older tabs remain visible until unpinned. */
  pinned: z.boolean().optional(),
  text: z.string().optional(),
  id: z.string().min(1),
  roomId: z.string().min(1),
  /** The duck that owns the tab. Left out on a tab the channel has by itself, such as files (§6). */
  duckId: z.string().min(1).optional(),
  /** canvas.json-render, canvas.openui, html, markdown or files (§6). */
  type: z.string().min(1),
  /**
   * Set on a canvas tab: the renderer that draws its surface, recorded when the
   * core writes the tab so no client reads it back out of `type` (§6).
   */
  renderer: SurfaceRendererSchema.optional(),
  /** Set on a tab that shows a surface: which one, so a duck may keep several tabs (§6). */
  surfaceId: z.string().min(1).optional(),
  title: z.string(),
})
export type Tab = z.infer<typeof TabSchema>

/** The type of the tab that shows what a channel watches (§4, §6): the watcher registers it. */
export const FILES_TAB_TYPE = "files"

/** Whether the channel has this tab by itself, with no duck behind it (§6). */
export function isChannelTab(tab: Pick<Tab, "duckId">): boolean {
  return tab.duckId === undefined
}

/**
 * A room's tabs in the order every client draws them (§6): the channel's own tabs first, then the
 * ducks' tabs, each group in the order it was given. This is the one place the order is decided.
 */
export function tabsInOrder<T extends Pick<Tab, "duckId">>(tabs: readonly T[]): T[] {
  return [...tabs.filter(isChannelTab), ...tabs.filter((tab) => !isChannelTab(tab))]
}

/** The mark of the chat itself, which is no tab, so a room's dot does not depend on it having one (§4). */
export const CHAT_MARK = "chat"

/** Every mark of a room with these tabs: the chat's own, then one per tab (§4). */
export function markIdsOf(tabs: readonly Pick<Tab, "id">[]): string[] {
  return [CHAT_MARK, ...tabs.map((tab) => tab.id)]
}

/** An unread mark on a tab, or on the chat (§1, §4). */
export const UnreadSchema = z.object({
  roomId: z.string().min(1),
  /** The tab's id, or `CHAT_MARK`. */
  tabId: z.string().min(1),
  at: z.number().int().nonnegative(),
})
export type Unread = z.infer<typeof UnreadSchema>

/** The files a room watches, as `watch.set` replaces them (§4). */
export const WatchListSchema = z.object({
  roomId: z.string().min(1),
  paths: z.array(z.string().min(1)),
})
export type WatchList = z.infer<typeof WatchListSchema>

/** The watcher's per-room cursor: the hash each watched file had when last it looked (§4). */
export const ChangeCursorSchema = z.object({
  roomId: z.string().min(1),
  files: z.record(z.string(), z.string()),
  at: z.number().int().nonnegative(),
})
export type ChangeCursor = z.infer<typeof ChangeCursorSchema>

/** One grouped save as the card and the replay see it (§4, §8). */
export const ChangeRecordSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  path: z.string().min(1),
  at: z.number().int().nonnegative(),
  hash: z.string().min(1),
  /** The unified diff, when the file was small enough to diff. */
  diff: z.string().optional(),
  /** A deletion is a change record with no diff (§4). */
  deleted: z.boolean().optional(),
  /** Above the 1 MB cap the card says it was too large to diff (§11). */
  tooLarge: z.boolean().optional(),
})
export type ChangeRecord = z.infer<typeof ChangeRecordSchema>

/** One search hit: a path, and the line and text when the search read the file (§2, §7). */
export const FileMatchSchema = z.object({
  path: z.string().min(1),
  line: z.number().int().positive().optional(),
  text: z.string().optional(),
})
export type FileMatch = z.infer<typeof FileMatchSchema>

/** What one watch entry names: one file, a folder's whole subtree, or a glob (§7). */
export const WatchEntryKindSchema = z.enum(["file", "folder", "glob"])
export type WatchEntryKind = z.infer<typeof WatchEntryKindSchema>

/** One file an entry covers, and the save this room last recorded in it (§4, §6). */
export const WatchEntryFileSchema = z.object({
  path: z.string().min(1),
  /** Absent when the room has recorded no save in it, so the tree shows no time (§6). */
  at: z.number().int().nonnegative().optional(),
})
export type WatchEntryFile = z.infer<typeof WatchEntryFileSchema>

/** One entry of a room's watch list, as the files tab draws it (§4, §6). */
export const WatchEntrySchema = z.object({
  /** Present for an explicit watch in a connected workspace. */
  workspaceId: z.string().optional(),
  missing: z.boolean().optional(),
  /** An explicit exception under a recursive watch. */
  excluded: z.boolean().optional(),
  /** Older entries that overlap a connected folder are retained but inactive. */
  paused: z.boolean().optional(),
  path: z.string().min(1),
  kind: WatchEntryKindSchema,
  /**
   * The folder the tab groups it under: a file's own folder, a folder's parent, and a glob's
   * static prefix. The core names it, so the tab reads the tree and decides nothing (§6, §7).
   */
  folder: z.string().min(1),
  /** What it covers now, at most `MAX_TREE_FILES` of them, shortest path first (§6). */
  files: z.array(WatchEntryFileSchema),
  /** How many files it covers: more than `files.length` when the list was cut (§6). */
  total: z.number().int().nonnegative(),
})
export type WatchEntry = z.infer<typeof WatchEntrySchema>

/** A room's watch list with what each entry is and holds: what `watch.get` answers (§4, §6). */
export const WatchTreeSchema = z.object({
  roomId: z.string().min(1),
  entries: z.array(WatchEntrySchema),
})

/**
 * One path the add field offers for a typed prefix (§6): what it is, so a choice that names a
 * folder can be drilled into and one that names a file or a glob can be added.
 */
export const PathChoiceSchema = z.object({
  path: z.string().min(1),
  kind: WatchEntryKindSchema,
})
export type PathChoice = z.infer<typeof PathChoiceSchema>
export type WatchTree = z.infer<typeof WatchTreeSchema>

/** How a turn ended; what the `turn` event carries when it settles (§2, §4). */
export const TurnOutcomeSchema = z.object({
  status: z.enum(["ok", "error", "interrupted", "parked"]),
  tokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  error: z.string().optional(),
})
export type TurnOutcome = z.infer<typeof TurnOutcomeSchema>

/**
 * What started a wake. Every wake carries its causality's id (§4). An `app`
 * wake is the catch-up when the window reopens: the room the cursor names, and
 * the changes recorded while it was closed, oldest first, so a duck reads them
 * as one turn instead of one wake per file (§4).
 */
export type WakeEvent =
  | { kind: "file"; id: string; roomId: string; change: ChangeRecord }
  | { kind: "message"; id: string; roomId: string; message: Message }
  | { kind: "turn"; id: string; roomId: string; message: Message; part: MessagePart }
  | { kind: "action"; id: string; roomId: string; action: SurfaceAction }
  | { kind: "comment"; id: string; roomId: string; comment: SurfaceComment }
  | { kind: "call"; id: string; roomId: string; duckId: string; input: string }
  | { kind: "schedule"; id: string; roomId: string; routineId: string }
  | { kind: "app"; id: string; roomId: string; changes: ChangeRecord[] }

/** A duck a hook asks the router to wake, with the input it should receive (§2). */
export const WakeRequestSchema = z.object({
  duckId: z.string().min(1),
  input: z.string().optional(),
})
export type WakeRequest = z.infer<typeof WakeRequestSchema>

/** The room's watch list, as `files.changed` passes it to a handler (§2). */
export interface RoomWatch {
  roomId: string
  watch: WatchList
  /** Linked workspace subscriptions are derived from the library, never copied into paths. */
  workspaces?: ChannelWorkspace[]
  /** Inactive legacy entries are preserved when a tool updates the rest of the list. */
  paused?: string[]
}

/** Page metadata belongs to the chat, independently of content versions. */
export const PageUpdateSchema = z.object({
  expectedVersion: z.number().int().positive(),
  roomId: z.string().min(1),
  tabId: z.string().min(1),
  change: z.union([
    z.object({ title: z.string().trim().min(1) }).strict(),
    z.object({ pinned: z.boolean() }).strict(),
  ]),
})

export function updatedPage(body: unknown, update: z.infer<typeof PageUpdateSchema>): Tab {
  const page = TabSchema.parse(body)
  if (page.roomId !== update.roomId || page.id !== update.tabId || isChannelTab(page)) {
    throw new Error("No such page in this chat")
  }
  return {
    ...page,
    pinned: page.pinned ?? true,
    ...update.change,
    ...("title" in update.change ? { titleOrigin: "explicit" as const } : {}),
  }
}

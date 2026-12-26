import { z } from "zod"

import { DuckBudgetSchema, DuckMemorySchema, DuckSpecSchema } from "./duck"
import { InstalledPluginSchema, InstalledSkillSchema, MarketCatalogSchema } from "./market"
import { LogEpochSchema, MessageSchema } from "./message"
import { RoomSchema, TabSchema, UnreadSchema, WatchListSchema } from "./room"
import { SettingsSchema } from "./settings"
import { SurfaceSchema } from "./surface"
import { WorkspaceChannelSchema, WorkspaceLibrarySchema, WorkspaceSchema } from "./workspace"

/**
 * Every document kind the engine commits and the wire ships (§12): a room log
 * segment and its index, the surface structure, a duck's spec, memories and
 * spend, the room and tab metadata, the room's watch list, an unread mark, the
 * settings, an installed skill and plugin, and the cached catalog.
 */
export const DOCUMENT_KINDS = [
  "room",
  "tab",
  "unread",
  "room-log-segment",
  "room-log-index",
  "room-watch",
  "workspaces",
  "surface",
  "duck-spec",
  "duck-memory",
  "duck-budget",
  "settings",
  "skill",
  "plugin",
  "market-catalog",
] as const

export const DocumentKindSchema = z.enum(DOCUMENT_KINDS)
export type DocumentKind = z.infer<typeof DocumentKindSchema>

/** One log segment's body: the messages it holds, under the header the index lists (§6, §12). */
export const RoomLogSegmentBodySchema = z.object({
  roomId: z.string().min(1),
  index: z.number().int().nonnegative(),
  messages: z.array(MessageSchema),
})
export type RoomLogSegmentBody = z.infer<typeof RoomLogSegmentBodySchema>

/** One segment's header, as the index counts it (§12). */
export const RoomLogSegmentHeaderSchema = z.object({
  index: z.number().int().nonnegative(),
  count: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
})
export type RoomLogSegmentHeader = z.infer<typeof RoomLogSegmentHeaderSchema>

/**
 * A room's last line, as the sidebar shows it for a room nobody has open: the time of the room's
 * newest message, system cards included, which the unread dot compares each tab's mark with, and
 * the one line of the newest message a person or duck wrote, which the entry shows (§4, §6). The
 * message that line came from is named too, so an edit or a removal can tell whether it is the
 * message the line describes (§12).
 */
export const RoomLogLastSchema = z.object({
  at: z.number().int().nonnegative(),
  preview: z.string().min(1).optional(),
  messageId: z.string().min(1).optional(),
})
export type RoomLogLast = z.infer<typeof RoomLogLastSchema>

/**
 * The log index's body: every segment a room has and what each holds, so a
 * reader opens only the segments it needs, and the room's last line, so a
 * connection that has another room open still shows it (§11, §12). The summary
 * is optional because an index written before it existed has none (§12).
 */
export const RoomLogIndexBodySchema = z.object({
  roomId: z.string().min(1),
  segments: z.array(RoomLogSegmentHeaderSchema),
  logEpoch: LogEpochSchema.optional(),
  last: RoomLogLastSchema.optional(),
})
export type RoomLogIndexBody = z.infer<typeof RoomLogIndexBodySchema>

/** A room's watch-list document, keyed by the room it belongs to (§4, §12). */
export const RoomWatchBodySchema = z.object({
  roomId: z.string().min(1),
  watch: WatchListSchema,
})
export type RoomWatchBody = z.infer<typeof RoomWatchBodySchema>

// Earlier workspace documents stored individual filenames and one notification choice per chat.
// Normalize on read in both the core and client. The next ordinary edit writes the current format.
const PreviousFolder = WorkspaceSchema.omit({ kind: true, channels: true }).extend({
  channels: z.array(WorkspaceChannelSchema.omit({ watches: true }).extend({
    files: z.array(z.string().min(1)),
    notify: z.boolean(),
  })),
})
const StoredWorkspaces = z.union([
  WorkspaceLibrarySchema,
  z.object({ folders: z.array(PreviousFolder) }).transform(({ folders }) => ({
    folders: folders.map(({ channels, ...folder }) => ({
      ...folder,
      kind: "dir" as const,
      channels: channels.map(({ files, notify, ...connection }) => ({
        ...connection,
        watches: files.map((path) => ({
          path, kind: "file" as const, enabled: true, ...(!notify && { quiet: true }),
        })),
      })),
    })),
  })),
])

/**
 * The body of every document kind (§12). A writer validates what it commits
 * with it and a reader shapes what a patch delivered, so no kind travels with a
 * body nobody defined.
 */
export const DOCUMENT_BODY_SCHEMAS = {
  room: RoomSchema,
  tab: TabSchema,
  unread: UnreadSchema,
  "room-log-segment": RoomLogSegmentBodySchema,
  "room-log-index": RoomLogIndexBodySchema,
  "room-watch": RoomWatchBodySchema,
  workspaces: StoredWorkspaces,
  surface: SurfaceSchema,
  "duck-spec": DuckSpecSchema,
  "duck-memory": DuckMemorySchema,
  "duck-budget": DuckBudgetSchema,
  settings: SettingsSchema,
  skill: InstalledSkillSchema,
  plugin: InstalledPluginSchema,
  "market-catalog": MarketCatalogSchema,
} satisfies { [K in DocumentKind]: z.ZodTypeAny }

/** The schema one kind's body must match, typed to the body that kind carries (§12). */
export function documentBodySchema<K extends DocumentKind>(
  kind: K,
): (typeof DOCUMENT_BODY_SCHEMAS)[K] {
  return DOCUMENT_BODY_SCHEMAS[kind]
}

/**
 * One stored document as a client receives it: its kind, its id, the version
 * this body is, and the body itself (§11, §12). A body is opaque to the wire.
 */
export const DocumentEnvelopeSchema = z.object({
  kind: DocumentKindSchema,
  id: z.string().min(1),
  version: z.number().int().nonnegative(),
  body: z.unknown(),
})
export type DocumentEnvelope = z.infer<typeof DocumentEnvelopeSchema>

/**
 * One document the engine writes in a commit (§12). The store assigns the
 * version; the writer names the kind, the id and the body.
 */
export const DocumentWriteSchema = z.strictObject({
  kind: DocumentKindSchema,
  id: z.string().min(1),
  body: z.unknown(),
})
export type DocumentWrite = z.infer<typeof DocumentWriteSchema>

/**
 * One document a commit retires (§12): reads and listings stop returning it,
 * as though it had never been written. The engine keeps the tombstone.
 */
export const DocumentRetireSchema = z.strictObject({
  kind: DocumentKindSchema,
  id: z.string().min(1),
})
export type DocumentRetire = z.infer<typeof DocumentRetireSchema>

/** The schema version row, so a build refuses a database it cannot read (§12). */
export const SchemaVersionRowSchema = z.object({
  version: z.number().int().nonnegative(),
})
export type SchemaVersionRow = z.infer<typeof SchemaVersionRowSchema>

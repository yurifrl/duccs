import { z } from "zod"

import { MessagePartSchema } from "./message"
import { SurfaceSchema } from "./surface"

/** Which document kind the target writes (§10). */
export const SAVE_ENTRY_KINDS = ["message", "surface"] as const
export const SaveEntryKindSchema = z.enum(SAVE_ENTRY_KINDS)
export type SaveEntryKind = z.infer<typeof SaveEntryKindSchema>

/** What a save target receives: a message's parts, or a surface version and its resolved body (§10). */
export const SaveEntrySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("message"),
    title: z.string(),
    room: z.string().min(1),
    parts: z.array(MessagePartSchema),
  }),
  z.object({
    kind: z.literal("surface"),
    title: z.string(),
    room: z.string().min(1),
    surface: SurfaceSchema,
    /** Resolved from the surface's `sourceHash` before the target sees it (§6, §10). */
    body: z.instanceof(Uint8Array),
  }),
])
export type SaveEntry = z.infer<typeof SaveEntrySchema>

/** A save destination a plugin registers (§10). */
export interface SaveTarget {
  id: string
  name: string
  save(entry: SaveEntry): Promise<{ path: string }>
}

/** One save destination, as `save.targets` lists it (§10, §11). */
export const SaveTargetInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
})
export type SaveTargetInfo = z.infer<typeof SaveTargetInfoSchema>

/** What `save.targets` answers (§10, §11): every target a plugin registered. */
export const SaveTargetsReplySchema = z.object({ targets: z.array(SaveTargetInfoSchema) })
export type SaveTargetsReply = z.infer<typeof SaveTargetsReplySchema>

/**
 * What `save.run` names (§10): a target, and the message or the one surface
 * version it writes. The core resolves the entry and hands it over, so the
 * interface never assembles one.
 */
export const SaveRunSchema = z.object({
  target: z.string().min(1),
  /** When provided, only export an entry belonging to this room. */
  roomId: z.string().min(1).optional(),
  kind: SaveEntryKindSchema,
  /** The message's id, or the surface's. */
  id: z.string().min(1),
  /** The surface version; the newest when absent (§6, §10). */
  version: z.number().int().nonnegative().optional(),
})
export type SaveRun = z.infer<typeof SaveRunSchema>

/** Room exports name one current message or one published page version. */
export const RoomSaveRunSchema = SaveRunSchema.required({ roomId: true }).strict()
  .refine(entry => (entry.kind === "surface") === (entry.version !== undefined), "Only pages require a version")

/** What `save.run` answers (§10): where the target wrote it. */
export const SaveRunReplySchema = z.object({ path: z.string().min(1) })
export type SaveRunReply = z.infer<typeof SaveRunReplySchema>

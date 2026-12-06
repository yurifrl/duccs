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
    /** Resolved from the surface's `bodyHash` before the target sees it. */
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

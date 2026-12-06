import { z } from "zod"

/**
 * Every document kind the engine commits and the wire ships (§12): a room log
 * segment and its index, the surface structure, a duck's spec, memories and
 * spend, the room and tab metadata, the room's watch list, an unread mark, and
 * the settings.
 */
export const DOCUMENT_KINDS = [
  "room",
  "tab",
  "unread",
  "room-log-segment",
  "room-log-index",
  "room-watch",
  "surface",
  "duck-spec",
  "duck-memory",
  "duck-budget",
  "settings",
] as const

export const DocumentKindSchema = z.enum(DOCUMENT_KINDS)
export type DocumentKind = z.infer<typeof DocumentKindSchema>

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

/** The schema version row, so a build refuses a database it cannot read (§12). */
export const SchemaVersionRowSchema = z.object({
  version: z.number().int().nonnegative(),
})
export type SchemaVersionRow = z.infer<typeof SchemaVersionRowSchema>

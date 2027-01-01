import { z } from "zod"

import { PictureIdSchema, PictureNameSchema } from "./picture"

/**
 * The parts that reference no other part (§6): the text block, a tool call and
 * a message reference. The catalog's blocks and the message itself point back
 * into these, so they live below both and import neither.
 */

const id = z.string().min(1)
export const FileRefSchema = z.object({ kind: z.literal("file"), id })
export const DuckRefSchema = z.object({ kind: z.literal("duck"), id })
export const SurfaceRefSchema = z.object({ kind: z.literal("surface"), id })
export const PictureRefSchema = z.object({
  kind: z.literal("picture"), id: PictureIdSchema, name: PictureNameSchema,
})

/** What a save, a reaction or a link follows (§6). */
export const MessageRefSchema = z.discriminatedUnion("kind", [
  FileRefSchema, DuckRefSchema, SurfaceRefSchema, PictureRefSchema,
])
export type MessageRef = z.infer<typeof MessageRefSchema>

/**
 * The `text` component as a block: its part is the text part itself, so a tool
 * that posts the component posts the part the room shows (§6).
 */
export const TextPartSchema = z.object({ type: z.literal("text"), text: z.string() })
export type TextPart = z.infer<typeof TextPartSchema>

/** A tool call as the room shows it: its name, its state, and a line of output when it has one. */
export const ToolPartSchema = z.object({
  type: z.string().regex(/^tool-.+/),
  state: z.enum(["running", "done", "interrupted"]),
  output: z.string().optional(),
})
export type ToolPart = z.infer<typeof ToolPartSchema>

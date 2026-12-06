import { z } from "zod"

import { CatalogBlockSchema, TextBlockSchema } from "./catalog"
import type { DuckId } from "./duck"

/** What a save, a reaction or a link follows (§6). */
export const MessageRefSchema = z.object({
  kind: z.enum(["file", "duck", "surface"]),
  id: z.string().min(1),
})
export type MessageRef = z.infer<typeof MessageRefSchema>

/** The text part: the same definition as the catalog's `text` component (§6). */
export const TextPartSchema = TextBlockSchema

/** A tool call as the room shows it: its name, its state, and a line of output when it has one. */
export const ToolPartSchema = z.object({
  type: z.string().regex(/^tool-.+/),
  state: z.enum(["running", "done", "interrupted"]),
  output: z.string().optional(),
})

/**
 * One part of a message (§6): text, a `tool-<name>` part, or a catalog block.
 * A block carries the component's props under `data`.
 */
export const MessagePartSchema = z.union([TextPartSchema, ToolPartSchema, CatalogBlockSchema])
export type MessagePart = z.infer<typeof MessagePartSchema>

/** One message in a room log (§6). A reply carries `threadRoot`. */
export const MessageSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  author: z.union([z.literal("you"), z.string().min(1)]),
  at: z.number().int().nonnegative(),
  parts: z.array(MessagePartSchema),
  threadRoot: z.string().min(1).optional(),
  refs: z.array(MessageRefSchema).optional(),
})
export type Message = z.infer<typeof MessageSchema>

/** Who wrote a message: you, or a duck. */
export type MessageAuthor = "you" | DuckId

import { z } from "zod"

import { MessagePartSchema } from "./catalog"
import type { DuckId } from "./duck"
import { MessageRefSchema } from "./part"

export { type MessagePart, MessagePartSchema } from "./catalog"
export {
  type MessageRef,
  MessageRefSchema,
  type TextPart,
  TextPartSchema,
  type ToolPart,
  ToolPartSchema,
} from "./part"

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

import { z } from "zod"

import { ModelRefSchema } from "./duck"
import { MessagePartSchema } from "./message"

/**
 * The prompt workshop (§8): what the core assembles for one duck, what a replay
 * of a recorded change would have posted, and the reaction records that say why
 * a duck answered or stayed quiet. Nothing here writes a message: a replay runs
 * in a scratch conversation and posts nothing, so a prompt is edited without
 * the room seeing a draft.
 */

/** Where one section of the system prompt came from (§8). */
export const PROMPT_SECTION_SOURCES = [
  "base",
  "instructions",
  "reply-style",
  "memories",
  "skills",
  "capability",
  "hook",
] as const
export const PromptSectionSourceSchema = z.enum(PROMPT_SECTION_SOURCES)
export type PromptSectionSource = z.infer<typeof PromptSectionSourceSchema>

/** One section of a resolved prompt, in the order the core joins it (§8). */
export const ResolvedSectionSchema = z.object({
  /** The section's own id, such as `capability:canvas`. */
  id: z.string().min(1),
  order: z.number().int(),
  text: z.string(),
  source: PromptSectionSourceSchema,
  /** Which capability, skill or hook wrote it, when one did (§8). */
  sourceId: z.string().min(1).optional(),
})
export type ResolvedSection = z.infer<typeof ResolvedSectionSchema>

/** One tool a duck may call, as the workshop lists it (§5, §8). */
export const ResolvedToolSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  /** The capability or plugin that granted it — never the tool's own (§2, §8). */
  source: z.string().min(1),
})
export type ResolvedTool = z.infer<typeof ResolvedToolSchema>

/**
 * The input the next turn would carry (§3, §8): the instruction the wake brings,
 * the room digest, and whether the duck is blind to it.
 */
export const ResolvedInputSchema = z.object({
  instruction: z.string(),
  digest: z.string(),
  blind: z.boolean(),
})
export type ResolvedInput = z.infer<typeof ResolvedInputSchema>

/**
 * What `prompt.resolve` answers (§8): the exact system text, the sections it was
 * joined from with their source, the tools, the input the next turn would carry,
 * and what one turn of it would cost at the duck's model.
 */
export const ResolvedPromptSchema = z.object({
  duckId: z.string().min(1),
  /** The room the resolution was made against; absent for a bare spec (§8). */
  roomId: z.string().min(1).optional(),
  system: z.string(),
  sections: z.array(ResolvedSectionSchema),
  tools: z.array(ResolvedToolSchema),
  input: ResolvedInputSchema,
  /** The model the duck runs; absent for a code duck, which calls none (§3, §8). */
  model: ModelRefSchema.optional(),
  estimate: z.object({
    tokens: z.number().int().nonnegative(),
    costUsd: z.number().nonnegative(),
  }),
})
export type ResolvedPrompt = z.infer<typeof ResolvedPromptSchema>

/**
 * What `replay.run` answers (§8): the parts the turn would have posted and what
 * it cost, in a scratch conversation that posted nothing.
 */
export const ReplayResultSchema = z.object({
  /** The scratch conversation the replay ran in, so its cost is attributable (§5, §8). */
  conversationId: z.string().min(1),
  parts: z.array(MessagePartSchema),
  /** The turn's step marks, epoch ms (§8). */
  timings: z.record(z.string(), z.number()),
  tokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
})
export type ReplayResult = z.infer<typeof ReplayResultSchema>

/** How a reaction ended: the turn's status, or `dropped` for a wake a hook declined (§2, §8). */
export const REACTION_STATUSES = ["ok", "error", "interrupted", "parked", "dropped"] as const
export const ReactionStatusSchema = z.enum(REACTION_STATUSES)
export type ReactionStatus = z.infer<typeof ReactionStatusSchema>

/** Where a duck's conversation stood when its turn was offered (§4, §8). */
export const REACTION_QUEUE_STATES = ["idle", "running", "queued"] as const
export const ReactionQueueSchema = z.enum(REACTION_QUEUE_STATES)
export type ReactionQueue = z.infer<typeof ReactionQueueSchema>

/**
 * One reaction record (§8): a duck the core woke for one change — the pattern
 * that matched and why, what its `duck.wake` hook answered, where it stood in
 * the queue, and how the turn ended with its timings. It is what makes "why did
 * this duck answer and that one not" a question the app can answer.
 */
export const ReactionRecordSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  /** The causality's id: the change, message, turn or call that woke it (§4, §8). */
  eventId: z.string().min(1).optional(),
  duckId: z.string().min(1),
  /** Why the router chose this duck: the mention, the pattern, the routine or the call. */
  why: z.string().min(1),
  queue: ReactionQueueSchema,
  /** What the `duck.wake` hook answered: whether it dropped the turn, and the wakes it added. */
  hook: z.object({ drop: z.boolean(), wake: z.array(z.string().min(1)) }),
  status: ReactionStatusSchema,
  tokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  /** The turn's step marks, epoch ms (§8). */
  timings: z.record(z.string(), z.number()),
  at: z.number().int().nonnegative(),
})
export type ReactionRecord = z.infer<typeof ReactionRecordSchema>

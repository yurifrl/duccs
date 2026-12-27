import { z } from "zod"

import { ReactionQueueSchema, ReactionStatusSchema } from "./workshop"

/**
 * A delivery (§4, §8): one event handed to one duck. The row is written when the duck is chosen,
 * before its turn, and it is the same row that later says how the turn ended. So "who was woken,
 * why, and what became of it" has one record, and a turn that has not started yet is on disk.
 */

/** What made the delivery: the person, the system, or another delivery's turn. */
export const DeliveryCauseSchema = z.enum([
  /** A message the person posted. */
  "person",
  /** A save, or the catch-up after the window reopened. */
  "file",
  /** A routine's trigger. */
  "routine",
  /** A call that names its duck: a tool, a surface action or a comment. */
  "call",
  /** A hook asked for the wake. */
  "hook",
  /** Another duck spoke, and this one listens for others. */
  "duck",
  /** The channel's own agent handed the event to this duck. */
  "channel",
])
export type DeliveryCause = z.infer<typeof DeliveryCauseSchema>

/** Which of a duck's waiting places the delivery takes: the queue's own lanes (§4). */
export const DeliveryLaneSchema = z.enum(["manual", "routine"])
export type DeliveryLane = z.infer<typeof DeliveryLaneSchema>

/** Waiting, running, or how it ended: an ended delivery carries the reaction record's status. */
export const DeliveryStateSchema = z.union([z.enum(["queued", "running"]), ReactionStatusSchema])
export type DeliveryState = z.infer<typeof DeliveryStateSchema>

/** A delivery that has not ended: what a restart finds still to do. */
export function isOpen(state: DeliveryState): state is "queued" | "running" {
  return state === "queued" || state === "running"
}

/**
 * What a quick check found before a turn chose who answers (§4, §8): how sure it was of each duck,
 * and how sure it had to be. Kept with the delivery so "why this duck and not that one" can be read
 * back.
 */
export const DeliveryDecisionSchema = z.strictObject({
  /** How sure the check was of each duck, by duck id, from 0 to 1. */
  scores: z.record(z.string(), z.number()),
  /** How sure it had to be for a duck to answer. */
  certainty: z.number(),
})
export type DeliveryDecision = z.infer<typeof DeliveryDecisionSchema>

export const DeliverySchema = z.strictObject({
  id: z.string().min(1),
  roomId: z.string().min(1),
  duckId: z.string().min(1),
  /** The event to rebuild the turn from: its kind and id. A save names its change record. */
  event: z.strictObject({ kind: z.string().min(1), id: z.string().min(1) }),
  cause: DeliveryCauseSchema,
  /** The delivery whose turn made this one; absent when the event itself made it. */
  causedBy: z.string().min(1).optional(),
  /** Why this duck was chosen: the mention, the pattern, the routine or the call. */
  why: z.string().min(1),
  lane: DeliveryLaneSchema,
  /**
   * Whether a restart may start it again when it never began: true for a message the person posted.
   * A turn that carries private context is never resumable, because that context is never stored.
   */
  resumable: z.boolean(),
  state: DeliveryStateSchema,
  /** Where the duck's conversation stood when the delivery was made (§4). */
  queue: ReactionQueueSchema,
  /** What the `duck.wake` hook answered, once the turn was offered to it. */
  hook: z.strictObject({ drop: z.boolean(), wake: z.array(z.string().min(1)) }).optional(),
  /** What a quick check found during this delivery's turn, when it ran one. */
  decision: DeliveryDecisionSchema.optional(),
  tokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  /** The turn's step marks, epoch ms (§8). */
  timings: z.record(z.string(), z.number()),
  at: z.number().int().nonnegative(),
})
export type Delivery = z.infer<typeof DeliverySchema>

import { z } from "zod"

import { DeliveryCauseSchema, DeliveryDecisionSchema, DeliveryStateSchema } from "./delivery"

/**
 * What the debug views read from the core (§8, §11): one snapshot of every agent
 * in every room, with the queue slot, turn timings, engine state, parked calls
 * and the recent trace that led there. It is an observation, never a control:
 * answering a call or clearing a room is still a normal command.
 */

/** The steps a turn is measured at, in the order they happen (§8). */
export const TURN_STEPS = [
  "event",
  "routed",
  "submitted",
  "firstToken",
  "firstCall",
  "partCommitted",
  "posted",
] as const

export type TurnTimingStep = (typeof TURN_STEPS)[number]

export type TurnTimings = Partial<Record<TurnTimingStep, number>>

/** One conversation's place in the turn queue: nothing, running, or waiting behind it (§4). */
export const DebugQueueSchema = z.enum(["idle", "queued", "running"])
export type DebugQueue = z.infer<typeof DebugQueueSchema>

/** What a running turn is doing right now, in the debug view's own words. */
export const DebugPhaseSchema = z.enum([
  "idle",
  "queued",
  "model",
  "tool",
  "parked",
  "retrying",
  "error",
])
export type DebugPhase = z.infer<typeof DebugPhaseSchema>

/** Where a trace line came from, so the view can colour it. */
export const DebugSourceSchema = z.enum(["core", "routed", "engine", "provider", "tool", "error"])
export type DebugSource = z.infer<typeof DebugSourceSchema>

/** One tool call of the round in flight, as the engine reports it (§5). */
export const DebugCallSchema = z.object({
  callId: z.string(),
  name: z.string(),
  state: z.enum(["pending", "running", "sleeping", "waiting", "done"]),
  output: z.string().optional(),
})
export type DebugCall = z.infer<typeof DebugCallSchema>

/** A parked call the core still holds, and the deadline the tool set, if any (§5). */
export const DebugWaitSchema = z.object({
  callId: z.string(),
  name: z.string().optional(),
  until: z.number().optional(),
})
export type DebugWait = z.infer<typeof DebugWaitSchema>

/**
 * What the engine's own live document says beyond the room's public LiveTurn:
 * retry/deferred waits, compaction and nested tool counts. Enough to tell a slow
 * model from a run that is sleeping before its next attempt.
 */
export const DebugEngineSchema = z.object({
  running: z.boolean(),
  /** Tool rounds so far in the current run. */
  turns: z.number().optional(),
  /** The generation attempt in flight, when a run has one. */
  generationAttempt: z.number().optional(),
  /** Epoch ms of the next provider attempt, while one is backed off. */
  retryAt: z.number().optional(),
  retryError: z.string().optional(),
  /** Epoch ms the provider asked to be polled again, when a request was deferred. */
  deferredAt: z.number().optional(),
  /** Nested tool calls of the running round. */
  nestedCalls: z.number(),
  /** Compactions running right now. */
  compactions: z.number(),
  /** The newest compaction failure, if one has not been cleared. */
  compactionFailure: z.string().optional(),
})
export type DebugEngine = z.infer<typeof DebugEngineSchema>

/** One timestamped line of the turn's trace, newest last. */
export const DebugTraceEntrySchema = z.object({
  at: z.number(),
  source: DebugSourceSchema,
  text: z.string(),
})
export type DebugTraceEntry = z.infer<typeof DebugTraceEntrySchema>

export const DebugAgentSchema = z.object({
  conversationId: z.string(),
  roomId: z.string(),
  /** The room as `roomLabel` writes it, so a view draws it as given. */
  roomName: z.string(),
  duckId: z.string(),
  duckName: z.string(),
  /** `provider/model`, when one is resolved for this duck. */
  model: z.string().optional(),
  queue: DebugQueueSchema,
  phase: DebugPhaseSchema,
  /** Epoch ms the current turn's event arrived; absent when the clock has no open turn. */
  startedAt: z.number().optional(),
  /** The duck's configured turn timeout in ms (§3). */
  timeoutMs: z.number(),
  timings: z.partialRecord(z.enum(TURN_STEPS), z.number()),
  live: z.object({
    /** Characters written so far in this turn. */
    textLength: z.number(),
    calls: DebugCallSchema.array(),
    running: z.boolean(),
    failure: z.object({ reason: z.string(), detail: z.string().optional() }).optional(),
  }),
  engine: DebugEngineSchema,
  waits: DebugWaitSchema.array(),
  trace: DebugTraceEntrySchema.array(),
})
export type DebugAgent = z.infer<typeof DebugAgentSchema>

/** One duck a message was handed to, as the routing view draws it (§4, §8). */
export const DebugRouteStepSchema = z.object({
  id: z.string(),
  duckId: z.string(),
  duckName: z.string(),
  cause: DeliveryCauseSchema,
  /** The step whose turn handed the message on to this one. */
  causedBy: z.string().optional(),
  why: z.string(),
  state: DeliveryStateSchema,
  /** Why it has not started, while it is queued. */
  hold: z.string().optional(),
  /** What a quick check found during this step's turn: every duck's score, and the bar it had to clear. */
  decision: DeliveryDecisionSchema.optional(),
})
export type DebugRouteStep = z.infer<typeof DebugRouteStepSchema>

/** One message and everyone it reached: who was asked, by whom, why, and how each turn ended (§8). */
export const DebugRouteSchema = z.object({
  eventId: z.string(),
  roomId: z.string(),
  /** The room as `roomLabel` writes it, so a view draws it as given. */
  roomName: z.string(),
  at: z.number(),
  /** The message's own words, cut short. */
  text: z.string(),
  steps: DebugRouteStepSchema.array(),
})
export type DebugRoute = z.infer<typeof DebugRouteSchema>

export const DebugSnapshotSchema = z.object({
  generatedAt: z.number(),
  /** How many turns one room may run at once (§4). */
  roomLimit: z.number(),
  agents: DebugAgentSchema.array(),
  /** The newest messages and where each went, newest first. */
  routes: DebugRouteSchema.array(),
})
export type DebugSnapshot = z.infer<typeof DebugSnapshotSchema>

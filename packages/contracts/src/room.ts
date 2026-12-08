import { z } from "zod"

import { MAX_FANOUT_PER_SAVE } from "./limits"
import type { Message, MessagePart } from "./message"
import { type SurfaceAction, type SurfaceComment, SurfaceRendererSchema } from "./surface"

/** One room's identity and settings (§1, §4). */
export const RoomSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** The room's members, in roster order. */
  duckIds: z.array(z.string().min(1)),
  /** Ducks that may start per save without a model call (§4). */
  fanOutPerSave: z.number().int().positive().max(MAX_FANOUT_PER_SAVE),
})
export type Room = z.infer<typeof RoomSchema>

/** A tab beside the chat; the type says what it can show (§6). */
export const TabSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  /** Set on a canvas tab: the duck that owns it. */
  duckId: z.string().min(1).optional(),
  /** canvas.json-render, canvas.openui, html, markdown or files (§6). */
  type: z.string().min(1),
  /**
   * Set on a canvas tab: the renderer that draws its surface, recorded when the
   * core writes the tab so no client reads it back out of `type` (§6).
   */
  renderer: SurfaceRendererSchema.optional(),
  /** Set on a tab that shows a surface: which one, so a duck may keep several tabs (§6). */
  surfaceId: z.string().min(1).optional(),
  title: z.string(),
})
export type Tab = z.infer<typeof TabSchema>

/** An unread mark on a tab (§1, §4). */
export const UnreadSchema = z.object({
  roomId: z.string().min(1),
  tabId: z.string().min(1),
  at: z.number().int().nonnegative(),
})
export type Unread = z.infer<typeof UnreadSchema>

/** The files a room watches, as `watch.set` replaces them (§4). */
export const WatchListSchema = z.object({
  roomId: z.string().min(1),
  paths: z.array(z.string().min(1)),
})
export type WatchList = z.infer<typeof WatchListSchema>

/** The watcher's per-room cursor: the hash each watched file had when last it looked (§4). */
export const ChangeCursorSchema = z.object({
  roomId: z.string().min(1),
  files: z.record(z.string(), z.string()),
  at: z.number().int().nonnegative(),
})
export type ChangeCursor = z.infer<typeof ChangeCursorSchema>

/** One grouped save as the card and the replay see it (§4, §8). */
export const ChangeRecordSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  path: z.string().min(1),
  at: z.number().int().nonnegative(),
  hash: z.string().min(1),
  /** The unified diff, when the file was small enough to diff. */
  diff: z.string().optional(),
  /** A deletion is a change record with no diff (§4). */
  deleted: z.boolean().optional(),
  /** Above the 1 MB cap the card says it was too large to diff (§11). */
  tooLarge: z.boolean().optional(),
})
export type ChangeRecord = z.infer<typeof ChangeRecordSchema>

/** One `files.search` hit (§2, §7). */
export const FileMatchSchema = z.object({
  path: z.string().min(1),
  line: z.number().int().positive().optional(),
  text: z.string().optional(),
})
export type FileMatch = z.infer<typeof FileMatchSchema>

/** How a turn ended; what the `turn` event carries when it settles (§2, §4). */
export const TurnOutcomeSchema = z.object({
  status: z.enum(["ok", "error", "interrupted", "parked"]),
  tokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  error: z.string().optional(),
})
export type TurnOutcome = z.infer<typeof TurnOutcomeSchema>

/**
 * What started a wake. Every wake carries its causality's id (§4). An `app`
 * wake is the catch-up when the window reopens: the room the cursor names, and
 * the changes recorded while it was closed, oldest first, so a duck reads them
 * as one turn instead of one wake per file (§4).
 */
export type WakeEvent =
  | { kind: "file"; id: string; roomId: string; change: ChangeRecord }
  | { kind: "message"; id: string; roomId: string; message: Message }
  | { kind: "turn"; id: string; roomId: string; message: Message; part: MessagePart }
  | { kind: "action"; id: string; roomId: string; action: SurfaceAction }
  | { kind: "comment"; id: string; roomId: string; comment: SurfaceComment }
  | { kind: "call"; id: string; roomId: string; duckId: string; input: string }
  | { kind: "schedule"; id: string; roomId: string; routineId: string }
  | { kind: "app"; id: string; roomId: string; changes: ChangeRecord[] }

/** A duck a hook asks the router to wake, with the input it should receive (§2). */
export const WakeRequestSchema = z.object({
  duckId: z.string().min(1),
  input: z.string().optional(),
})
export type WakeRequest = z.infer<typeof WakeRequestSchema>

/** The room's watch list, as `files.changed` passes it to a handler (§2). */
export interface RoomWatch {
  roomId: string
  watch: WatchList
}

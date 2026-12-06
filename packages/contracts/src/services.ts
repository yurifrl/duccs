import type { DocumentWrite } from "./documents"
import type { DuckInput, DuckSpec } from "./duck"
import type { ConversationEntry } from "./engine"
import type { CanvasTab, StoredSurface, Surface, SurfaceInput, SurfaceWriteInput } from "./surface"
import type { WaitKey } from "./tools"

/**
 * The core's services a plugin cannot build for itself (§2, §4, §5): the watch
 * tables behind the watcher, the roster and the chain rules behind `ask_duck`,
 * and the admission of a turn behind a driver. A plugin reaches these through
 * `CoreServices`; none of them hands a plugin the database, the router or the
 * engine's transaction.
 */

/** One duck call a tool asks the core to run (§5). */
export interface DuckCallRequest {
  roomId: string
  /** The caller's conversation, which the answer is signalled back to. */
  conversationId: string
  /** The duck asked. */
  duckId: string
  question: string
  /** The key the caller's own call parks on, which the core answers with the output (§5). */
  wait: WaitKey
}

/** What the core started: the call's own conversation, and the duck the room names. */
export interface DuckCallStarted {
  kind: "started"
  conversationId: string
  name: string
}

/** What the core refused, in the one line the caller reads. */
export interface DuckCallRefused {
  kind: "refused"
  reason: string
}

export type DuckCallOutcome = DuckCallStarted | DuckCallRefused

/** The room's ducks, and calling one (§3, §5). */
export interface DuckPort {
  /** The room's roster in order, each spec parsed; an unreadable spec is skipped (§3). */
  roster(roomId: string): Promise<DuckSpec[]>
  /**
   * Runs one duck call in a conversation of its own and answers the caller's
   * park with the duck's output. Refuses, in one line, a duck already in the
   * chain, a chain deeper than `MAX_DUCK_CALL_DEPTH`, and a duck not installed
   * in the room (§4, §5), so a tool never reads the chain off a conversation id.
   */
  call(request: DuckCallRequest): Promise<DuckCallOutcome>
}

/** The core's turn machinery: the one way a driver admits a turn (§3 step 5). */
export interface TurnPort {
  /**
   * Submits one turn of a duck and resolves with the entries it wrote once it
   * can run no more — a parked call is idle, not stuck. The core mints the
   * submission id and settles the client's request, and only this turn's entries
   * come back, so a driver keeps no cursor and no ref of its own (§5).
   */
  run(input: DuckInput): Promise<ConversationEntry[]>
}

/**
 * The surface store behind a canvas (§6): versions, drafts and the tabs they
 * are drawn in. A plugin that carries the `canvas` capability reaches it here
 * and never owns a version table of its own.
 */
export interface SurfacePort {
  /** Creates a surface and its first version. */
  create(input: SurfaceInput): Promise<StoredSurface>
  /** Writes version N+1, reusing any bytes that did not change. */
  write(surfaceId: string, input: SurfaceWriteInput): Promise<StoredSurface>
  /**
   * Writes the draft the next version would have, without publishing it (§6 step
   * 2). Progress commits call this at most once a second; the body comes back so
   * the next patch starts from it.
   */
  draft(conversationId: string, surfaceId: string, input: SurfaceWriteInput): Promise<StoredSurface>
  /**
   * The writes that publish every draft one conversation made, as version N+1
   * with its tab marked unseen (§6 step 4). The caller commits them together
   * with the call's result and the part that names it, so a version and its
   * message land in one document write.
   */
  promote(conversationId: string): Promise<DocumentWrite[]>
  /**
   * One version, or the current bytes when `version` is left out: the draft
   * while a call builds, else the newest published version (§6).
   */
  read(surfaceId: string, version?: number): Promise<StoredSurface | undefined>
  /** Every published version of one surface, oldest first. */
  versions(surfaceId: string): Promise<Surface[]>
  /** The surfaces and canvases of one room, newest published version of each. */
  list(roomId: string): Promise<StoredSurface[]>
  /** The room's canvas tabs, with the version each one shows (§6). */
  listTabs(roomId: string): Promise<CanvasTab[]>
}

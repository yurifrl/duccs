import type { DuckInput, DuckSpec } from "./duck"
import type { ConversationEntry } from "./engine"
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

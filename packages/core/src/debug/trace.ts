import type { DebugSource, DebugTraceEntry } from "@duck/contracts"

/**
 * The recent lines of a conversation's trace (§8): what the core, the engine and the
 * tools did, newest last. Bounded per conversation and across conversations, so a
 * long-lived core keeps the last few turns of the ducks being looked at without a
 * log file to parse. The debug view is the only reader.
 */
export interface DebugTrace {
  note(conversationId: string, source: DebugSource, text: string): void
  entries(conversationId: string): DebugTraceEntry[]
}

/** How many lines one conversation keeps before the oldest are dropped. */
const LINES_PER_CONVERSATION = 160
/** How many conversations keep lines at all; the least recently written goes first. */
const CONVERSATIONS = 256

export function createDebugTrace(options: { now?: () => number } = {}): DebugTrace {
  const now = options.now ?? Date.now
  const lines = new Map<string, DebugTraceEntry[]>()

  return {
    note(conversationId, source, text) {
      const entry: DebugTraceEntry = { at: now(), source, text }
      const held = lines.get(conversationId)
      if (held === undefined) {
        lines.set(conversationId, [entry])
      } else {
        lines.delete(conversationId)
        held.push(entry)
        if (held.length > LINES_PER_CONVERSATION) held.splice(0, held.length - LINES_PER_CONVERSATION)
        lines.set(conversationId, held)
      }
      while (lines.size > CONVERSATIONS) {
        const oldest = lines.keys().next().value
        if (oldest === undefined) break
        lines.delete(oldest)
      }
    },

    entries(conversationId) {
      const held = lines.get(conversationId)
      return held === undefined ? [] : [...held]
    },
  }
}

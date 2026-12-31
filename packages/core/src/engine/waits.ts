import type { WaitKey, WaitRef } from "@duck/contracts"

/**
 * The core's side of parked calls (§5). The engine parks a call and hands the
 * core its one-use key; the core holds the key until the answer arrives, and
 * answers with `Engine.signal`. A wait a tool gave a deadline is dropped once the
 * deadline passes, so a restart cannot answer a call nobody is waiting on.
 */

export interface ParkedWait {
  conversationId: string
  callId: string
  wait: WaitRef
  /** Delivery stays bound to the turn and its live permission check. */
  authorize?: () => Promise<void>
  signal?: (value: unknown) => Promise<void>
  /** Epoch ms after which the answer is refused, when the tool set one (§5). */
  until?: number
  /**
   * Set for a call no engine task holds (a driver that runs its own agent loop): the answer resolves
   * this instead of being signalled to the engine. Such a wait lives in memory only.
   */
  resolve?: (value: unknown) => void
}

export interface WaitTable {
  /**
   * Holds one wait under the engine's key and, when a tool minted its own key,
   * under that key too, so `ask_duck` can answer the call it parked (§5).
   */
  park(entry: ParkedWait, toolKey?: WaitKey): void
  /** The wait one call's answer resolves; `undefined` when that call is not held here. */
  take(conversationId: string, callId: string): ParkedWait | undefined
  /** The wait a tool minted a key for, so `ask_duck` can answer the call it parked (§5). */
  takeByKey(waitKey: WaitKey): ParkedWait | undefined
  /** Every wait one conversation holds, in the order they parked. */
  held(conversationId: string): ParkedWait[]
  /** Drops the waits whose deadline passed, and returns them so the core can report each. */
  expire(now?: number): ParkedWait[]
  size(): number
}

function keyOf(conversationId: string, callId: string): string {
  return `${conversationId}\u0000${callId}`
}

export function createWaitTable(): WaitTable {
  const held = new Map<string, ParkedWait>()
  const byKey = new Map<WaitKey, string>()
  /** The extra keys a tool minted, so dropping a wait forgets each of them. */
  const aliases = new Map<string, WaitKey[]>()

  function drop(key: string): ParkedWait | undefined {
    const entry = held.get(key)
    if (entry === undefined) return undefined
    held.delete(key)
    byKey.delete(entry.wait.key)
    for (const alias of aliases.get(key) ?? []) byKey.delete(alias)
    aliases.delete(key)
    return entry
  }

  return {
    park(entry, toolKey) {
      const key = keyOf(entry.conversationId, entry.callId)
      held.set(key, entry)
      byKey.set(entry.wait.key, key)
      if (toolKey === undefined) return
      byKey.set(toolKey, key)
      aliases.set(key, [...(aliases.get(key) ?? []), toolKey])
    },

    take(conversationId, callId) {
      return drop(keyOf(conversationId, callId))
    },

    takeByKey(waitKey) {
      const key = byKey.get(waitKey)
      return key === undefined ? undefined : drop(key)
    },

    held(conversationId) {
      return [...held.values()].filter((entry) => entry.conversationId === conversationId)
    },

    expire(now = Date.now()) {
      const expired: ParkedWait[] = []
      for (const key of [...held.keys()]) {
        const entry = held.get(key)
        if (entry === undefined || entry.until === undefined || entry.until > now) continue
        const dropped = drop(key)
        if (dropped !== undefined) expired.push(dropped)
      }
      return expired
    },

    size() {
      return held.size
    },
  }
}

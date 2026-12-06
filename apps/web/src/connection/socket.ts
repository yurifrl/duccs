import {
  COMMAND_PAYLOAD_SCHEMAS,
  EVENT_PAYLOAD_SCHEMAS,
  MessagePartSchema,
  ReplyFrameSchema,
  WIRE_VERSION,
  WireFrameSchema,
  type CommandName,
  type CommandPayloads,
  type CommandReplies,
  type EventName,
  type ReplyError,
  type WireEvent,
} from "@duck/contracts"

import { z } from "zod"

/**
 * The browser's side of §11: one WebSocket, an `auth` frame first, a snapshot
 * after it, patches forever after, and a reconnect that re-reads a snapshot.
 * Every command carries an `id` and is answered by a `reply` frame with it.
 */
export type LinkState = "connecting" | "live" | "offline"

/** The bit of `WebSocket` this module uses; tests supply their own. */
export interface SocketLike {
  send(data: string): void
  close(): void
  onopen: (() => void) | null
  onmessage: ((message: { data: unknown }) => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
}

export type SocketFactory = (url: string) => SocketLike

/** A delayed call that can be cancelled; injected so backoff is testable. */
export interface Timer {
  after(delayMs: number, callback: () => void): () => void
}

export const REAL_TIMER: Timer = {
  after(delayMs, callback) {
    const handle = setTimeout(callback, delayMs)
    return () => clearTimeout(handle)
  },
}

/** What one command's reply was: its typed payload, or why it failed (§11). */
export type Reply<K extends CommandName> =
  | { ok: true; payload: CommandReplies[K] }
  | { ok: false; error: ReplyError }


/** A reply as it arrives, before a caller types its payload. */
type Settled = { payload?: unknown; error?: ReplyError }

/** A command that never reached a live socket fails instead of hanging (§11). */
const OFFLINE: ReplyError = { code: "offline", message: "the core is not connected" }

export interface LinkOptions {
  url: string
  token: string
  onEvent: (event: WireEvent) => void
  onState: (state: LinkState, detail?: string) => void
  socket?: SocketFactory
  timer?: Timer
  /** Reconnect backoff: doubles per failed attempt, capped (§11). */
  backoff?: { baseMs: number; maxMs: number }
}

export interface Link {
  request<K extends CommandName>(command: K, payload: CommandPayloads[K]): Promise<Reply<K>>
  close(): void
}

/** A decoded inbound frame: a pushed event, or the answer to one command. */
type Inbound =
  | { kind: "event"; event: WireEvent }
  | { kind: "reply"; id: string; payload: unknown; error?: ReplyError }

/**
 * A live part as the client reads it: the slot the part will keep in the message
 * the turn posts, or none when the core has not named one yet and the part
 * appends. The contract requires the slot; this reads both while the core is
 * behind it (§11).
 */
const LIVE_PART = z.object({
  roomId: z.string().min(1),
  duckId: z.string().min(1),
  turnId: z.string().min(1),
  slot: z.number().int().nonnegative().optional(),
  part: MessagePartSchema,
})

/**
 * The core and these contracts are being changed side by side (§11): a snapshot
 * may arrive without the plugin views, and a live part keyed by the duck's
 * conversation instead of by room, duck and slot. Both shapes are read here —
 * the one place a frame enters the client — and this goes away once the core
 * sends what the contracts name.
 */
function normalize(name: string, payload: unknown): unknown {
  if (typeof payload !== "object" || payload === null) return payload
  const held = payload as Record<string, unknown>
  if (name === "snapshot") {
    return { views: [], capabilities: [], tabTypes: [], renderers: [], ...held }
  }
  if (name !== "progress" || typeof held.roomId === "string") return held
  const conversationId = held.conversationId
  if (typeof conversationId !== "string") return held
  const [roomId, duckId] = conversationId.split("#")
  if (roomId === undefined || duckId === undefined) return held
  return { roomId, duckId, turnId: conversationId, part: held.part }
}

function decode(raw: unknown): Inbound | undefined {
  if (typeof raw !== "string") return undefined
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return undefined
  }

  const reply = ReplyFrameSchema.safeParse(value)
  if (reply.success) {
    const frame = reply.data
    return frame.ok
      ? { kind: "reply", id: frame.id, payload: frame.payload }
      : { kind: "reply", id: frame.id, payload: undefined, error: frame.error }
  }

  const frame = WireFrameSchema.safeParse(value)
  if (!frame.success) return undefined
  const name = frame.data.type
  if (!(name in EVENT_PAYLOAD_SCHEMAS)) return undefined
  const schema = name === "progress" ? LIVE_PART : EVENT_PAYLOAD_SCHEMAS[name as EventName]
  const payload = (schema as z.ZodTypeAny).safeParse(normalize(name, frame.data.payload))
  if (!payload.success) return undefined
  return {
    kind: "event",
    event: { v: WIRE_VERSION, type: name, id: frame.data.id, payload: payload.data } as WireEvent,
  }
}

/** Opens the socket and keeps it open until `close()` is called. */
export function openLink(options: LinkOptions): Link {
  const timer = options.timer ?? REAL_TIMER
  const backoff = options.backoff ?? { baseMs: 500, maxMs: 8_000 }
  const makeSocket: SocketFactory =
    options.socket ?? ((url) => new WebSocket(url) as unknown as SocketLike)

  let socket: SocketLike | undefined
  let attempt = 0
  let closed = false
  let cancelRetry: (() => void) | undefined
  let authed = false
  const pending = new Map<string, (settled: Settled) => void>()

  let nextId = 0
  const failPending = () => {
    for (const settle of pending.values()) settle({ error: OFFLINE })
    pending.clear()
  }

  const schedule = () => {
    if (closed) return
    const delay = Math.min(backoff.maxMs, backoff.baseMs * 2 ** attempt)
    attempt += 1
    cancelRetry = timer.after(delay, () => {
      cancelRetry = undefined
      connect()
    })
  }

  const connect = () => {
    if (closed) return
    options.onState("connecting")
    authed = false
    const next = makeSocket(options.url)
    socket = next
    next.onopen = () => {
      attempt = 0
      options.onState("live")
      authed = true
      next.send(
        JSON.stringify({
          v: WIRE_VERSION,
          type: "auth",
          id: "auth",
          payload: { token: options.token },
        }),
      )
    }
    next.onmessage = (message) => {
      const inbound = decode(message.data)
      if (inbound === undefined) return
      if (inbound.kind === "event") {
        options.onEvent(inbound.event)
        return
      }
      const settle = pending.get(inbound.id)
      if (settle === undefined) return
      pending.delete(inbound.id)
      settle({ payload: inbound.payload, error: inbound.error })
    }
    // A transport error is followed by a close; the close path owns the retry.
    next.onerror = () => next.close()
    next.onclose = () => {
      if (socket === next) socket = undefined
      authed = false
      failPending()
      options.onState("offline")
      schedule()
    }
  }

  connect()

  return {
    request<K extends CommandName>(
      command: K,
      payload: CommandPayloads[K],
    ): Promise<Reply<K>> {
      if (!socket || !authed) return Promise.resolve({ ok: false, error: OFFLINE })
      if (!COMMAND_PAYLOAD_SCHEMAS[command].safeParse(payload).success) {
        return Promise.resolve({
          ok: false,
          error: { code: "invalid", message: `${command} carries a payload the contract rejects` },
        })
      }
      nextId += 1
      const id = `${command}-${nextId}`
      const waiting = Promise.withResolvers<Reply<K>>()
      pending.set(id, (settled) => {
        if (settled.error) {
          waiting.resolve({ ok: false, error: settled.error })
          return
        }
        // The core validated the payload against this command's schema (§11).
        const settledPayload = settled.payload as CommandReplies[K]
        waiting.resolve({ ok: true, payload: settledPayload })
      })
      socket?.send(JSON.stringify({ v: WIRE_VERSION, type: command, id, payload }))
      return waiting.promise
    },
    close() {
      closed = true
      cancelRetry?.()
      cancelRetry = undefined
      failPending()
      socket?.close()
      socket = undefined
    },
  }
}

import {
  COMMAND_PAYLOAD_SCHEMAS,
  COMMAND_TIMEOUT_MS,
  CANCEL,
  PRIVATE_EVENT,
  type PrivateEvent,
  PrivateEventSchema,
  DESCRIBE,
  INVOKE,
  OperationInfoSchema,
  type OperationClient,
  type OperationResult,
  type SurfaceClient,
  type SessionFeatures,
  SessionFeaturesSchema,
  EVENT_PAYLOAD_SCHEMAS,
  ReplyFrameSchema,
  WIRE_CLOSE_POLICY_VIOLATION,
  WIRE_VERSION,
  WireFrameSchema,
  type CommandName,
  type CommandPayloads,
  type CommandReplies,
  type ConnectionState,
  type EventName,
  type ReplyError,
  type WireEvent,
} from "@duck/contracts"

/**
 * The browser's side of §11: one WebSocket, an `auth` frame first, a snapshot
 * after it, patches forever after, and a reconnect that re-reads a snapshot.
 * Every command carries an `id` and is answered by a `reply` frame with it.
 */
export type LinkState = ConnectionState

/** The bit of `WebSocket` this module uses; tests supply their own. */
export interface SocketLike {
  send(data: string): void
  close(): void
  onopen: (() => void) | null
  onmessage: ((message: { data: unknown }) => void) | null
  onclose: ((event: { code: number; reason?: string }) => void) | null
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

/**
 * A command that never reached a live socket fails instead of hanging (§11). It is the one home of
 * the line the screens report for it, so a caller can recognize it and drop it when the link is up.
 */
export const OFFLINE: ReplyError = { code: "offline", message: "the core is not connected" }

/** A command whose reply never came is given up on rather than waited on forever (§11). */
const TIMED_OUT: ReplyError = { code: "timeout", message: "the core did not answer in time" }

export interface LinkOptions {
  url: string
  token: string
  surface?: SurfaceClient
  onReady?: () => void
  reconnect?: boolean
  onEvent: (event: WireEvent) => void
  onPrivate?: (event: PrivateEvent) => void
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
  | { kind: "private"; event: PrivateEvent }
  | { kind: "reply"; id: string; payload: unknown; error?: ReplyError }

/**
 * The core and these contracts are being changed side by side (§11): a snapshot
 * may arrive without the plugin views. Both shapes are read here — the one
 * place a frame enters the client — and this goes away once the core sends what
 * the contracts name.
 */
function normalize(name: string, payload: unknown): unknown {
  if (name !== "snapshot") return payload
  if (typeof payload !== "object" || payload === null) return payload
  return {
    views: [],
    capabilities: [],
    tabTypes: [],
    renderers: [],
    ...(payload as Record<string, unknown>),
  }
}

/** Names a frame the client would not read, and answers what a refusal is (§11). */
type Refuse = (reason: string) => undefined

/**
 * Names a frame the client would not read (§11). Nothing on screen shows one, so the log is the
 * only place a producer sending the wrong shape can be found — and a running turn sends one
 * frame per part, so the same refusal would be written once per part. One line per kind is
 * enough to find the producer; the name goes in it, never the payload, which can be large and
 * can hold what a duck wrote.
 */
function refusals(): Refuse {
  const named = new Set<string>()
  return (reason) => {
    if (named.has(reason)) return undefined
    named.add(reason)
    console.warn(`dropped a frame the wire contract will not read: ${reason}`)
    return undefined
  }
}

/** The type a frame claims, for a frame too malformed to read: how a broken producer is found. */
function claimedType(value: unknown): string {
  if (typeof value !== "object" || value === null) return "a frame that is not an object"
  const type = (value as Record<string, unknown>).type
  return typeof type === "string" ? `a "${type}" frame` : "a frame with no type"
}

function decode(raw: unknown, refuse: Refuse): Inbound | undefined {
  if (typeof raw !== "string") return refuse("a frame that is not text")
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return refuse("a frame that is not JSON")
  }

  const reply = ReplyFrameSchema.safeParse(value)
  if (reply.success) {
    const frame = reply.data
    return frame.ok
      ? { kind: "reply", id: frame.id, payload: frame.payload }
      : { kind: "reply", id: frame.id, payload: undefined, error: frame.error }
  }

  const frame = WireFrameSchema.safeParse(value)
  if (!frame.success) return refuse(claimedType(value))
  const name = frame.data.type
  if (name === PRIVATE_EVENT) {
    const parsed = PrivateEventSchema.safeParse(frame.data.payload)
    return parsed.success ? { kind: "private", event: parsed.data } : refuse("invalid private event")
  }
  if (!(name in EVENT_PAYLOAD_SCHEMAS))
    return refuse(`an event type the contract has no payload for: "${name}"`)
  const schema = EVENT_PAYLOAD_SCHEMAS[name as EventName]
  const payload = schema.safeParse(normalize(name, frame.data.payload))
  if (!payload.success) return refuse(`a "${name}" payload the contract will not carry`)
  return {
    kind: "event",
    event: { v: WIRE_VERSION, type: name, id: frame.data.id, payload: payload.data } as WireEvent,
  }
}

/** Opens the socket and keeps it open until `close()` is called. */
export function openLink(options: LinkOptions): Link & OperationClient {
  const timer = options.timer ?? REAL_TIMER
  const backoff = options.backoff ?? { baseMs: 500, maxMs: 8_000 }
  const makeSocket: SocketFactory =
    options.socket ?? ((url) => new WebSocket(url) as unknown as SocketLike)

  let socket: SocketLike | undefined
  let attempt = 0
  let closed = false
  let cancelRetry: (() => void) | undefined
  let authed = false
  let features: SessionFeatures = {}
  // One link's own log once per kind: a producer that streams refusals is named by the
  // connection it broke, and a fresh link starts its own account of what it has said (§11).
  const refuse = refusals()
  const pending = new Map<string, (settled: Settled) => void>()

  let nextId = 0
  const failPending = () => {
    for (const settle of pending.values()) settle({ error: OFFLINE })
    pending.clear()
  }

  const schedule = () => {
    if (closed || options.reconnect === false) return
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
      features = {}
      authed = true
      next.send(
        JSON.stringify({
          v: WIRE_VERSION,
          type: "auth",
          id: "auth",
          payload: {
            token: options.token, surface: options.surface,
            ...(options.surface && options.surface !== "web" ? { features: true } : {}),
          },
        }),
      )
      options.onState("live")
    }
    next.onmessage = (message) => {
      if (socket !== next || closed) return
      const inbound = decode(message.data, refuse)
      if (inbound === undefined) return
      if (inbound.kind === "private") return options.onPrivate?.(inbound.event)
      if (inbound.kind === "event") {
        if (inbound.event.type === "snapshot") {
          attempt = 0
          features = SessionFeaturesSchema.parse(inbound.event.payload)
          options.onReady?.()
        }
        options.onEvent(inbound.event)
        return
      }
      if (inbound.id === "auth" && !inbound.error) {
        attempt = 0
        features = SessionFeaturesSchema.safeParse(inbound.payload).data ?? {}
        options.onReady?.()
        return
      }
      const settle = pending.get(inbound.id)
      if (settle === undefined) return
      settle({ payload: inbound.payload, error: inbound.error })
    }
    // A transport error is followed by a close; the close path owns the retry.
    next.onerror = () => next.close()
    // A refusal is the core turning this client away, not a socket that slipped: the same
    // handshake would be refused the same way, so the link stops rather than retrying.
    next.onclose = (event) => {
      if (socket !== next) return
      socket = undefined
      authed = false
      failPending()
      if (event.code === WIRE_CLOSE_POLICY_VIOLATION) {
        const reason = event.reason === "" ? "no reason given" : event.reason
        closed = true
        console.warn(`the core refused this client: ${reason}`)
        options.onState("refused", reason)
        return
      }
      options.onState("offline")
      schedule()
    }
  }

  connect()

  function call(type: string, payload: unknown, signal?: AbortSignal): Promise<OperationResult> {
    if (!socket || !authed) return Promise.resolve({ ok: false, error: OFFLINE })
    const id = String(++nextId)
    const waiting = Promise.withResolvers<OperationResult>()
    const session = socket
    let sent = false
    const cancel = (error: ReplyError) => {
      if (!pending.has(id)) return
      pending.get(id)?.({ error })
      if (sent && features.cancellation && socket === session) {
        try {
          session.send(JSON.stringify({ v: WIRE_VERSION, type: CANCEL, payload: { id } }))
        } catch {
          // The server aborts all of this socket's requests on disconnect.
        }
      }
    }
    const abort = () => cancel({ code: "cancelled", message: "Request cancelled" })
    const deadline = timer.after(COMMAND_TIMEOUT_MS, () => cancel(TIMED_OUT))
    pending.set(id, (settled) => {
      deadline()
      pending.delete(id)
      signal?.removeEventListener("abort", abort)
      waiting.resolve(
        settled.error
          ? { ok: false, error: settled.error }
          : { ok: true, payload: settled.payload },
      )
    })
    if (signal?.aborted) abort()
    else {
      signal?.addEventListener("abort", abort, { once: true })
      try {
        session.send(JSON.stringify({ v: WIRE_VERSION, type, id, payload }))
        sent = true
      } catch {
        pending.get(id)?.({ error: OFFLINE })
      }
    }
    return waiting.promise
  }

  return {
    async describe() {
      const result = await call(DESCRIBE, {})
      if (!result.ok) throw new Error(result.error.message)
      return OperationInfoSchema.array().parse(result.payload)
    },
    invoke: (id, input, signal) => call(INVOKE, { id, input }, signal),
    request<K extends CommandName>(command: K, payload: CommandPayloads[K]): Promise<Reply<K>> {
      if (!socket || !authed) return Promise.resolve({ ok: false, error: OFFLINE })
      if (!COMMAND_PAYLOAD_SCHEMAS[command].safeParse(payload).success) {
        return Promise.resolve({
          ok: false,
          error: { code: "invalid", message: `${command} carries a payload the contract rejects` },
        })
      }
      const reply = features.operations
        ? call(INVOKE, { id: command, input: payload })
        : call(command, payload)
      return reply as Promise<Reply<K>>
    },
    close() {
      closed = true
      cancelRetry?.()
      cancelRetry = undefined
      failPending()
      const current = socket
      socket = undefined
      current?.close()
    },
  }
}

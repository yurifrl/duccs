import {
  COMMAND_PAYLOAD_SCHEMAS,
  CANCEL,
  CancellationSchema,
  type BrowserSender,
  type SocketSource,
  type SessionFeatures,
  PRIVATE_EVENT,
  PrivateEventSchema,
  MAX_PRIVATE_REQUEST_BYTES,
  MAX_PARALLEL_REQUESTS,
  MAX_PROCESS_REQUESTS,
  DESCRIBE,
  INVOKE,
  InvocationSchema,
  type SurfaceClient,
  type DocumentEnvelope,
  type DocumentRetire,
  type EventPayloads,
  type ReplyError,
  type ReplyFrame,
  WIRE_CLOSE_GOING_AWAY,
  WIRE_CLOSE_POLICY_VIOLATION,
  WIRE_CLOSE_PROTOCOL_ERROR,
  WIRE_VERSION,
  type WireEvent,
  WireFrameSchema,
} from "@duck/contracts"
import type { LivePart } from "../ducks/parts"
import { describeError, type Logger } from "../log"
import { type CommandTable } from "./commands"
import { inRoom } from "./scope"
import { createWriteOrder } from "../storage/write-order"

/**
 * One connection's protocol (§11), transport-agnostic: commands in, a snapshot
 * and then patches out. A socket hands its frames here as text; nothing in this
 * module knows how the bytes arrive, so `plugins/web-host` mounts it on its own
 * Bun server and local clients attach through a private socket.
 *
 * The first frame carries the token. It is minted at launch, lives in memory
 * only, and a socket whose first frame does not match is closed before it can
 * ask for anything.
 */

/** What the connection needs of a socket: Bun's `ServerWebSocket` fits as is. */
export interface ClientSocket {
  send(text: string): void
  close(code?: number, reason?: string): void
}

/** The snapshot's body (§11): what the core holds, as one frame carries it. */
export type SnapshotPayload = Extract<WireEvent, { type: "snapshot" }>["payload"]

export interface ClientHubOptions {
  token: string
  mcpToken?: string
  limits?: { perConnection: number; process: number }
  log: Logger
  /**
   * What a client reads on auth, and the room-scoped set it reads on
   * `room.open`: the documents and the view modules the plugins ship (§11).
   * One call per snapshot, so the core decides what a client sees.
   */
  snapshot(roomId?: string): Promise<SnapshotPayload>
  commands: CommandTable
}

export interface ClientConnection {
  /** One frame from the socket, as the text it arrived in. */
  receive(text: string): void
  /** The socket went away; the hub stops pushing to it. */
  closed(): void
  readonly authed: boolean
}

export interface ClientHub {
  attach(socket: ClientSocket, source?: SocketSource): ClientConnection
  /** One patch carrying every document one commit changed (§11). */
  publish(changes: DocumentEnvelope[], retires?: DocumentRetire[]): void
  registrations(header: NonNullable<EventPayloads["patch"]["registrations"]>): void
  progress(live: LivePart): void
  /** A turn's edge: it started, or it settled with an outcome (§11). */
  turn(edge: EventPayloads["turn"]): void
  /** How many sockets are past the token check. */
  connections(): number
  /** In-flight work slots across the process. Control replies and cancellation are never queued here. */
  pending(): number
  closeAll(code?: number, reason?: string): void
}

export const SESSION_FEATURES: SessionFeatures = { operations: true, cancellation: true }

type Phase = "auth" | "open" | "closed"

export function createClientHub(options: ClientHubOptions): ClientHub {
  const { log } = options
  const limits = options.limits ?? { perConnection: MAX_PARALLEL_REQUESTS, process: MAX_PROCESS_REQUESTS }
  let total = 0
  /** Every socket past the token check, and the room it last opened (§11). */
  const live = new Map<ClientSocket, { roomId?: string; events: boolean; lifetime: AbortController }>()

  function broadcast(event: WireEvent): void {
    const frame = JSON.stringify(event)
    for (const [socket, session] of live) if (session.events) socket.send(frame)
  }

  return {
    attach(socket, source) {
      const binding = source?.transport === "web" ? source.authentication : undefined
      const expectedToken = source?.transport === "pipe" ? source.token : binding?.token ?? options.token
      let sender: BrowserSender | undefined
      let surface: SurfaceClient = "web"
      const lifetime = new AbortController()
      let phase: Phase = "auth"
      // Keep parsing and authentication ordered. Each admitted operation has its own lifetime.
      const inOrder = createWriteOrder()
      const requests = new Map<string, AbortController>()
      let active = 0
      let queue: Promise<void> = Promise.resolve()

      function emit(event: WireEvent): void {
        if (phase === "closed") return
        socket.send(JSON.stringify(event))
      }

      /** Ends this socket, once: the code says whether a retry could fare better (§11). */
      function closeSocket(code: number, reason: string): void {
        if (phase === "closed") return
        log.warn("client", "socket closed before it could be served", { reason })
        lifetime.abort()
        phase = "closed"
        live.delete(socket)
        socket.close(code, reason)
      }

      /** The handshake declines this client: the same attempt would be declined again. */
      function refuse(reason: string): void {
        closeSocket(WIRE_CLOSE_POLICY_VIOLATION, reason)
      }

      /** A frame this core could neither serve nor answer, which a later one may. */
      function drop(reason: string): void {
        closeSocket(WIRE_CLOSE_PROTOCOL_ERROR, reason)
      }

      /** A frame nobody can read: it declines the session at the gate, and is a protocol slip after it. */
      function unreadable(reason: string): void {
        if (phase === "auth") return refuse(reason)
        drop(reason)
      }

      /**
       * A bad frame the client can still learn about: a frame with no id leaves nothing to
       * answer, so it ends the socket instead (§11).
       */
      function reject(id: string | undefined, error: ReplyError): void {
        if (id === undefined) return drop(`${error.code}: ${error.message}`)
        replyError(id, error)
      }

      /**
       * What this client reads, and the room whose patches it takes from then on: `room.open` is
       * the one call that says which room a connection is looking at (§11).
       */
      async function sendSnapshot(roomId?: string): Promise<void> {
        const opened = live.get(socket)
        if (opened !== undefined) opened.roomId = roomId
        const snapshot = await options.snapshot(roomId)
        emit({
          v: WIRE_VERSION,
          type: "snapshot",
          payload: snapshot,
        })
      }

      /** One reply frame, when the command carried an id to answer (§11). */
      function reply(id: string | undefined, payload: unknown): void {
        if (id === undefined || phase === "closed") return
        const frame: ReplyFrame = { v: WIRE_VERSION, type: "reply", id, ok: true, payload }
        socket.send(JSON.stringify(frame))
      }

      function replyError(id: string | undefined, error: ReplyError): void {
        if (id === undefined || phase === "closed") return
        const frame: ReplyFrame = { v: WIRE_VERSION, type: "reply", id, ok: false, error }
        socket.send(JSON.stringify(frame))
      }

      async function dispatch(frame: {
        type: string
        id?: string
        payload: unknown
      }, signal: AbortSignal): Promise<void> {
        if (frame.type === DESCRIBE) return reply(frame.id, options.commands.describe(surface))
        const answer = await options.commands.invoke(frame.type, frame.payload, {
          id: frame.id,
          surface,
          signal,
          sender,
          send: emit,
          snapshot: sendSnapshot,
        })
        if (!answer.ok) return reject(frame.id, answer.error)
        reply(frame.id, answer.payload)
      }

      async function onFrame(text: string): Promise<void> {
        if (phase === "closed") return
        let raw: unknown
        try {
          raw = JSON.parse(text)
        } catch (error) {
          return unreadable(`unreadable frame: ${describeError(error)}`)
        }
        const frame = WireFrameSchema.safeParse(raw)
        if (!frame.success) return unreadable(`unreadable frame: ${frame.error.message}`)

        if (phase === "auth") {
          if (frame.data.type !== "auth") return refuse("the first frame must be auth")
          const auth = COMMAND_PAYLOAD_SCHEMAS.auth.safeParse(frame.data.payload)
          if (!auth.success) return refuse("auth refused")
          surface = auth.data.surface ?? "web"
          if (surface === "tui" && source?.transport !== "pipe") return refuse("auth refused")
          if (binding && surface !== binding.surface) return refuse("auth refused")
          const restricted = !binding && options.mcpToken && auth.data.token === options.mcpToken
          if (restricted ? surface !== "mcp" : auth.data.token !== expectedToken)
            return refuse("auth refused")
          phase = "open"
          const events = surface === "web"
          live.set(socket, { events, lifetime })
          if (events && !restricted && source?.transport === "web" && source.appOrigin) {
            sender = {
              id: crypto.randomUUID(),
              transport: "web",
              signal: lifetime.signal,
              send(event) {
                if (lifetime.signal.aborted) return
                const payload = PrivateEventSchema.parse(event)
                const data = JSON.stringify({ v: WIRE_VERSION, type: PRIVATE_EVENT, payload })
                if (Buffer.byteLength(data) > MAX_PRIVATE_REQUEST_BYTES) {
                  throw new Error("Private request exceeds the size limit.")
                }
                socket.send(data)
              },
            }
          }
          if (events) await sendSnapshot()
          else reply(frame.data.id, auth.data.features ? SESSION_FEATURES : null)
          return
        }

        let command = frame.data
        if (command.type === INVOKE) {
          const call = InvocationSchema.safeParse(command.payload)
          if (!call.success || call.data.id === DESCRIBE)
            return reject(command.id, {
              code: "refused",
              message: "Invalid operation envelope",
            })
          command = { ...command, type: call.data.id, payload: call.data.input }
        }

        if (command.type === CANCEL) {
          const cancel = CancellationSchema.safeParse(command.payload)
          if (!cancel.success) return reject(command.id, { code: "invalid", message: "Invalid cancellation." })
          requests.get(cancel.data.id)?.abort()
          return reply(command.id, null)
        }
        const { id } = command
        if (id && requests.has(id)) return reject(id, { code: "conflict", message: "Duplicate request ID." })
        const policy = options.commands.execution(command.type, command.payload)
        const admitted = policy !== "control"
        if (admitted && (active >= limits.perConnection || total >= limits.process)) {
          return reject(id, { code: "busy", message: "Too many pending operations." })
        }
        if (admitted) { active++; total++ }
        const controller = new AbortController()
        if (id) requests.set(id, controller)
        const signal = AbortSignal.any([controller.signal, lifetime.signal])
        const run = () => dispatch(command, signal)
        const work = typeof policy === "object" ? inOrder([policy.key], run) : run()
        void work.catch(() => drop("the core could not serve that frame")).finally(() => {
          if (id) requests.delete(id)
          if (admitted) { active--; total-- }
        })
      }

      return {
        receive(text) {
          queue = queue
            .then(() => onFrame(text))
            .catch((error: unknown) => {
              log.error("client", "frame handling threw out of the protocol", {
                error: describeError(error),
              })
              drop("the core could not read that frame")
            })
        },

        closed() {
          lifetime.abort()
          phase = "closed"
          live.delete(socket)
        },

        get authed() {
          return phase === "open"
        },
      }
    },

    registrations(registrations) {
      broadcast({ v: WIRE_VERSION, type: "patch", payload: { changes: [], registrations } })
    },

    publish(changes, retires = []) {
      if (changes.length === 0 && retires.length === 0) return
      for (const [socket, opened] of live) {
        if (!opened.events) continue
        const mine = changes.filter((change) => inRoom(change, opened.roomId))
        if (mine.length === 0 && retires.length === 0) continue
        socket.send(JSON.stringify({ v: WIRE_VERSION, type: "patch", payload: { changes: mine, ...(retires.length ? { retires } : {}) } }))
      }
    },

    progress(part) {
      broadcast({ v: WIRE_VERSION, type: "progress", payload: part })
    },

    turn(edge) {
      broadcast({ v: WIRE_VERSION, type: "turn", payload: edge })
    },

    connections: () => live.size,
    pending: () => total,

    closeAll(code = WIRE_CLOSE_GOING_AWAY, reason = "the core is closing") {
      for (const [socket, session] of live) {
        session.lifetime.abort()
        socket.close(code, reason)
      }
      live.clear()
    },
  }
}

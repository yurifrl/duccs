import {
  COMMAND_PAYLOAD_SCHEMAS,
  DESCRIBE,
  INVOKE,
  InvocationSchema,
  type SurfaceClient,
  type DocumentEnvelope,
  type EventPayloads,
  type ReplyError,
  type ReplyFrame,
  WAITS_FOR_PERSON,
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
  attach(socket: ClientSocket, localToken?: string): ClientConnection
  /** One patch carrying every document one commit changed (§11). */
  publish(changes: DocumentEnvelope[]): void
  progress(live: LivePart): void
  /** A turn's edge: it started, or it settled with an outcome (§11). */
  turn(edge: EventPayloads["turn"]): void
  /** How many sockets are past the token check. */
  connections(): number
  closeAll(code?: number, reason?: string): void
}

type Phase = "auth" | "open" | "closed"

export function createClientHub(options: ClientHubOptions): ClientHub {
  const { log } = options
  /** Every socket past the token check, and the room it last opened (§11). */
  const live = new Map<ClientSocket, { roomId?: string; events: boolean }>()

  function broadcast(event: WireEvent): void {
    const frame = JSON.stringify(event)
    for (const [socket, session] of live) if (session.events) socket.send(frame)
  }

  return {
    attach(socket, localToken) {
      let surface: SurfaceClient = "web"
      const lifetime = new AbortController()
      let phase: Phase = "auth"
      // Frames run one after another, in arrival order, so a client never sees
      // the answer to its second command before the first one's.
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
      }): Promise<void> {
        if (frame.type === DESCRIBE) return reply(frame.id, options.commands.describe(surface))
        const answer = await options.commands.invoke(frame.type, frame.payload, {
          id: frame.id,
          surface,
          signal: lifetime.signal,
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
          const restricted = options.mcpToken && auth.data.token === options.mcpToken
          if (restricted ? surface !== "mcp" : auth.data.token !== (localToken ?? options.token))
            return refuse("auth refused")
          phase = "open"
          const events = surface === "web"
          live.set(socket, { events })
          if (events) await sendSnapshot()
          else reply(frame.data.id, null)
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

        // A command a person answers — the machine's file dialog — holds its reply open for as
        // long as they browse. It leaves the ordered queue here, so the frames behind it still run
        // while it waits (§2, §11).
        if (WAITS_FOR_PERSON[command.type] === true) {
          void dispatch(command).catch(() => drop("the core could not serve that frame"))
          return
        }
        await dispatch(command)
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

    publish(changes) {
      if (changes.length === 0) return
      for (const [socket, opened] of live) {
        if (!opened.events) continue
        const mine = changes.filter((change) => inRoom(change, opened.roomId))
        if (mine.length === 0) continue
        socket.send(JSON.stringify({ v: WIRE_VERSION, type: "patch", payload: { changes: mine } }))
      }
    },

    progress(part) {
      broadcast({ v: WIRE_VERSION, type: "progress", payload: part })
    },

    turn(edge) {
      broadcast({ v: WIRE_VERSION, type: "turn", payload: edge })
    },

    connections: () => live.size,

    closeAll(code = WIRE_CLOSE_GOING_AWAY, reason = "the core is closing") {
      for (const socket of live.keys()) socket.close(code, reason)
      live.clear()
    },
  }
}

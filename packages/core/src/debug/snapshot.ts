import {
  CHANNEL_AGENT_ID,
  parallelLimitOf,
  roomLabel,
  type DebugRoute,
  type DebugAgent,
  type DebugEngine,
  type DebugPhase,
  type DebugSnapshot,
  type DebugWait,
  type DuckSpec,
  type Engine,
  type ModelRef,
  type Room,
} from "@duck/contracts"
import type { DeliveryStore } from "../rooms/deliveries"
import type { RoomLog } from "../rooms/log"

import type { TurnClock } from "../ducks/clock"
import type { TurnQueue } from "../ducks/queue"
import { parseConversation } from "../ducks/resolve"
import type { DuckRegistry } from "../ducks/registry"
import type { WaitTable } from "../engine/waits"
import type { RoomStore } from "../rooms/rooms"
import type { DebugTrace } from "./trace"

export interface DebugSnapshotOptions {
  now: () => number
  roomLimit: number
  rooms: RoomStore
  registry: DuckRegistry
  queue: TurnQueue
  clock: TurnClock
  waits: WaitTable
  engine: Engine
  trace: DebugTrace
  defaultModel?: ModelRef
  deliveries: Pick<DeliveryStore, "list">
  roomLog: Pick<RoomLog, "messages">
}

/** How many messages one room's routing view goes back. */
const ROUTES_PER_ROOM = 12
/** How much of a message the routing view shows. */
const ROUTE_TEXT_CHARS = 140

/**
 * The newest messages of every room and where each went (§8): the deliveries of one message, in the
 * order they were made, each with who handed it on and why. A step that waits says what it waits
 * for: a place in the room, or its own duck's earlier turn.
 */
async function routesOf(
  options: DebugSnapshotOptions,
  rooms: readonly Room[],
  specById: ReadonlyMap<string, DuckSpec>,
  labelOf: (room: Room) => string,
): Promise<DebugRoute[]> {
  const perRoom = await Promise.all(rooms.map(async (room) => {
    const rows = (await options.deliveries.list(room.id, 200)).filter((row) => row.event.kind === "message")
    if (rows.length === 0) return []
    const messages = new Map((await options.roomLog.messages(room.id)).map((message) => [message.id, message]))
    const running = rows.filter((row) => row.state === "running")
    const full = running.length >= parallelLimitOf(room)
    const byEvent = new Map<string, typeof rows>()
    for (const row of [...rows].reverse()) byEvent.set(row.event.id, [...(byEvent.get(row.event.id) ?? []), row])
    return [...byEvent].map(([eventId, steps]): DebugRoute => {
      const message = messages.get(eventId)
      const text = message?.parts.flatMap((part) => ("text" in part ? [part.text] : [])).join(" ").trim() ?? ""
      return {
        eventId,
        roomId: room.id,
        roomName: labelOf(room),
        at: message?.at ?? steps[0]?.at ?? 0,
        text: text.length > ROUTE_TEXT_CHARS ? `${text.slice(0, ROUTE_TEXT_CHARS - 1)}…` : text,
        steps: steps.map((row) => ({
          id: row.id,
          duckId: row.duckId,
          duckName: row.duckId === CHANNEL_AGENT_ID ? labelOf(room) : specById.get(row.duckId)?.name ?? row.duckId,
          cause: row.cause,
          ...(row.causedBy === undefined ? {} : { causedBy: row.causedBy }),
          why: row.why,
          state: row.state,
          ...(row.state !== "queued" ? {} : {
            hold: running.some((other) => other.duckId === row.duckId)
              ? "its earlier turn here is still running"
              : full ? `the channel runs ${parallelLimitOf(room)} at once: ${running.map((other) => specById.get(other.duckId)?.name ?? other.duckId).join(", ")}` : "about to start",
          }),
          ...(row.decision === undefined ? {} : { decision: row.decision }),
        })),
      }
    }).sort((a, b) => b.at - a.at).slice(0, ROUTES_PER_ROOM)
  }))
  return perRoom.flat().sort((a, b) => b.at - a.at)
}

/** The room and duck a conversation id names, or `undefined` for an id that is not one. */
function conversationTarget(conversationId: string): { roomId: string; duckId: string } | undefined {
  try {
    return parseConversation(conversationId)
  } catch {
    return undefined
  }
}

/**
 * Reads every agent's runtime in one pass: queue slot, clock, engine's live
 * view and diagnostics, parked calls and recent trace. Observation only; the
 * command that answers with it changes nothing.
 */
export async function buildDebugSnapshot(options: DebugSnapshotOptions): Promise<DebugSnapshot> {
  const [roomList, specs] = await Promise.all([options.rooms.list(), options.registry.list()])
  const roomById = new Map<string, Room>(roomList.map((room) => [room.id, room]))
  const specById = new Map<string, DuckSpec>(specs.map((spec) => [spec.id, spec]))
  const labelOf = (room: Room) => roomLabel(room, (duckId) => specById.get(duckId)?.name)

  const targets = new Map<string, { roomId: string; duckId: string }>()
  const offer = (roomId: string, duckId: string): void => {
    targets.set(`${roomId}#${duckId}`, { roomId, duckId })
  }
  for (const room of roomList) {
    for (const duckId of room.duckIds) offer(room.id, duckId)
  }

  const queue = options.queue.snapshot()
  for (const entry of queue.entries) {
    const parsed = conversationTarget(entry.conversationId)
    if (parsed !== undefined) offer(parsed.roomId, parsed.duckId)
  }

  const agents = await Promise.all(
    [...targets.values()].map(async ({ roomId, duckId }): Promise<DebugAgent> => {
      const conversationId = `${roomId}#${duckId}`
      const spec = specById.get(duckId)
      const queueState = options.queue.state(conversationId)
      const timings = options.clock.peek(conversationId) ?? {}
      const [live, engine, pending] = await Promise.all([
        options.engine.reader.live(conversationId),
        options.engine.reader.diagnostics(conversationId),
        options.engine.reader.pending(conversationId),
      ])
      const held = options.waits.held(conversationId)
      const callNames = new Map<string, string>()
      for (const call of pending) callNames.set(call.callId, call.name)
      for (const call of live.calls) callNames.set(call.callId, call.name)
      const waits: DebugWait[] = held.map((wait) => ({
        callId: wait.callId,
        ...(callNames.get(wait.callId) === undefined ? {} : { name: callNames.get(wait.callId) }),
        ...(wait.until === undefined ? {} : { until: wait.until }),
      }))
      const phase = phaseOf(queueState, live, engine, waits.length)
      const model = spec?.model ?? options.defaultModel
      const room = roomById.get(roomId)
      return {
        conversationId,
        roomId,
        roomName: room ? labelOf(room) : roomId,
        duckId,
        duckName: spec?.name ?? duckId,
        ...(model === undefined ? {} : { model: `${model.provider}/${model.model}` }),
        queue: queueState,
        phase,
        ...(timings.event === undefined ? {} : { startedAt: timings.event }),
        timeoutMs: spec?.limits.turnTimeoutMs ?? 60_000,
        timings,
        live: {
          textLength: live.text.length,
          calls: live.calls.map((call) => ({
            callId: call.callId,
            name: call.name,
            state: call.state,
            ...(call.output === undefined ? {} : { output: call.output }),
          })),
          running: live.running,
          ...(live.failure === undefined ? {} : { failure: live.failure }),
        },
        engine,
        waits,
        trace: options.trace.entries(conversationId),
      }
    }),
  )

  const routes = await routesOf(options, roomList, specById, labelOf)
  return { generatedAt: options.now(), roomLimit: queue.roomLimit, agents, routes }
}

function phaseOf(
  queue: "idle" | "queued" | "running",
  live: { calls: readonly { state: string }[]; failure?: unknown; running: boolean },
  engine: DebugEngine,
  waits: number,
): DebugPhase {
  if (queue === "queued") return "queued"
  if (queue === "running" || live.running) {
    if (engine.retryAt !== undefined) return "retrying"
    if (waits > 0) return "parked"
    if (live.calls.some((call) => call.state !== "done")) return "tool"
    return "model"
  }
  return live.failure === undefined ? "idle" : "error"
}

import type {
  DebugAgent,
  DebugEngine,
  DebugPhase,
  DebugSnapshot,
  DebugWait,
  DuckSpec,
  Engine,
  ModelRef,
  Room,
} from "@duck/contracts"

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
        roomName: room?.name ?? roomId,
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

  return { generatedAt: options.now(), roomLimit: queue.roomLimit, agents }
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

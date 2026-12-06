import type { DocumentEnvelope, MessagePart } from "@duck/contracts"

/**
 * The parts a turn is writing, kept out of the documents (§11): the core sends
 * one `progress` part at a time, at the slot it will keep in the message the
 * turn posts, so the client can show the answer as it is written and then
 * replace the row in place. Nothing here is ever committed to the store.
 */
export type LiveTurn = {
  roomId: string
  duckId: string
  turnId: string
  /** Sparse by slot; a slot the core has not sent yet stays empty. */
  parts: Array<MessagePart | undefined>
  at: number
}

/** One turn per duck per room: a newer turn replaces the one in flight. */
export type Live = ReadonlyMap<string, LiveTurn>

export const EMPTY_LIVE: Live = new Map()

const keyOf = (roomId: string, duckId: string): string => `${roomId}#${duckId}`

/** The turn a duck is writing in a room, when it is writing one. */
export function liveTurnOf(live: Live, roomId: string, duckId: string): LiveTurn | undefined {
  return live.get(keyOf(roomId, duckId))
}

/** Every turn in flight in one room, in the order the ducks first wrote. */
export function liveTurnsIn(live: Live, roomId: string): LiveTurn[] {
  return [...live.values()].filter((turn) => turn.roomId === roomId)
}

export type ProgressPayload = {
  roomId: string
  duckId: string
  turnId: string
  /** The slot the part will keep; a core that names none appends it. */
  slot?: number
  part: MessagePart
}

export type TurnEdgePayload = {
  roomId: string
  duckId: string
  turnId: string
  state: "started" | "settled"
}

/**
 * A turn's two edges (§4, §11): `started` opens the row before the duck's first
 * part lands — that is the row that says it is thinking — and `settled` closes
 * it when the turn posted nothing, so a refused or failed turn leaves no ghost.
 * A turn whose duck did post is closed by the message itself, in `settle`.
 */
export function turnEdge(live: Live, payload: TurnEdgePayload, at: number): Live {
  const key = keyOf(payload.roomId, payload.duckId)
  const current = live.get(key)
  if (payload.state === "settled") {
    if (current === undefined || current.turnId !== payload.turnId) return live
    const next = new Map(live)
    next.delete(key)
    return next
  }
  if (current !== undefined && current.turnId === payload.turnId) return live
  const next = new Map(live)
  next.set(key, {
    roomId: payload.roomId,
    duckId: payload.duckId,
    turnId: payload.turnId,
    parts: [],
    at,
  })
  return next
}

/** One streamed part lands at its slot; a new turn id starts the turn over. */
export function addPart(live: Live, payload: ProgressPayload, at: number): Live {
  const key = keyOf(payload.roomId, payload.duckId)
  const current = live.get(key)
  const same = current !== undefined && current.turnId === payload.turnId
  const parts: Array<MessagePart | undefined> = same ? current.parts.slice() : []
  const slot = payload.slot ?? parts.length
  while (parts.length <= slot) parts.push(undefined)
  parts[slot] = payload.part
  const next = new Map(live)
  next.set(key, {
    roomId: payload.roomId,
    duckId: payload.duckId,
    turnId: payload.turnId,
    parts,
    at: same ? current.at : at,
  })
  return next
}

/**
 * A turn ends when its duck's message reaches the log: the patch that carries
 * it is also what makes the live row redundant, so both happen in one render.
 * A turn whose duck posted nothing (a refusal, a failed turn) is dropped by
 * the next snapshot instead.
 */
export function settle(live: Live, changes: readonly DocumentEnvelope[]): Live {
  const landed = new Set<string>()
  for (const change of changes) {
    if (change.kind !== "room-log-segment") continue
    const body = change.body as { roomId?: unknown; messages?: unknown } | undefined
    if (typeof body?.roomId !== "string" || !Array.isArray(body.messages)) continue
    for (const message of body.messages as Array<{ author?: unknown }>) {
      if (typeof message.author === "string") landed.add(keyOf(body.roomId, message.author))
    }
  }
  if (landed.size === 0) return live
  const next = new Map(live)
  for (const key of landed) next.delete(key)
  return next
}

/** The parts a turn has written so far, in slot order. */
export function partsOf(turn: LiveTurn): MessagePart[] {
  return turn.parts.filter((part): part is MessagePart => part !== undefined)
}

import {
  CHANNEL_AGENT_ID,
  type DeliveryCause,
  hasChannelAgent,
  leadingAddress,
  MAX_FANOUT_PER_SAVE,
  SYSTEM_AUTHOR,
  YOU_AUTHOR,
  MAX_WAKES_PER_CAUSALITY,
  MAX_WAKE_DEPTH,
  hearsDuck,
  markedGrant,
  roomKindOf,
  type ChannelWorkspace,
  type DuckSpec,
  type Message,
  type Room,
  type RoomKind,
  type WakeEvent,
  type WakeRequest,
  type WatchList,
} from "@duck/contracts"

import { partText } from "./parts"

/**
 * From an event to the ducks that answer it (§4). The router reads the event and
 * the roster and nothing else: a message reaches every duck that sees the channel,
 * and each decides for itself whether to reply (the prompt's reply rules say how);
 * what a duck posts reaches the ducks that listen for others when the speaker allows it, and a save
 * is the system speaking, so `caresAbout` alone decides which ducks it wakes; a routine fires on its
 * own trigger, and a call names its duck. It decides *who* answers; what each duck is told is
 * the input builder's job (`input.ts`), so there is one place for that rule.
 */

export interface RouteInput {
  event: WakeEvent
  room: Room
  specs: readonly DuckSpec[]
  /** The room's watch list, for a `file` event: without one the room asked for nothing (§4). */
  watch?: WatchList
  workspaces?: readonly ChannelWorkspace[]
  /** The ducks that wrote in the thread a message replies in; see `threadDucks` (§4). */
  thread?: readonly string[]
  /** The room's own fan-out, inside the design's cap (§4). */
  fanOutPerSave?: number
}

/** One duck to wake, and why the router chose it — both read by the reaction record (§8). */
export interface RoutedWake {
  duckId: string
  why: string
  /** What the duck is told, when the router knows it better than the event does: what another duck said. */
  input?: string
  /** What made the wake, when it is not the event itself: the channel's agent handing it off. */
  cause?: DeliveryCause
}

/** The ducks one event wakes, in roster order, inside the design's bounds (§4). */
export function routeEvent(input: RouteInput): RoutedWake[] {
  // A room that turns fan-out off wakes nobody for a save; a call still arrives (§4).
  if (input.fanOutPerSave === 0 && input.event.kind !== "call") return []
  const addressed = addressedTo(input)
  if (addressed) return addressed

  const visited = new Set<string>()
  const candidates = candidatesFor(input).filter((spec) => !visited.has(spec.id))
  // The room's fan-out bounds a save. A message is read by every duck, inside the causality cap.
  const cap =
    input.event.kind === "message"
      ? MAX_WAKES_PER_CAUSALITY
      : Math.max(1, Math.min(input.fanOutPerSave ?? MAX_FANOUT_PER_SAVE, MAX_WAKES_PER_CAUSALITY))

  return candidates.slice(0, cap).map((spec) => ({ duckId: spec.id, why: whyCause(input.event, input.room, spec) }))
}

/**
 * Who a message goes to in a channel that has its own agent (§4), decided without a model: the
 * ducks the message opens by naming, else the ducks of the thread it replies in, else the channel's
 * agent, which chooses. Nothing in a channel without one: there every duck reads every message.
 */
function addressedTo({ event, room, specs, thread }: RouteInput): RoutedWake[] | undefined {
  if (event.kind !== "message" || !hasChannelAgent(room)) return undefined
  const address = leadingAddress(event.message.parts.map(partText).join("\n"), specs)
  if (address.everyone) {
    return specs.map((spec) => ({ duckId: spec.id, why: "the message opens with @everyone" }))
  }
  if (address.duckIds.length > 0) {
    return address.duckIds.map((duckId) => ({ duckId, why: "the message opens by naming it" }))
  }
  const inThread = (thread ?? []).filter((duckId) => specs.some((spec) => spec.id === duckId))
  if (inThread.length > 0) return inThread.map((duckId) => ({ duckId, why: "it wrote in this thread" }))
  return [{ duckId: CHANNEL_AGENT_ID, why: "the channel decides who answers" }]
}

/** The ducks that wrote in one thread, its first message included, once each and in order (§4). */
export function threadDucks(messages: readonly Message[], threadRoot: string | undefined): string[] {
  if (threadRoot === undefined) return []
  const authors = messages
    .filter((message) => message.id === threadRoot || message.threadRoot === threadRoot)
    .map((message) => message.author)
    .filter((author) => author !== YOU_AUTHOR && author !== SYSTEM_AUTHOR)
  return [...new Set(authors)]
}

/** The wakes a `*.wake` hook asked for, kept to ducks in the room and not yet woken (§2, §4). */
export function routeWakes(
  requests: readonly WakeRequest[],
  options: { room: Room; specs: readonly DuckSpec[]; chain?: readonly string[] },
): RoutedWake[] {
  if ((options.chain?.length ?? 0) >= MAX_WAKE_DEPTH) return []

  const visited = new Set(options.chain ?? [])
  const kept: RoutedWake[] = []
  for (const request of requests) {
    if (kept.length >= MAX_WAKES_PER_CAUSALITY) break
    if (visited.has(request.duckId)) continue
    const spec = options.specs.find((candidate) => candidate.id === request.duckId)
    if (!spec) continue
    visited.add(request.duckId)
    kept.push({ duckId: request.duckId, why: "a hook asked for it", ...(!spec.blind && { input: request.input }) })
  }
  return kept
}

/** True when any of the paths matches the pattern, in the glob the roster writes (§4). */
export function matches(pattern: string, path: string): boolean {
  const source = pattern
    .split("**")
    .map((part) =>
      part
        .split("*")
        .map((piece) => piece.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\?/g, "[^/]"))
        .join("[^/]*"),
    )
    .join(".*")
  return new RegExp(`^${source}$`).test(path)
}

function candidatesFor(input: RouteInput): DuckSpec[] {
  const { event, room, specs, watch } = input

  switch (event.kind) {
    // Every duck that sees the channel reads the message and decides for itself. A blind
    // duck does not see the channel, so it hears only a message addressed to it (§4).
    case "message":
      return specs.filter((spec) => !spec.blind || isAddressed(room, event.message, spec))
    case "file": {
      // Each workspace opts ducks in separately. Loose watches retain pattern routing.
      if (watch === undefined) return []
      return fileListeners(specs, [event.change.path], input.workspaces)
    }
    case "call":
      return specs.filter((spec) => spec.id === event.duckId)
    case "schedule":
      return specs.filter((spec) => spec.routines.some((routine) => routine.id === event.routineId))
    case "comment":
      return specs.filter((spec) => caresAboutSurface(spec, event.comment.surfaceId))
    case "action":
      return specs.filter((spec) => caresAboutSurface(spec, event.action.surfaceId))
    // The catch-up wakes the reactors of any file in the batch, once per duck: the
    // room is catching up, not replaying one wake per path (§4).
    case "app":
      return fileListeners(
        specs,
        event.changes.map((change) => change.path),
        input.workspaces,
      )
    case "turn":
      return specs.filter((spec) => spec.id === event.message.author)
  }
}

/**
 * The ducks a save wakes (§4): those whose file patterns cover the saved path. A duck that names
 * no file pattern is not woken by saves, and a save is the system speaking, so `wakesOnDucks` and
 * `wakesDucks` take no part here.
 */
function fileListeners(
  specs: readonly DuckSpec[],
  paths: readonly string[],
  workspaces: readonly ChannelWorkspace[] = [],
): DuckSpec[] {
  return specs.filter((spec) => paths.some((path) => {
    const grant = markedGrant(workspaces, path, spec.id)
    return grant === undefined ? coversFiles(spec, [path]) : grant?.wake === true
  }))
}

/**
 * The ducks that wake because another duck spoke (§4): those that listen for others, when the
 * speaker lets its messages wake them, each told what was said. A duck already in the chain is not
 * woken again, and the chain stops at the design's depth, so two ducks cannot answer each other forever.
 */
export function routeSpoken(options: {
  speaker: DuckSpec
  text: string
  specs: readonly DuckSpec[]
  chain: readonly string[]
}): RoutedWake[] {
  if (options.chain.length >= MAX_WAKE_DEPTH) return []
  return options.specs
    .filter((spec) => !options.chain.includes(spec.id) && hearsDuck(spec, options.speaker))
    .slice(0, MAX_WAKES_PER_CAUSALITY)
    .map((spec) => ({
      duckId: spec.id,
      why: `${options.speaker.name} spoke, and it listens for other ducks`,
      ...(!spec.blind && { input: `${options.speaker.name} said:\n\n${options.text}` }),
    }))
}

/** Why the router chose one duck, in the words the reaction record shows (§8). */
function whyCause(event: WakeEvent, room: Room, spec: DuckSpec): string {
  switch (event.kind) {
    case "message": {
      const mention = mentionOf(event.message, spec)
      return mention === undefined
        ? MESSAGE_RULES[roomKindOf(room)].why
        : `the message names ${mention}`
    }
    case "file":
      return `${event.change.path} matched its file patterns`
    case "call":
      return "it was called"
    case "schedule":
      return `routine "${event.routineId}" fired`
    case "comment":
      return "it owns the commented surface"
    case "action":
      return "it owns the surface acted on"
    case "turn":
      return "it wrote the message"
    case "app":
      return `it caught up on ${event.changes.length} change${event.changes.length === 1 ? "" : "s"} matching its file patterns`
  }
}

/** Whether a duck's file patterns cover one of these paths (§4). No patterns, no wake. */
function coversFiles(spec: DuckSpec, paths: readonly string[]): boolean {
  const patterns = [...spec.caresAbout]
  for (const routine of spec.routines) {
    if (routine.on.kind !== "file") continue
    if ("pattern" in routine.on && typeof routine.on.pattern === "string") {
      patterns.push(routine.on.pattern)
    }
  }
  return paths.some((path) => patterns.some((pattern) => matches(pattern, path)))
}

function caresAboutSurface(spec: DuckSpec, surfaceId: string): boolean {
  return spec.caresAbout.includes(surfaceId) || spec.routines.some((routine) => routine.on.kind === "comment")
}

interface MessageRule {
  /** Whether a message is sent to this duck itself, so that even a blind one is told its words. */
  addresses(message: Message, spec: DuckSpec): boolean
  /** Why a duck the message does not name hears it, in the reaction record's words (§8). */
  why: string
}

/** What a message in each kind of room means to the ducks in it (§4). */
const MESSAGE_RULES: Record<RoomKind, MessageRule> = {
  channel: {
    addresses: (message, spec) => mentionOf(message, spec) !== undefined,
    why: "it reads every message in the channel",
  },
  // One duck is here, so the person never has to name it.
  direct: { addresses: () => true, why: "the person wrote to it directly" },
}

/** Whether a message posted in this room is sent to this duck itself (§3, §4). */
export function isAddressed(room: Pick<Room, "kind">, message: Message, spec: DuckSpec): boolean {
  return MESSAGE_RULES[roomKindOf(room)].addresses(message, spec)
}

/**
 * The mention as the message wrote it, so the reaction record can quote it (§8). A duck is named
 * by id or by name, whatever the case: `@Loop Duck` and `@loop` are the same duck, and a name may
 * hold spaces, so it is found in the text rather than tokenized (§4).
 */
function mentionOf(message: Message, spec: DuckSpec): string | undefined {
  const text = message.parts.map(partText).join("\n")
  for (const name of [spec.id, spec.name]) {
    const needle = `@${name}`.toLowerCase()
    const haystack = text.toLowerCase()
    let from = 0
    for (;;) {
      const at = haystack.indexOf(needle, from)
      if (at < 0) break
      const after = haystack.charAt(at + needle.length)
      // `@loop` names the duck; `@loopy` names another.
      if (after === "" || !/[\w-]/.test(after)) return text.slice(at, at + needle.length)
      from = at + needle.length
    }
  }
  return undefined
}

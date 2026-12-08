import {
  MAX_FANOUT_PER_SAVE,
  MAX_WAKES_PER_CAUSALITY,
  MAX_WAKE_DEPTH,
  hearsDuck,
  type DuckSpec,
  type Message,
  type Room,
  type WakeEvent,
  type WakeRequest,
  type WatchList,
} from "@duck/contracts"

import { partText } from "./parts"

/**
 * From an event to the ducks that answer it (§4). The router reads the event and
 * the roster and nothing else: a message reaches every duck that sees the channel,
 * and each decides for itself whether to reply (the prompt's reply rules say how);
 * what a duck posts reaches the ducks that listen for others when the speaker allows it, and a file
 * change is the file duck speaking (`caresAbout` narrows a listener to some files); a routine fires on its own trigger,
 * and a call names its duck. It decides *who* answers; what each duck is told is
 * the input builder's job (`input.ts`), so there is one place for that rule.
 */

export interface RouteInput {
  event: WakeEvent
  room: Room
  specs: readonly DuckSpec[]
  /** The room's watch list, for a `file` event: without one the room asked for nothing (§4). */
  watch?: WatchList
  /** The room's own fan-out, inside the design's cap (§4). */
  fanOutPerSave?: number
}

/** One duck to wake, and why the router chose it — both read by the reaction record (§8). */
export interface RoutedWake {
  duckId: string
  why: string
  /** What the duck is told, when the router knows it better than the event does: what another duck said. */
  input?: string
}

/** The ducks one event wakes, in roster order, inside the design's bounds (§4). */
export function routeEvent(input: RouteInput): RoutedWake[] {
  // A room that turns fan-out off wakes nobody for a save; a call still arrives (§4).
  if (input.fanOutPerSave === 0 && input.event.kind !== "call") return []

  const visited = new Set<string>()
  const candidates = candidatesFor(input).filter((spec) => !visited.has(spec.id))
  // The room's fan-out bounds a save. A message is read by every duck, inside the causality cap.
  const cap =
    input.event.kind === "message"
      ? MAX_WAKES_PER_CAUSALITY
      : Math.max(1, Math.min(input.fanOutPerSave ?? MAX_FANOUT_PER_SAVE, MAX_WAKES_PER_CAUSALITY))

  return candidates.slice(0, cap).map((spec) => ({ duckId: spec.id, why: whyCause(input.event, spec) }))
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
    const inRoom = options.specs.some((spec) => spec.id === request.duckId)
    if (!inRoom) continue
    visited.add(request.duckId)
    kept.push({ duckId: request.duckId, why: "a hook asked for it" })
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
  const { event, specs, watch } = input

  switch (event.kind) {
    // Every duck that sees the channel reads the message and decides for itself. A blind
    // duck does not see the channel, so it hears a message only when the message names it:
    // `@Loop Duck` and `@loop` are the same duck, and a name may hold spaces, so it is
    // found in the text rather than tokenized (§4).
    case "message":
      return specs.filter((spec) => !spec.blind || mentions(event.message, spec))
    case "file": {
      // The watcher only reports watched paths, so an event with a watch list
      // is one this room asked for (§4). The duck that draws the card for a
      // change is not one of its reactors: it produced the card already.
      if (watch === undefined) return []
      return fileListeners(specs, [event.change.path])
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
      )
    case "turn":
      return specs.filter((spec) => spec.id === event.message.author)
  }
}

/**
 * The ducks a save wakes (§4). The card for a save is the file duck's message, so the rule is the
 * one every duck's message follows: the file duck lets its messages wake others, and the listener
 * asked to hear other ducks. A listener that names file patterns hears only the saves they cover.
 */
function fileListeners(specs: readonly DuckSpec[], paths: readonly string[]): DuckSpec[] {
  const fileDuck = specs.find(drawsFileCards)
  if (fileDuck === undefined) return []
  return specs.filter((spec) => hearsDuck(spec, fileDuck) && coversFiles(spec, paths))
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
      input: `${options.speaker.name} said:\n\n${options.text}`,
    }))
}

/** True for the code duck that draws edit cards: it names its own driver, holds `files.watch`, and no model runs it (§4). */
export function drawsFileCards(spec: DuckSpec): boolean {
  return spec.driver !== undefined && spec.capabilities.some((grant) => grant.id === "files.watch")
}

/** Why the router chose one duck, in the words the reaction record shows (§8). */
function whyCause(event: WakeEvent, spec: DuckSpec): string {
  switch (event.kind) {
    case "message": {
      const mention = mentionOf(event.message, spec)
      return mention === undefined
        ? "it reads every message in the channel"
        : `the message names ${mention}`
    }
    case "file":
      return `the file duck posted ${event.change.path}, and it listens for other ducks`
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
      return `the file duck caught up on ${event.changes.length} change${event.changes.length === 1 ? "" : "s"}, and it listens for other ducks`
  }
}

/** Whether a listener hears a save of these paths: every one when it names no pattern (§4). */
function coversFiles(spec: DuckSpec, paths: readonly string[]): boolean {
  const patterns = [...spec.caresAbout]
  for (const routine of spec.routines) {
    if (routine.on.kind !== "file") continue
    if ("pattern" in routine.on && typeof routine.on.pattern === "string") {
      patterns.push(routine.on.pattern)
    }
  }
  if (patterns.length === 0) return true
  return paths.some((path) => patterns.some((pattern) => matches(pattern, path)))
}

function caresAboutSurface(spec: DuckSpec, surfaceId: string): boolean {
  return spec.caresAbout.includes(surfaceId) || spec.routines.some((routine) => routine.on.kind === "comment")
}

/** True when the message names this duck, by id or by name, whatever its case (§4). */
function mentions(message: Message, spec: DuckSpec): boolean {
  return mentionOf(message, spec) !== undefined
}

/** The mention as the message wrote it, so the reaction record can quote it (§8). */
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

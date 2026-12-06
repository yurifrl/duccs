import {
  MAX_FANOUT_PER_SAVE,
  MAX_WAKES_PER_CAUSALITY,
  MAX_WAKE_DEPTH,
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
 * the roster and nothing else: a mention names a duck, a file change reaches the
 * ducks whose `caresAbout` patterns cover it, a routine fires on its own trigger,
 * and a call names its duck. Every route carries the input string the duck's
 * turn receives, built from its `blind` setting.
 *
 * Causality is bounded here too: at most `MAX_WAKES_PER_CAUSALITY` wakes in one
 * chain, at most `MAX_WAKE_DEPTH` deep, and never a duck the chain already woke.
 */

export interface RouteInput {
  event: WakeEvent
  room: Room
  /** The room's members, resolved. A duck outside the roster is never woken. */
  specs: readonly DuckSpec[]
  /** The room's watch list, which decides whether a file event reaches it (§4). */
  watch?: WatchList
  /**
   * How many ducks may start in parallel for one event: the room's own setting,
   * never above the design's cap (§4).
   */
  fanOutPerSave?: number
  /** The chain's wakes so far, for the depth and visited-set rules (§4). */
  chain?: readonly string[]
}

export interface RoutedWake {
  duckId: string
  input: string
  /** The string the input was built from, before the blind rule (§4). */
  raw: string
}

/** The ducks one event wakes, in roster order, inside the design's bounds (§4). */
export function routeEvent(input: RouteInput): RoutedWake[] {
  const chain = input.chain ?? []
  if (chain.length >= MAX_WAKE_DEPTH) return []

  const visited = new Set(chain)
  const candidates = candidatesFor(input).filter((spec) => !visited.has(spec.id))
  const cap = Math.max(1, Math.min(input.fanOutPerSave ?? MAX_FANOUT_PER_SAVE, MAX_WAKES_PER_CAUSALITY))

  const raw = rawInput(input.event, input.watch)
  return candidates.slice(0, cap).map((spec) => {
    return { duckId: spec.id, input: blindInput(spec, raw), raw }
  })
}

/** The wakes a `*.wake` hook asked for, kept to ducks in the room and not yet woken (§2, §4). */
export function routeWakes(
  requests: readonly WakeRequest[],
  options: { room: Room; specs: readonly DuckSpec[]; chain?: readonly string[] },
): RoutedWake[] {
  // A chain already as deep as the design allows wakes nobody (§4).
  if ((options.chain?.length ?? 0) >= MAX_WAKE_DEPTH) return []

  const visited = new Set(options.chain ?? [])
  const members = new Map(options.specs.map((spec) => [spec.id, spec]))
  const wakes: RoutedWake[] = []
  for (const request of requests) {
    const spec = members.get(request.duckId)
    if (spec === undefined || visited.has(spec.id)) continue
    visited.add(spec.id)
    if (wakes.length >= MAX_WAKES_PER_CAUSALITY) break
    const raw = request.input ?? ""
    wakes.push({ duckId: spec.id, input: blindInput(spec, raw), raw })
  }
  return wakes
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
    // A mention names a duck by what it is called: `@Loop Duck` and `@loop` are
    // the same duck, and a name may hold spaces, so it is found in the text
    // rather than tokenized (§4).
    case "message":
      return specs.filter((spec) => mentions(event.message, spec))
    case "file": {
      // The watcher only reports watched paths, so an event with a watch list
      // is one this room asked for (§4).
      if (watch === undefined) return []
      return specs.filter((spec) => caresAbout(spec, [event.change.path]))
    }
    case "call":
      return specs.filter((spec) => spec.id === event.duckId)
    case "schedule":
      return specs.filter((spec) =>
        spec.routines.some(
          (routine) => routine.id === event.routineId && routine.on.kind === "schedule",
        ),
      )
    case "comment":
    case "turn":
    case "action":
      return []
  }
  // The roster only ever carries these kinds; a new one is a contract change (§4).
  return []
}

function caresAbout(spec: DuckSpec, paths: readonly string[]): boolean {
  const patterns = [...spec.caresAbout]
  for (const routine of spec.routines) {
    if (routine.on.kind !== "file") continue
    if ("pattern" in routine.on && typeof routine.on.pattern === "string") {
      patterns.push(routine.on.pattern)
    }
  }
  return paths.some((path) => patterns.some((pattern) => matches(pattern, path)))
}

/** True when the message names this duck, by id or by name, whatever its case (§4). */
function mentions(message: Message, spec: DuckSpec): boolean {
  const text = message.parts.map(partText).join("\n").toLowerCase()
  for (const called of [spec.id, spec.name]) {
    const needle = `@${called.toLowerCase()}`
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
      const after = text.charAt(at + needle.length)
      // `@loop` names the duck; `@loopy` names another.
      if (after === "" || !/[\w-]/.test(after)) return true
    }
  }
  return false
}

/** What a duck is told happened, before its own setting decides how much it sees (§4). */
function rawInput(event: WakeEvent, watch?: WatchList): string {
  switch (event.kind) {
    case "message":
      return event.message.parts.map(partText).join("\n")
    case "file": {
      const change = event.change
      const note = change.deleted === true ? " (deleted)" : change.tooLarge === true ? " (too large to diff)" : ""
      return [
        "A file in this room changed:",
        `- ${change.path}${note}`,
        ...(watch === undefined ? [] : [`Watching: ${watch.paths.join(", ")}`]),
      ].join("\n")
    }
    case "comment":
      return `A comment on surface ${event.comment.surfaceId}, element ${event.comment.elementId}: ${event.comment.text}`
    case "call":
      return event.input
    case "schedule":
      return `Your routine "${event.routineId}" fired.`
    case "turn":
      return event.message.parts.map(partText).join("\n")
    case "action":
      return `An action on surface ${event.action.surfaceId}.`
  }
}

/** A blind duck hears that something happened, not what was said or where (§3, §4). */
function blindInput(spec: DuckSpec, raw: string): string {
  return spec.blind ? "Something happened in this room that matches your routines." : raw
}

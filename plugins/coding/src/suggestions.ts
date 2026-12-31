import {
  type AccessPort, CODING_LIMITS, type CodingChange, type CodingConsent, CommandError, type GrantAccess,
  type TurnPort,
} from "@duck/contracts"

import { type Attachment, checkFile } from "./attachments"
import type { createContexts } from "./context"
import { canRead, granted, suggestionRead } from "./permissions"

type Kind = CodingConsent["kind"]
interface OptIn {
  duckId: string
  kind: Kind
  version: number
  since: number
}

interface Episode {
  optIn: OptIn
  event: CodingChange
  controller: AbortController
  timer?: ReturnType<typeof setTimeout>
}

interface Project {
  roomId: string
  generation: Map<Kind, number>
  optIns: Map<string, OptIn>
  pending: Map<string, CodingConsent>
  active: Map<string, Episode>
  seen: Set<string>
}

const keyOf = (duckId: string, kind: Kind) => JSON.stringify([duckId, kind])

function clear(project: Project, matches: (entry: Episode) => boolean) {
  for (const [key, entry] of project.active) {
    if (!matches(entry)) continue
    clearTimeout(entry.timer)
    entry.controller.abort()
    project.active.delete(key)
  }
}

function forget(project: Project, optIn: OptIn) {
  project.optIns.delete(keyOf(optIn.duckId, optIn.kind))
  clear(project, (item) => item.optIn === optIn)
}

/** Automatic episodes are scoped to one live project. Manual questions never use these grants. */
export function createSuggestions(
  access: AccessPort, turns: TurnPort, failure: ReturnType<typeof createContexts>["failure"],
) {
  const projects = new Map<string, Project>()

  async function consent(session: Attachment, input: CodingConsent) {
    const { duckId, kind, generation } = input
    const key = keyOf(duckId, kind)
    let project = projects.get(session.id)
    const prior = project?.optIns.get(key)
    if (prior && project) forget(project, prior)
    project?.pending.delete(key)
    if (!input.enabled) return null
    if (!turns.suggest || !session.actions.includes("context") || !session.actions.includes(suggestionRead(kind))) {
      throw new CommandError("unavailable", "Automatic help is unavailable for this target.")
    }
    if (!project) {
      project = { roomId: session.roomId, generation: new Map(), optIns: new Map(), pending: new Map(),
        active: new Map(), seen: new Set() }
      projects.set(session.id, project)
    }
    // A later opt-out, detach or roster update must win even when authorization is still in flight.
    const attempt = { ...input }
    project.pending.set(key, attempt)
    try {
      const [grant] = await Promise.all([access.grants(session.roomId, duckId), session.link.verify()])
      if (project !== projects.get(session.id) || project.pending.get(key) !== attempt ||
        (project.generation.get(kind) ?? 0) > generation) {
        throw new CommandError("stale", "The project or suggestion preference changed.")
      }
      if (!grant || !granted(grant, suggestionRead(kind)) || session.link.signal.aborted) {
        throw new CommandError("forbidden", "Choose an eligible duck.")
      }
      project.optIns.set(key, { duckId, kind, version: grant.version, since: generation })
    } finally {
      if (project.pending.get(key) === attempt) project.pending.delete(key)
    }
    return null
  }

  async function dispatch(session: Attachment, entry: Episode, grant: GrantAccess) {
    const { event, optIn, controller } = entry
    if (controller.signal.aborted || !turns.suggest || grant.version !== optIn.version) return
    const protectedTurn = await failure(session, event, grant, controller.signal)
    try {
      if (protectedTurn.signal.aborted) return
      await turns.suggest({
        roomId: session.roomId, duckId: optIn.duckId, eventId: event.eventId,
        cause: event.kind, logEpoch: session.logEpoch, protectedTurn,
      })
    } finally {
      protectedTurn.release()
    }
  }

  async function changed(session: Attachment, event: CodingChange) {
    const { eventId, generation, kind, cause, evidence, runId, diagnosticId } = event
    const project = projects.get(session.id)
    const declined = { accepted: false }
    if (!project || cause === "duck" || cause === "cancelled" || project.seen.has(eventId) ||
      (project.generation.get(kind) ?? 0) > generation) return declined
    if (kind === "trap" && !runId) return declined
    if (cause !== "recovered" && (!evidence || evidence.inputId !== event.inputId || evidence.runId !== runId)) return declined

    project.generation.set(kind, generation)
    project.seen.add(eventId)
    if (project.seen.size > CODING_LIMITS.activeCauses) project.seen.delete(project.seen.values().next().value!)
    if (cause === "recovered") {
      clear(project, (item) => item.event.kind === kind)
      return { accepted: true }
    }
    if (!evidence) return declined
    if (kind === "trap") clear(project, (item) => item.event.kind === "trap" && item.event.runId !== runId)
    const candidates = [...project.optIns.values()].filter((opt) => opt.kind === kind && generation >= opt.since)
    if (!candidates.length) return declined
    const [grants] = await Promise.all([
      Promise.all(candidates.map((opt) => access.grants(session.roomId, opt.duckId))),
      checkFile(session.link, evidence),
    ])
    if (session.link.signal.aborted || generation !== project.generation.get(kind)) return declined
    let accepted = false
    let suppressed = 0
    for (const [index, optIn] of candidates.entries()) {
      const grant = grants[index]
      if (grant?.version !== optIn.version || project.optIns.get(keyOf(optIn.duckId, kind)) !== optIn ||
        !canRead(grant, suggestionRead(kind), evidence)) continue
      const key = JSON.stringify([optIn.duckId, kind, diagnosticId, runId])
      if (project.active.has(key)) continue
      if (project.active.size >= CODING_LIMITS.activeCauses) {
        suppressed++
        continue
      }
      const entry: Episode = { event, optIn, controller: new AbortController() }
      project.active.set(key, entry)
      accepted = true
      entry.timer = setTimeout(() => {
        // A rejected wake cannot retry by replaying the same failure.
        void dispatch(session, entry, grant).catch(() => entry.controller.abort())
      }, CODING_LIMITS.groupMs)
      entry.timer.unref?.()
    }
    return suppressed ? { accepted, suppressed } : { accepted }
  }

  function revoke(change: Parameters<Parameters<AccessPort["subscribe"]>[0]>[0]) {
    for (const project of projects.values()) {
      if (change.roomId && project.roomId !== change.roomId) continue
      const revoked = (id: string) => id === change.duckId || (change.members && !change.members.includes(id))
      for (const [key, opt] of project.pending) if (revoked(opt.duckId)) project.pending.delete(key)
      for (const opt of project.optIns.values()) if (revoked(opt.duckId)) forget(project, opt)
    }
  }

  function detach(id: string) {
    const project = projects.get(id)
    if (project) clear(project, () => true)
    projects.delete(id)
  }

  return { consent, changed, revoke, detach }
}

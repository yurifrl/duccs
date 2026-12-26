import {
  CODING_LIMITS, CodingEvidenceSchema, CodingFailureSchema, CodingRequestSchema,
  type CodingAnswer, type CodingRead, type CodingChange, type CodingEvidence, type CodingRequest, type ReviewAnchor,
  type WorkspaceView, CommandError, MAX_TOOL_OUTPUT_BYTES,
} from "@duck/contracts"
import { z } from "zod"

import { type BrowserJobs, call } from "./browser/jobs"
import { suggestionRead } from "./permissions"
import { type Evidence, queryEvidence } from "./queries"

const cancelled = z.union([z.strictObject({ requestId: z.string() }), z.strictObject({ contextId: z.string() })])

function sameEvidence(left: CodingEvidence, right: CodingEvidence) {
  return JSON.stringify(CodingEvidenceSchema.parse(left)) === JSON.stringify(CodingEvidenceSchema.parse(right))
}

function checkSize(payload: unknown) {
  if (new TextEncoder().encode(JSON.stringify(payload)).length > MAX_TOOL_OUTPUT_BYTES) {
    throw new CommandError("too_large", "The result exceeds the maximum size.")
  }
}

interface Pin {
  id: string
  expected: CodingEvidence
  content: { evidence: Evidence } | { event: CodingChange; action: CodingRead; payload: unknown }
  expiresAt: number
  timer: ReturnType<typeof setTimeout>
  lifetime: AbortController
}

/** Only this connection has the source for the opaque tickets it receives. */
export function sharing(
  view: Pick<WorkspaceView, "invoke" | "compose" | "onPrivate">,
  attachmentId: string, jobs: Pick<BrowserJobs, "language">, signal: AbortSignal,
) {
  const pins = new Map<string, Pin>()
  const pending = new Map<string, AbortController>()

  function forget(ticket: string) {
    const held = pins.get(ticket)
    if (!held) return
    pins.delete(ticket)
    clearTimeout(held.timer)
    held.lifetime.abort()
  }

  function retain(ticket: string, id: string, expected: CodingEvidence, expiresAt: number, content: Pin["content"]) {
    const lifetime = new AbortController()
    const timer = setTimeout(() => forget(ticket), Math.max(0, expiresAt - Date.now()))
    pins.set(ticket, { id, expected, content, lifetime, expiresAt, timer })
    return lifetime.signal
  }

  async function respond(request: CodingRequest) {
    const { requestId, ticket, expected, action, args, deadline } = request
    if (pending.has(requestId) || signal.aborted) return
    const controller = new AbortController()
    pending.set(requestId, controller)
    let result: CodingAnswer["result"]
    try {
      const pin = pins.get(ticket)
      if (!pin || pin.expiresAt <= Date.now() || deadline <= Date.now()) {
        throw new CommandError("expired", "The evidence expired.")
      }
      if (!sameEvidence(expected, pin.expected)) throw new CommandError("stale", "Evidence changed.")
      const { content } = pin
      if ("event" in content && (action !== content.action || !z.strictObject({}).safeParse(args).success)) {
        throw new CommandError("forbidden", "Outside this event.")
      }
      const cancel = AbortSignal.any([controller.signal, signal, pin.lifetime.signal,
        AbortSignal.timeout(Math.max(1, Math.min(deadline - Date.now(), CODING_LIMITS.readMs)))])
      const payload = "event" in content ? content.payload : await queryEvidence(jobs, content.evidence, action, args, cancel)
      if ("evidence" in content) checkSize(payload)
      cancel.throwIfAborted()
      result = { ok: true, payload }
    } catch (error) {
      const code = error instanceof CommandError ? CodingFailureSchema.safeParse(error.code).data : undefined
      result = { ok: false, error: { code: code ?? "unavailable", message: "The requested evidence is unavailable." } }
    } finally {
      pending.delete(requestId)
    }
    if (!signal.aborted && !controller.signal.aborted) {
      await call(view, "coding.answer", { attachmentId, requestId, expected, result }, signal).catch(() => {})
    }
  }

  const unsubscribe = view.onPrivate((event) => {
    if (event.type === "plugin.request") {
      const parsed = CodingRequestSchema.safeParse(event.payload)
      if (parsed.success && parsed.data.attachmentId === attachmentId) void respond(parsed.data)
      return
    }
    const payload = cancelled.safeParse(event.payload).data
    if (!payload) return
    if ("requestId" in payload) pending.get(payload.requestId)?.abort()
    else for (const [ticket, pin] of pins) if (pin.id === payload.contextId) forget(ticket)
  })
  signal.addEventListener("abort", () => {
    unsubscribe()
    for (const ticket of pins.keys()) forget(ticket)
    for (const request of pending.values()) request.abort()
    pending.clear()
  }, { once: true })

  async function capture(
    evidence: Evidence, anchor: ReviewAnchor, recipients: string[], detail: string, label: string, active: () => boolean,
  ) {
    const { expected, project } = evidence
    const response = await call(view, "coding.capture", {
      ...expected, attachmentId, bytes: project.bytes, recipients, anchor,
    }, signal)
    const { ticket, contextId, expiresAt } = response
    const cancelled = signal.aborted || !active()
    if (cancelled || response.recipients.length !== recipients.length || response.recipients.some((id) => !recipients.includes(id))) {
      await call(view, "coding.release", { attachmentId, contextId }).catch(() => {})
      if (cancelled) return
      throw new CommandError("forbidden", "The recipients changed. Review their access and try again.")
    }
    const lifetime = retain(ticket, contextId, expected, expiresAt, { evidence })
    view.compose({
      contextId, ticket, label, detail, claimBy: response.claimBy, signal: lifetime,
      onRelease() {
        // A committed post may still need this pin. The host decides when the last reader is done.
        void call(view, "coding.release", { attachmentId, contextId }).catch(() => {})
      },
    })
  }

  async function notify(change: CodingChange, evidence?: Evidence) {
    if (evidence) {
      // A failure may wake several ducks. Keep just the one answer each can request, never a project per error.
      const action = suggestionRead(change.kind)
      const payload = await queryEvidence(jobs, evidence, action, {}, signal)
      signal.throwIfAborted()
      checkSize(payload)
      retain(change.eventId, change.eventId, evidence.expected, Date.now() + CODING_LIMITS.lifetimeMs,
        { event: change, action, payload })
    }
    try {
      const reply = await call(view, "coding.changed", change, signal)
      const { accepted } = reply
      if (!accepted) forget(change.eventId)
      if (accepted && change.cause === "recovered") {
        for (const [ticket, { content }] of pins) {
          if ("event" in content && content.event.kind === change.kind &&
            content.event.generation <= change.generation) forget(ticket)
        }
      }
      return reply
    } catch (error) {
      forget(change.eventId)
      throw error
    }
  }

  return { capture, notify }
}

import { expect, test } from "bun:test"
import { CODING_LIMITS, CodingEvidenceSchema, type CodingChange, type CodingConsent, type TurnPort } from "@duck/contracts"

import { hostFixture } from "./host.fixture"
import { createSuggestions } from "./suggestions"

async function setup() {
  const { access, session, contexts, spec, capture, grant } = await hostFixture()
  const wakes: string[] = []
  const turns: TurnPort = {
    async run() { throw Error("A suggestion cannot enter the manual turn lane.") },
    async suggest({ eventId, protectedTurn }) {
      await protectedTurn.authorize(spec)
      wakes.push(eventId)
      return "silent"
    },
  }
  const source = createSuggestions(access, turns, contexts.failure)
  const consent: CodingConsent = {
    attachmentId: session.id, duckId: spec.id, kind: "diagnostic", generation: 1, enabled: true,
  }
  const { attachmentId, bytes, recipients, anchor, ...file } = capture
  const event: CodingChange = {
    attachmentId, eventId: "e1", inputId: capture.inputId, diagnosticId: "E03/main.cpp/f",
    kind: "diagnostic", generation: 1, cause: "edit", evidence: CodingEvidenceSchema.parse(file),
  }
  return {
    wakes, grant, access, revoke: source.revoke,
    opt: (change?: Partial<CodingConsent>) => source.consent(session, { ...consent, ...change }),
    send: (change?: Partial<CodingChange>) => source.changed(session, { ...event, ...change }),
    dispose: () => source.detach(session.id),
  }
}

const observe = () => Bun.sleep(CODING_LIMITS.groupMs + 40)

test("a late authorization cannot restore consent after opt-out, revocation or detach", async () => {
  const [disabled, revoked, removed, closed] = await Promise.all([setup(), setup(), setup(), setup()])
  const projects = [disabled, revoked, removed, closed]
  const gate = Promise.withResolvers<void>()
  const pending = projects.map((project) => {
    const grants = project.access.grants
    project.access.grants = async (...input) => {
      await gate.promise
      return grants(...input)
    }
    return project.opt()
  })
  await disabled.opt({ enabled: false })
  revoked.revoke({ duckId: revoked.grant.spec.id })
  removed.revoke({ roomId: "r", members: [] })
  closed.dispose()
  gate.resolve()
  const outcomes = await Promise.allSettled(pending)
  expect(outcomes.map((result) => result.status === "rejected" && result.reason.code)).toEqual(projects.map(() => "stale"))
  const results = await Promise.all(projects.map((project) => project.send()))
  expect(results.every((result) => !result.accepted)).toBe(true)
  for (const project of projects) project.dispose()
})

test("only new causes at capacity are counted as suppressed, and recovery restores space", async () => {
  const project = await setup()
  try {
    await project.opt()
    const emit = (key: number) => project.send({ eventId: "event-" + key, diagnosticId: "code-" + key })
    const results = await Promise.all(Array.from({ length: CODING_LIMITS.activeCauses }, (_, i) => emit(i)))
    expect(results.every((result) => result.accepted)).toBe(true)
    expect(await project.send({ eventId: "moved", diagnosticId: "code-1" })).toEqual({ accepted: false })
    expect(await emit(999)).toEqual({ accepted: false, suppressed: 1 })
    await project.send({ eventId: "clear", cause: "recovered" })
    expect((await emit(1000)).accepted).toBe(true)
  } finally { project.dispose() }
})

test("one wake per diagnostic episode, even across edits, until a complete recovery", async () => {
  const { opt, send, wakes, dispose } = await setup()
  expect((await send()).accepted).toBe(false)
  await opt()
  expect((await send()).accepted).toBe(true)
  expect((await send()).accepted).toBe(false)
  expect((await send({ generation: 2, eventId: "moved" })).accepted).toBe(false)
  expect((await send({ generation: 2, eventId: "cancel", cause: "cancelled" })).accepted).toBe(false)
  expect((await send({ generation: 2, eventId: "duck", cause: "duck" })).accepted).toBe(false)
  await observe()
  expect(wakes).toEqual(["e1"])
  await send({ generation: 3, eventId: "clear", cause: "recovered" })
  expect((await send({ generation: 2, eventId: "late" })).accepted).toBe(false)
  expect((await send({ generation: 4, eventId: "again" })).accepted).toBe(true)
  await observe()
  expect(wakes).toEqual(["e1", "again"])
  dispose()
})

test("recovery, revocation, opt-out and detach suppress pending suggestions independently", async () => {
  const [fixed, revoked, disabled, closed] = await Promise.all([setup(), setup(), setup(), setup()])
  const projects = [fixed, revoked, disabled, closed]
  await Promise.all(projects.map(async (project) => {
    await project.opt()
    await project.send()
  }))
  revoked.grant.version++
  closed.dispose()
  await Promise.all([fixed.send({ eventId: "fixed", cause: "recovered" }), disabled.opt({ enabled: false })])
  await observe()
  for (const project of projects) {
    expect(project.wakes).toHaveLength(0)
    project.dispose()
  }
})

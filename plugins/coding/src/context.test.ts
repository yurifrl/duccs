import { expect, test } from "bun:test"
import { type CodingAnswer, type CodingRequest, type ToolContext, CODING_LIMITS } from "@duck/contracts"

import { hostFixture } from "./host.fixture"

function reply(request: CodingRequest, payload: unknown): CodingAnswer {
  const { attachmentId, requestId, expected } = request
  return { attachmentId, requestId, expected, result: { ok: true, payload } }
}

async function reserved() {
  const host = await hostFixture()
  const input = await host.issue()
  const reservation = await host.contexts.reserve(input)
  reservation.bind("m")
  const turn = reservation.turn(host.spec.id)!
  return { ...host, input, reservation, turn }
}

test("ten debug projects release pending reads, context pins, active and waiting leases on detach", async () => {
  const { attachments, contexts, requests, workers, owner, connect, capture, spec } = await hostFixture()
  const resources = () => ({ ...workers.size(), calls: requests.size(), pins: contexts.size() })
  // Reuse the same host and browser to expose leaks across project lifetimes.
  for (let cycle = 0; cycle < 10; cycle++) {
    const { attachmentId } = await attachments.connect(owner.sender, connect)
    const session = attachments.owned(owner.sender, attachmentId)
    const ticket = await contexts.capture(session, { ...capture, attachmentId })
    const reservation = await contexts.reserve({
      ...ticket, sendId: crypto.randomUUID(), roomId: connect.roomId, sender: owner.sender,
    })
    reservation.bind("message")
    const turn = reservation.turn(spec.id)!
    const read = turn.instruction("turn-" + cycle).catch((error: unknown) => error)
    await owner.next()
    await workers.acquire(owner.sender.id, attachmentId, "debug", session.link.signal)
    const waiting = workers.acquire(owner.sender.id, attachmentId, "debug", session.link.signal)
      .catch((error: unknown) => error)
    expect(resources()).toEqual({ calls: 1, pins: 1, active: 1, waiting: 1 })
    const start = performance.now()
    session.link.release()
    expect(await waiting).toMatchObject({ code: expect.stringMatching(/unavailable|cancelled/) })
    expect(await read).toMatchObject({ code: "cancelled" })
    expect(resources()).toEqual({ calls: 0, pins: 0, active: 0, waiting: 0 })
    expect(performance.now() - start).toBeLessThan(2_000)
    turn.release()
    reservation.release()
  }
})

test("a racing send cannot reuse the ticket, but a failed room append can retry", async () => {
  const { session, contexts, issue, other, spec } = await hostFixture()
  const input = await issue()
  expect(input.recipients).toEqual([spec.id])
  await expect(contexts.reserve({ ...input, sender: other.sender })).rejects.toMatchObject({ code: "forbidden" })
  const first = contexts.reserve(input)
  await expect(contexts.reserve({ ...input, sendId: "second" })).rejects.toMatchObject({ code: "conflict" })
  const failed = await first
  failed.release()
  const retry = await contexts.reserve(input)
  retry.bind("m")
  expect(retry.turn("stranger")).toBeUndefined()
  contexts.release(session, input.contextId)
  await expect(contexts.reserve(input)).rejects.toMatchObject({ code: "conflict" })
  retry.release()
  await expect(contexts.reserve(input)).rejects.toMatchObject({ code: "expired" })
})

test("only the owning window can answer and only the authorized turn can read", async () => {
  const { owner, other, requests, turn, contexts, spec } = await reserved()
  await turn.authorize(spec)
  const instruction = turn.instruction("t")
  const request = await owner.next()
  expect(other.events).toHaveLength(0)
  const answer = reply(request, { text: "read", range: request.expected.range })
  expect(() => requests.answer(other.sender, answer)).toThrow()
  expect(() => requests.answer(owner.sender, { ...answer, expected: { ...request.expected, inputId: "different" } })).toThrow()
  expect(requests.size()).toBe(1)
  requests.answer(owner.sender, answer)
  expect((await instruction).text).toContain("read")
  await expect(turn.instruction("other-turn")).rejects.toMatchObject({ code: "forbidden" })

  const ctx = {
    duckId: spec.id, origin: { kind: "message", id: "m", roomId: "r" }, roomId: "r",
    protected: true, capabilityId: "coding.language", turnId: "t",
  } as ToolContext
  await expect(contexts.read({ ...ctx, turnId: "x" }, "hover", {})).rejects.toMatchObject({ code: "forbidden" })
  await expect(contexts.read(ctx, "hover", { path: "/other" })).rejects.toMatchObject({ code: "invalid" })
  const hover = contexts.read(ctx, "hover", {})
  const query = await owner.next()
  expect(query.action).toBe("hover")
  requests.answer(owner.sender, reply(query, { description: "unsigned" }))
  expect(await hover).toEqual({ description: "unsigned" })
  turn.release()
  await expect(contexts.read(ctx, "hover", {})).rejects.toMatchObject({ code: "forbidden" })
})

for (const reason of ["revoked", "roster", "changed", "moved", "disconnected", "replaced", "cleared"] as const) {
  test(reason + " invalidates an in-flight answer and never transfers the selection", async () => {
    const { requests, turn, contexts, attachments, owner, other, grant, spec, state, connect } = await reserved()
    const pending = turn.instruction("t")
    const request = await owner.next()
    const outcome = pending.catch((error: unknown) => error)
    switch (reason) {
      case "revoked": contexts.revoke({ duckId: spec.id }); break
      case "roster": contexts.revoke({ roomId: "r", members: [] }); break
      case "changed": grant.version++; break
      case "moved": state.fileId = "volume:2"; break
      case "disconnected": owner.controller.abort(); break
      case "replaced": await attachments.connect(owner.sender, connect); break
      case "cleared": state.epoch++; break
    }
    const answer = () => requests.answer(owner.sender, reply(request, { text: "read", range: request.expected.range }))
    // Some changes cancel immediately. An unannounced change is detected on reauthorization.
    if (reason === "changed" || reason === "moved" || reason === "cleared") answer()
    else expect(answer).toThrow("no longer pending")
    expect(await outcome).toBeInstanceOf(Error)
    expect(requests.size()).toBe(0)
    expect(other.events).toHaveLength(0)
    turn.release()
  })
}

test("wrong version, missing identity, a blind recipient and a losing tool owner fail closed", async () => {
  const { attachments, session, capture, connect, contexts, owner, grant, spec, issue } = await hostFixture()
  await expect(attachments.connect(owner.sender, { ...connect, version: 0 })).rejects.toMatchObject({ code: "upgrade_required" })
  await expect(contexts.capture(session, { ...capture, fileId: "elsewhere" })).rejects.toMatchObject({ code: "stale" })
  spec.blind = true
  await expect(issue()).rejects.toMatchObject({ code: "forbidden" })
  spec.blind = false
  grant.toolSources = { ...grant.toolSources, coding_context: "earlier.plugin" }
  await expect(issue()).rejects.toMatchObject({ code: "forbidden" })
})

test("a shared input counts once. The ninth pin and more than 32 MiB are refused", async () => {
  const { contexts, issue, session, capture } = await hostFixture()
  capture.bytes = CODING_LIMITS.projectBytes
  const one = await issue()
  await issue()
  capture.inputId = "two"
  await issue()
  capture.inputId = "three"
  await expect(issue()).rejects.toMatchObject({ code: "busy" })
  capture.inputId = "two"
  await Promise.all(Array.from({ length: 5 }, issue))
  await expect(issue()).rejects.toMatchObject({ code: "busy" })
  contexts.release(session, one.contextId)
  expect((await issue()).contextId).not.toBe(one.contextId)
  contexts.detach(session.id)
})

test("one revoked recipient cannot block another or fall back to a public turn", async () => {
  const host = await hostFixture()
  const { spec, grant, access, session, contexts, issue } = host
  const other = { ...spec, id: "stranger" }
  const resolve = access.grants
  access.grants = async (roomId, id) => id === other.id ? { ...grant, spec: other } : resolve(roomId, id)
  const input = await issue()
  contexts.revoke({ duckId: other.id })
  const reservation = await contexts.reserve(input)
  reservation.bind("m")
  expect(reservation.turn(other.id)?.signal.aborted).toBe(true)
  const allowed = reservation.turn(spec.id)
  expect(allowed?.signal.aborted).toBe(false)
  await allowed!.authorize(spec)
  reservation.release()
  expect(allowed?.signal.aborted).toBe(true)
  contexts.detach(session.id)
})

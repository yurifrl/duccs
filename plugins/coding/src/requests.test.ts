import { expect, spyOn, test } from "bun:test"

import { type CodingRequest, MAX_TOOL_OUTPUT_BYTES } from "@duck/contracts"
import { windowFor } from "./host.fixture"
import { createRequests } from "./requests"

function setup() {
  const requests = createRequests()
  const owner = windowFor("a")
  function read(signal: AbortSignal, turnId = "t") {
    return requests.read({
      sender: owner.sender, turnId, signal, attachmentId: "project", ticket: "ticket", action: "hover", args: {},
      expected: { inputId: "i", path: "main.c", fileId: "d:i", revision: "a".repeat(64), range: { from: 0, to: 1 } },
    }).catch((err: unknown) => err)
  }
  function answer({ requestId, expected, attachmentId }: CodingRequest, payload: unknown) {
    requests.answer(owner.sender, { requestId, expected, attachmentId, result: { ok: true, payload } })
  }
  return { requests, owner, read, answer }
}

test("two subscribers can cancel independently and only the last abort reaches the window", async () => {
  const { read, requests, owner, answer } = setup()
  const a = new AbortController(), b = new AbortController()
  const first = read(a.signal)
  const second = read(b.signal)
  const prior = await owner.next()
  expect(requests.size()).toBe(1)
  a.abort()
  expect(await first).toMatchObject({ code: "cancelled" })
  expect(owner.events).toHaveLength(1)
  b.abort()
  expect(await second).toMatchObject({ code: "cancelled" })
  expect(owner.events.at(-1)).toMatchObject({ type: "plugin.cancel", payload: { requestId: prior.requestId } })
  expect(() => answer(prior, { description: "late" })).toThrow("no longer pending")
  expect(requests.size()).toBe(0)
})

test("one subscriber can leave while another receives the shared result", async () => {
  const { read, requests, owner, answer } = setup()
  const controller = new AbortController()
  const first = read(controller.signal)
  const second = read(owner.sender.signal)
  const pending = await owner.next()
  controller.abort()
  expect(await first).toMatchObject({ code: "cancelled" })
  expect(owner.events).toHaveLength(1)
  expect(requests.size()).toBe(1)
  answer(pending, { description: "still available" })
  expect(await second).toEqual({ description: "still available" })
  expect(requests.size()).toBe(0)
})

test("overlapping turns keep distinct queries, cannot cancel one another, and settle once", async () => {
  const { read, requests, owner, answer } = setup()
  const a = read(owner.sender.signal, "t1")
  const b = read(owner.sender.signal, "t2")
  const first = await owner.next()
  const second = await owner.next()
  expect(first.requestId).not.toBe(second.requestId)
  expect(() => requests.cancel(windowFor("b").sender, second.requestId)).toThrow()
  answer(second, { description: "second" })
  expect(() => answer(second, { description: "forged retry" })).toThrow("no longer pending")
  requests.cancel(owner.sender, first.requestId)
  requests.cancel(owner.sender, first.requestId)
  expect(await a).toMatchObject({ code: "cancelled" })
  expect(await b).toEqual({ description: "second" })
  expect(requests.size()).toBe(0)
})

test("an answer at the deadline is rejected even before the timeout callback runs", async () => {
  const { read, requests, owner, answer } = setup()
  const first = read(owner.sender.signal)
  const second = read(owner.sender.signal)
  const query = await owner.next()
  const clock = spyOn(Date, "now").mockReturnValue(query.deadline)
  try {
    expect(() => answer(query, { description: "late" })).toThrow("Read timed out.")
  } finally {
    clock.mockRestore()
  }
  expect(await Promise.all([first, second])).toMatchObject([{ code: "timeout" }, { code: "timeout" }])
  expect(requests.size()).toBe(0)
})

test("strict action result parsing and UTF-8 byte limits apply before settlement", async () => {
  const { owner, read, answer } = setup()
  const malformed = read(owner.sender.signal)
  answer(await owner.next(), { description: "text", other: "unsolicited" })
  expect(await malformed).toMatchObject({ code: "invalid" })
  const oversized = read(owner.sender.signal)
  answer(await owner.next(), { description: "ü".repeat(MAX_TOOL_OUTPUT_BYTES / 2) })
  expect(await oversized).toMatchObject({ code: "too_large" })
})

test("a completed run shares only the selected bytes and refuses a wrong-sized reply", async () => {
  const { owner, requests, answer } = setup()
  const request = {
    sender: owner.sender, signal: owner.sender.signal, turnId: "t", attachmentId: "a",
    ticket: "ticket", action: "memory" as const,
    expected: { inputId: "i", fileId: "d:i", path: "main.c", revision: "a".repeat(64),
      range: { from: 1, to: 2 }, runId: "run", runMemory: { offset: 24, count: 4 } },
  }
  const args = { memoryReference: "linear", offset: 24, count: 4 }
  for (const bad of [{ offset: 23 }, { count: 5 }, { memoryReference: "0x0" }]) {
    expect(() => requests.read({ ...request, args: { ...args, ...bad } })).toThrow("Outside")
  }
  expect(owner.events).toHaveLength(0)
  const first = requests.read({ ...request, args })
  answer(await owner.next(), { bytes: [1, 2] })
  await expect(first).rejects.toMatchObject({ code: "invalid" })
  const slice = requests.read({ ...request, args: { ...args, offset: 25, count: 2 } })
  answer(await owner.next(), { bytes: [85, null] })
  expect(await slice).toEqual({ bytes: [85, null] })
  expect(requests.size()).toBe(0)
})

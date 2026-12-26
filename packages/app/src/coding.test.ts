import { expect, test } from "bun:test"
import { codingTool, type DuckDriver, type TransientHarnessTurn } from "@duck/contracts"
import { answer, fixture, success } from "./coding.fixture"

test("only the capturing browser and transient model see the selection and tool result, including after restart", async () => {
  const { app, owner, other, audit, inputs, selection, description, roomId, capture, range, finish } = await fixture()
  let replay: Parameters<typeof finish>[0]
  try {
    const post = await capture()
    const { ticket, ...retry } = post
    expect(await other.request("message.post", post)).toMatchObject({ ok: false, error: { code: "forbidden" } })
    expect(await app.core.roomLog.messages(roomId)).toEqual([])
    const receipt = await success(owner.request("message.post", post))
    if (!receipt) throw new Error("Negotiated send returned no receipt")
    const request = await owner.next("context")
    expect(request.ticket).toBe(ticket)
    const response = answer(request, { text: selection, range })
    expect(await other.invoke("coding.answer", response)).toMatchObject({ ok: false, error: { code: "forbidden" } })
    expect(await owner.invoke("coding.answer", { ...response, expected: { ...request.expected, inputId: "other" } }))
      .toMatchObject({ ok: false, error: { code: "stale" } })
    expect(inputs).toHaveLength(0)
    expect(await success(other.request("message.post", retry))).toEqual(receipt)
    await owner.coding("coding.answer", response)
    expect(await owner.invoke("coding.answer", response)).toMatchObject({ ok: false, error: { code: "stale" } })
    const hover = await owner.next("hover")
    expect(hover.expected).toEqual(request.expected)
    expect(hover.turnId).toBe(request.turnId)
    audit.push(await success(other.request("debug.snapshot", {})))
    await owner.coding("coding.answer", answer(hover, { description }))
    await app.core.idle()
    expect(inputs).toHaveLength(2)
    expect(inputs[0]).toContain(selection)
    expect(inputs[1]).toContain(description)
    const messages = await app.core.roomLog.messages(roomId)
    audit.push(messages)
    expect(messages).toMatchObject([
      { id: receipt.messageId, deliveries: [{ duckId: "ada", status: "replied",
        actions: [{ name: codingTool("hover"), outcome: "ok" }] }] },
      { author: "ada", parts: [{ type: "text", text: "published answer" }] },
    ])
    const reply = messages[1]!
    expect(reply.turn).toBeUndefined()
    expect(await success(other.request("message.steps", { roomId, messageId: reply.id }))).toEqual({ steps: [] })
    await success(other.request("message.post", { roomId, threadRoot: receipt.messageId, text: "Follow up." }))
    await app.core.idle()
    expect(inputs).toHaveLength(3)
    expect(inputs[2]).toContain("Follow up.")
    audit.push(inputs[2], await success(other.request("debug.snapshot", {})))
    const history = await success(other.request("message.list", { roomId }))
    expect(history.messages).toHaveLength(4)
    expect(history.messages.at(-1)?.turn).toBeDefined()
    audit.push(history)
    replay = async (client) => {
      await success(client.request("room.open", { roomId }))
      expect(await success(client.request("message.post", retry))).toEqual(receipt)
      const restored = await success(client.request("message.list", { roomId }))
      audit.push(restored)
      expect(restored).toEqual(history)
    }
  } finally {
    await finish(replay)
  }
  expect(inputs).toHaveLength(3)
}, 30_000)

for (const change of ["disconnect", "revoke"] as const) {
  test(`a pending private read stops on ${change} and a late answer cannot publish`, async () => {
    const { app, owner, other, audit, inputs, selection, description, roomId, spec, capture, range, finish } = await fixture()
    try {
      const post = await capture()
      const receipt = await success(owner.request("message.post", post))
      if (!receipt) throw new Error("Negotiated send returned no receipt")
      await owner.coding("coding.answer", answer(await owner.next("context"), { text: selection, range }))
      const read = await owner.next("hover")
      if (change === "disconnect") owner.close()
      else await success(other.request("duck.save", {
        duckId: spec.id, expectedVersion: 1, spec: { ...spec, capabilities: [{ id: "coding.context", config: {} }] },
      }))
      await app.core.idle()
      const stale = { ok: false, error: { code: "stale" } }
      expect(await other.invoke("coding.answer", answer(read, { description }))).toMatchObject(stale)
      if (change === "revoke") {
        expect(owner.events.some((event) => event.type === "plugin.cancel")).toBe(true)
        expect(await owner.invoke("coding.answer", answer(read, { description }))).toMatchObject(stale)
      }
      const messages = await app.core.roomLog.messages(roomId)
      audit.push(messages, await success(other.request("debug.snapshot", {})))
      expect(messages).toMatchObject([{ id: receipt.messageId, deliveries: [{ duckId: spec.id, status: "revoked" }] }])
      expect(inputs).toHaveLength(1)
      expect(inputs[0]).toContain(selection)
    } finally {
      await finish()
    }
  }, 30_000)
}

test("a disposable driver gets only scoped reads and explicit text survives its close", async () => {
  const calls: string[] = []
  const relay: { turn?: TransientHarnessTurn; input?: string; output?: string } = {}
  const driver: DuckDriver = {
    id: "disposable",
    async run() { calls.push("persistent"); return [] },
    async transient(turn) {
      relay.turn = turn
      calls.push("open")
      return {
        async run({ instruction }) {
          calls.push("run")
          relay.input = instruction
          const denied = await turn.call({ callId: "deny", name: "write", args: { instruction } })
          if (!denied.failed) throw new Error("An ungranted tool ran")
          const result = await turn.call({ callId: "inspect-symbol", name: codingTool("hover"), args: {} })
          relay.output = result.output
          return [
            { type: "tool-hover", state: "done", output: result.output },
            { type: "text", text: "driver reply" },
          ]
        },
        async close() { calls.push("close") },
      }
    },
  }
  const { app, owner, audit, selection, description, roomId, capture, range, finish } = await fixture({ driver })
  try {
    await success(owner.request("message.post", await capture()))
    await owner.coding("coding.answer", answer(await owner.next("context"), { text: selection, range }))
    await owner.coding("coding.answer", answer(await owner.next("hover"), { description }))
    await app.core.idle()
    expect(calls).toEqual(["open", "run", "close"])
    expect(relay.input).toContain(selection)
    expect(relay.output).toContain(description)
    const { turn } = relay
    expect(turn).toBeDefined()
    expect(turn).not.toHaveProperty("say")
    expect(turn).not.toHaveProperty("mounts")
    expect(turn!.signal.aborted).toBe(true)
    await expect(turn!.call({ callId: "late", name: codingTool("hover"), args: {} })).rejects.toThrow()
    const messages = await app.core.roomLog.messages(roomId)
    audit.push(messages, await success(owner.request("debug.snapshot", {})))
    expect(messages[1]?.parts).toEqual([{ type: "text", text: "driver reply" }])
    expect(messages[1]?.turn).toBeUndefined()
  } finally {
    await finish()
  }
}, 30_000)

test("a driver blocked in its private loop closes immediately on lost access", async () => {
  const entered = Promise.withResolvers<void>()
  const closed = Promise.withResolvers<void>()
  let releases = 0
  const driver: DuckDriver = {
    id: "waiting",
    async run() { throw new Error("Must use disposable session") },
    async transient(turn) {
      return {
        async run() {
          entered.resolve()
          await closed.promise
          return [{ type: "text", text: "late answer" }]
        },
        async close() {
          if (turn.signal.aborted) releases++
          closed.resolve()
        },
      }
    },
  }
  const { app, owner, other, selection, roomId, spec, capture, range, finish } = await fixture({ driver })
  try {
    await success(owner.request("message.post", await capture()))
    await owner.coding("coding.answer", answer(await owner.next("context"), { text: selection, range }))
    await entered.promise
    await success(other.request("duck.save", {
      duckId: spec.id, expectedVersion: 1, spec: { ...spec, capabilities: [] },
    }))
    await app.core.idle()
    expect(releases).toBe(1)
    expect(await app.core.roomLog.messages(roomId)).toMatchObject([{ deliveries: [{ status: "revoked" }] }])
  } finally {
    closed.resolve()
    await finish()
  }
}, 5_000)

test("a driver without a disposable session cannot even ask the browser for private text", async () => {
  let runs = 0
  const driver = { id: "persistent", async run() { runs++; return [] } }
  const { app, owner, roomId, capture, finish } = await fixture({ driver })
  try {
    await success(owner.request("message.post", await capture()))
    await app.core.idle()
    expect(runs).toBe(0)
    expect(owner.events.some((event) => event.type === "plugin.request")).toBe(false)
    expect(await app.core.roomLog.messages(roomId)).toMatchObject([{ deliveries: [{ status: "failed" }] }])
  } finally {
    await finish()
  }
}, 30_000)

test("the turn deadline cancels its first browser read without waiting for the read deadline", async () => {
  const { app, owner, inputs, roomId, capture, finish } = await fixture({ timeout: 500 })
  try {
    await success(owner.request("message.post", await capture()))
    const read = await owner.next("context")
    await app.core.idle()
    await success(owner.request("debug.snapshot", {}))
    expect(owner.events).toContainEqual(expect.objectContaining({
      type: "plugin.cancel", payload: expect.objectContaining({ requestId: read.requestId }),
    }))
    expect(inputs).toHaveLength(0)
    expect(await app.core.roomLog.messages(roomId)).toMatchObject([{ deliveries: [{ status: "interrupted" }] }])
  } finally {
    await finish()
  }
}, 5_000)

test("revoking one selected recipient before send keeps the other authorized recipient", async () => {
  const { app, owner, other, inputs, selection, description, roomId, spec, capture, range, finish } = await fixture({ second: true })
  try {
    const post = await capture()
    await success(other.request("duck.save", {
      duckId: spec.id, expectedVersion: 1, spec: { ...spec, capabilities: [] },
    }))
    await success(owner.request("message.post", post))
    await owner.coding("coding.answer", answer(await owner.next("context"), { text: selection, range }))
    await owner.coding("coding.answer", answer(await owner.next("hover"), { description }))
    await app.core.idle()
    const messages = await app.core.roomLog.messages(roomId)
    expect(messages).toHaveLength(2)
    expect(messages[1]?.author).toBe("bob")
    expect(messages[0]?.deliveries).toEqual(expect.arrayContaining([
      expect.objectContaining({ duckId: spec.id, status: "revoked" }),
      expect.objectContaining({ duckId: "bob", status: "replied" }),
    ]))
    expect(inputs).toHaveLength(2)
  } finally {
    await finish()
  }
}, 30_000)

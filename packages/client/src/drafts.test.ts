import { expect, test } from "bun:test"
import type { CommandPayloads, ComposerContext } from "@duck/contracts"

import { createMessageDrafts } from "./drafts"
import type { Reply } from "./socket"

type Post = CommandPayloads["message.post"]
const confirmed = (logEpoch: number) => ({ ok: true as const, payload: { messageId: "posted", logEpoch } })
const offline = { ok: false as const, error: { code: "offline", message: "lost receipt" } }

test("a lost, empty or stale receipt leaves an identical retry, even across rebinding and room clears", async () => {
  const drafts = createMessageDrafts()
  const sent: Post[] = []
  const gate = Promise.withResolvers<Reply<"message.post">>()
  const room = drafts.inRoom("r", async input => {
    sent.push(input)
    if (sent.length === 1) return gate.promise
    if (sent.length === 2) return { ok: true, payload: null }
    if (sent.length === 3) return confirmed(3)
    return confirmed(2)
  })
  const refs = [{ kind: "file" as const, id: "a", privateLabel: "local" }]
  room.updateDraft({ text: "  read  ", refs })
  const sending = room.post(2)
  refs[0]!.id = "b"
  room.updateDraft({ refs: [{ kind: "file", id: "a" }] })
  expect(await drafts.inRoom("r", async () => confirmed(3)).post(3)).toBeUndefined()
  gate.resolve(offline)
  expect(await sending).toEqual(offline)
  expect(await room.post(3)).toMatchObject({ ok: false, error: { code: "unconfirmed" } })
  expect(await room.post(3)).toMatchObject({ ok: false, error: { code: "unconfirmed" } })
  expect(room.draftFor().text).toBe("  read  ")
  expect(await room.post(3)).toEqual(confirmed(2))
  expect(sent[0]).toEqual({
    roomId: "r", text: "read", refs: [{ kind: "file", id: "a" }], logEpoch: 2, sendId: expect.any(String),
  })
  expect(sent).toEqual(Array(4).fill(sent[0]))
  expect(room.draftFor()).toEqual({ text: "", refs: [] })
})

test("an older acknowledgement cannot release a replacement or erase an edit", async () => {
  const sent: Post[] = []
  const gate = Promise.withResolvers<void>()
  const room = createMessageDrafts().inRoom("r", async input => {
    sent.push(input)
    if (sent.length === 1) await gate.promise
    return confirmed(input.logEpoch)
  })
  const releases: string[] = []
  function pin(ticket: string): ComposerContext {
    return {
      ticket, contextId: "pin", label: "local only", signal: new AbortController().signal,
      detail: "private", claimBy: 123, onRelease: () => { releases.push(ticket) },
    }
  }
  const context = pin("next")
  room.updateDraft({ context: pin("first") })
  expect(await room.post(1, undefined, true)).toBeUndefined()
  const first = room.post(1)
  room.updateDraft({ context, text: "next" })
  expect(releases).toEqual(["first"])
  gate.resolve()
  await first
  expect(room.draftFor().context).toBe(context)
  expect(releases).toEqual(["first"])
  expect(sent[0]).toEqual({ roomId: "r", sendId: expect.any(String), logEpoch: 1, text: "", contextId: "pin", ticket: "first" })
  await room.post(1)
  expect(sent[1]?.sendId).not.toBe(sent[0]?.sendId)
  expect(releases).toEqual(["first", "next"])
})

test("retiring a consumed capture preserves a newer edit and its pending plain delivery", async () => {
  const sent: Post[] = []
  const older = Promise.withResolvers<void>()
  const newer = Promise.withResolvers<Reply<"message.post">>()
  const room = createMessageDrafts().inRoom("r", async input => {
    sent.push(input)
    if (sent.length === 1) await older.promise
    else if (sent.length === 2) return newer.promise
    return confirmed(input.logEpoch)
  })
  let releases = 0
  const context = { contextId: "pin", ticket: "once", label: "capture", onRelease: () => { releases++ } }
  room.updateDraft({ text: "old", context })
  const first = room.post(1)
  const refs = [{ kind: "duck" as const, id: "syntax" }]
  room.updateDraft({ text: "new", refs })
  const second = room.post(1, undefined, true)
  older.resolve()
  await first
  expect(room.draftFor()).toEqual({ text: "new", refs })
  expect(releases).toBe(1)
  expect(await room.post(2)).toBeUndefined()
  newer.resolve(offline)
  await second
  expect(await room.post(2)).toEqual(confirmed(1))
  expect(sent[1]).toEqual({ roomId: "r", sendId: expect.any(String), logEpoch: 1, text: "new", refs })
  expect(sent[2]).toEqual(sent[1])
  expect(releases).toBe(1)
  expect(room.draftFor().text).toBe("")
})

test("individual windows, rooms, and threads can deliver independently", async () => {
  let changes = 0
  const drafts = createMessageDrafts(() => { changes++ })
  const sent: Post[] = []
  const gate = Promise.withResolvers<void>()
  const send = async (input: Post) => {
    sent.push(input)
    await gate.promise
    return confirmed(0)
  }
  const missing = drafts.inRoom(undefined, send)
  missing.updateDraft({ text: "ignore" })
  expect(await missing.post(0)).toBeUndefined()
  const a = drafts.inRoom("a", send)
  const b = drafts.inRoom("b", send)
  a.updateDraft({ text: "   " })
  expect(await a.post(0)).toBeUndefined()
  a.updateDraft({ text: "main" })
  a.updateDraft({ text: "reply" }, "root")
  b.updateDraft({ refs: [{ kind: "file", id: "note" }] }, "root")
  expect(createMessageDrafts().inRoom("a", send).draftFor().text).toBe("")
  const replies = Promise.all([a.post(0, "root"), b.post(0, "root")])
  expect(sent.map(({ roomId, threadRoot, text }) => [roomId, threadRoot, text])).toEqual([
    ["a", "root", "reply"], ["b", "root", ""],
  ])
  expect(sent[0]?.sendId).not.toBe(sent[1]?.sendId)
  gate.resolve()
  await replies
  expect(changes).toBe(6)
  expect(a.draftFor().text).toBe("main")
  expect(a.draftFor("root").text).toBe("")
  expect(b.draftFor("root").refs).toEqual([])
})

test("a rejected send releases the pending lock and keeps each retry mode separate", async () => {
  const sent: Post[] = []
  const room = createMessageDrafts().inRoom("r", async input => {
    sent.push(input)
    if (sent.length === 1) throw new Error("interrupted")
    return offline
  })
  room.updateDraft({ text: "review", context: { contextId: "pin", ticket: "secret", label: "file" } })
  await expect(room.post(1)).rejects.toThrow("interrupted")
  await room.post(2, undefined, true)
  await room.post(3)
  await room.post(4, undefined, true)
  expect(sent[0]?.sendId).not.toBe(sent[1]?.sendId)
  expect(sent[2]).toEqual(sent[0])
  expect(sent[3]).toEqual(sent[1])
  expect(sent[1]).not.toHaveProperty("ticket")
  expect(room.draftFor().context?.ticket).toBe("secret")
})

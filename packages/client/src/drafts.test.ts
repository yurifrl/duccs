import { expect, test } from "bun:test"
import { MAX_MESSAGE_PICTURES, MAX_PICTURE_BYTES, type CommandPayloads, type ComposerContext } from "@duck/contracts"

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

/** Uploads that end when a test says so, in any order. */
function uploading() {
  const started: { payload: CommandPayloads["picture.add"]; gate: PromiseWithResolvers<Reply<"picture.add">> }[] = []
  return {
    started,
    add(payload: CommandPayloads["picture.add"]) {
      const gate = Promise.withResolvers<Reply<"picture.add">>()
      started.push({ payload, gate })
      return gate.promise
    },
    accept: (index: number) =>
      started[index]!.gate.resolve({ ok: true, payload: { id: `pic_${index}.png`, mediaType: "image/png" } }),
  }
}
const picture = (name: string, size = 3) => ({ name, bytes: new Uint8Array(size) })
const unavailable = { ok: false as const, error: { code: "unavailable", message: "no picture store" } }

test("pictures upload at once, and a failed one leaves the others in the draft that is current", async () => {
  const { started, add, accept } = uploading()
  let changes = 0
  const drafts = createMessageDrafts(() => { changes++ })
  const room = drafts.inRoom("r", async () => confirmed(0), add)
  const other = drafts.inRoom("other", async () => confirmed(0), add)
  other.updateDraft({ text: "elsewhere" })
  room.updateDraft({ text: "main" })
  const before = changes
  const attached = room.attach!([picture(" a.png "), picture("b.png"), picture("c.png")], "root")
  expect(started.map(({ payload }) => payload)).toEqual(Array(3).fill({ roomId: "r", data: "AAAA" }))
  expect(changes).toBeGreaterThan(before)
  expect(room.draftFor("root")).toEqual({ text: "", refs: [], attaching: 3 })

  room.updateDraft({ text: "typed meanwhile" }, "root")
  accept(2)
  started[1]!.gate.resolve(unavailable)
  accept(0)
  expect(await attached).toEqual([
    { ok: true, payload: { id: "pic_0.png", mediaType: "image/png" } },
    unavailable,
    { ok: true, payload: { id: "pic_2.png", mediaType: "image/png" } },
  ])
  expect(room.draftFor("root")).toEqual({
    text: "typed meanwhile",
    refs: [{ kind: "picture", id: "pic_2.png", name: "c.png" }, { kind: "picture", id: "pic_0.png", name: "a.png" }],
  })
  expect(room.draftFor()).toEqual({ text: "main", refs: [] })
  expect(other.draftFor()).toEqual({ text: "elsewhere", refs: [] })
})

test("a post waits for the uploads and goes once, and a retry keeps the same pictures", async () => {
  const { add, accept } = uploading()
  const sent: Post[] = []
  const room = createMessageDrafts().inRoom("r", async input => {
    sent.push(input)
    return sent.length === 1 ? offline : confirmed(1)
  }, add)
  const attached = room.attach!([picture("a.png"), picture("b.png")])
  const posts = [room.post(1), room.post(1)]
  accept(0)
  await Bun.sleep(0)
  expect(sent).toEqual([])
  accept(1)
  await attached
  expect(await Promise.all(posts)).toEqual([offline, undefined])
  expect(await room.post(2)).toEqual(confirmed(1))
  expect(sent[0]?.refs).toEqual([
    { kind: "picture", id: "pic_0.png", name: "a.png" }, { kind: "picture", id: "pic_1.png", name: "b.png" },
  ])
  expect(sent).toEqual([sent[0]!, sent[0]!])
  expect(room.draftFor()).toEqual({ text: "", refs: [] })
})

test("a post that waited for a failed upload is not sent, and the next one is", async () => {
  const { started, add } = uploading()
  const sent: Post[] = []
  const room = createMessageDrafts().inRoom("r", async input => {
    sent.push(input)
    return confirmed(1)
  }, add)
  room.updateDraft({ text: "see this" })
  const attached = room.attach!([picture("a.png")])
  const posting = room.post(1)
  started[0]!.gate.resolve(unavailable)
  expect(await attached).toEqual([unavailable])
  expect(await posting).toBeUndefined()
  expect(sent).toEqual([])
  expect(room.draftFor()).toEqual({ text: "see this", refs: [] })
  expect(await room.post(1)).toEqual(confirmed(1))
})

test("an upload that outlasts a send lands in the next draft", async () => {
  const { add, accept } = uploading()
  const gate = Promise.withResolvers<Reply<"message.post">>()
  const room = createMessageDrafts().inRoom("r", () => gate.promise, add)
  room.updateDraft({ text: "first" })
  const sending = room.post(1)
  const attached = room.attach!([picture("a.png")])
  gate.resolve(confirmed(1))
  await sending
  expect(room.draftFor()).toEqual({ text: "", refs: [], attaching: 1 })
  accept(0)
  await attached
  expect(room.draftFor()).toEqual({ text: "", refs: [{ kind: "picture", id: "pic_0.png", name: "a.png" }] })
})

test("a picture over a limit is refused before it is uploaded", async () => {
  const { started, add, accept } = uploading()
  const room = createMessageDrafts().inRoom("r", async () => confirmed(0), add)
  const invalid = { ok: false, error: { code: "invalid" } }
  expect(await room.attach!([picture("big.png", MAX_PICTURE_BYTES + 1), picture("a/b.png")])).toMatchObject([invalid, invalid])
  expect(started).toEqual([])
  const first = room.attach!([picture("first.png")])
  accept(0)
  await first
  const rest = room.attach!(Array.from({ length: MAX_MESSAGE_PICTURES }, (_, i) => picture(`${i}.png`)))
  expect(started).toHaveLength(MAX_MESSAGE_PICTURES)
  for (let i = 1; i < MAX_MESSAGE_PICTURES; i++) accept(i)
  expect((await rest).at(-1)).toMatchObject(invalid)
  expect(room.draftFor().refs).toHaveLength(MAX_MESSAGE_PICTURES)
})

test("a caller that cannot add pictures has no attach", () => {
  const drafts = createMessageDrafts()
  expect(drafts.inRoom("r", async () => confirmed(0)).attach).toBeUndefined()
  expect(drafts.inRoom(undefined, async () => confirmed(0), uploading().add).attach).toBeUndefined()
})

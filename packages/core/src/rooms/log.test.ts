import {
  SEGMENT_MAX_MESSAGES,
  reviewStates,
  type DocumentEnvelope,
  type Message,
  type MessagePart,
} from "@duck/contracts"
import { describe, expect, test } from "bun:test"

import { openDocumentStore, type DocumentStore } from "../storage/documents"
import { scriptedEngine } from "../testing"
import { openRoomLog, type RoomLog, type RoomLogIndex, unreadDocumentId } from "./log"

const ROOM = "room_1"
const AT = 1_000

function text(value: string): MessagePart {
  return { type: "text", text: value }
}

/** For a post that carries no refs. */
const prepareRefs = async () => []

/** The room's index as stored: what the sidebar reads, which the log itself does not expose (§11, §12). */
async function indexOf(documents: DocumentStore, roomId: string): Promise<RoomLogIndex> {
  const stored = await documents.read("room-log-index", roomId)
  return stored?.body as RoomLogIndex
}

function logFor(markIds: readonly string[] = []): {
  log: RoomLog
  documents: DocumentStore
  changes: DocumentEnvelope[]
} {
  const engine = scriptedEngine()
  const documents = openDocumentStore({ engine })
  const changes: DocumentEnvelope[] = []
  documents.subscribe((changed) => changes.push(...changed))
  const log = openRoomLog({
    documents,
    now: () => AT,
    markIds: async () => markIds,
  })
  return { log, documents, changes }
}

describe("room log", () => {
  test("the latest page and both exclusive cursors keep post order across segment boundaries", async () => {
    const { log } = logFor()
    const all = await Promise.all(Array.from({ length: SEGMENT_MAX_MESSAGES + 2 }, (_, i) =>
      log.append({ roomId: ROOM, author: "you", parts: [text(String(i))] })))
    const before = all.at(-1)!.id
    const after = all.at(-5)!.id
    const [tail, previous, next] = await Promise.all([
      log.page(ROOM, { tail: true, limit: 3 }),
      log.page(ROOM, { before, limit: 3 }),
      log.page(ROOM, { after, limit: 3 }),
    ])
    expect(tail).toEqual({ messages: all.slice(-3), logEpoch: 0 })
    expect(previous.messages).toEqual(all.slice(-4, -1))
    expect(next).toEqual(previous)
    expect((await log.page(ROOM, { before: all[0].id, limit: 3 })).messages).toEqual([])
    await log.clear(ROOM)
    await expect(log.page(ROOM, { before, limit: 3 })).rejects.toMatchObject({ code: "conflict" })
    expect(await log.page(ROOM, { tail: true, limit: 3 })).toEqual({ messages: [], logEpoch: 1 })
  })

  test("a cleared cursor cannot join old messages to a new history", async () => {
    const { log } = logFor()
    const append = () => log.append({ roomId: ROOM, author: "you", parts: [text("message")] })
    const { id: after } = await append()
    const next = await append()
    expect(await log.messages(ROOM, { after, limit: 1 })).toEqual([next])
    expect(await log.messages(ROOM, { after: next.id })).toEqual([])
    await log.clear(ROOM)
    const replacement = await append()
    await expect(log.messages(ROOM, { after })).rejects.toMatchObject({ code: "conflict" })
    expect(await log.messages(ROOM)).toEqual([replacement])
  })

  test("one review log serializes competing edits, replies and retries across clear and restart", async () => {
    const { log, documents } = logFor(["tab"])
    const anchor = {
      roomId: ROOM, workspaceId: "linked", fileId: "file", inputId: "input", path: "src/main.ts",
      revision: "1".repeat(64), from: 1, to: 5, selectionLength: 4, selectionDigest: "2".repeat(64),
      leftLength: 1, leftDigest: "3".repeat(64), rightLength: 8, rightDigest: "4".repeat(64),
    }
    const start = {
      roomId: ROOM, logEpoch: 0, actionKey: crypto.randomUUID(), kind: "start" as const, anchor, text: "why?",
    }
    const first = await log.review(start, "duck")
    expect(first).toMatchObject({ rootId: first.messageId, revision: 0, resolved: false })
    expect(await documents.read("unread", unreadDocumentId(ROOM, "tab"))).toBeDefined()
    expect(await log.review(start, "duck")).toEqual(first)
    const other = await log.review({ ...start, actionKey: crypto.randomUUID() }, "duck")
    expect(first.rootId).not.toBe(other.rootId)
    await expect(log.review({ ...start, text: "new text" }, "duck")).rejects.toMatchObject({ code: "conflict" })
    await Promise.all(Array.from({ length: SEGMENT_MAX_MESSAGES - 2 }, () =>
      log.append({ roomId: ROOM, author: "you", parts: [text("fill segment")] })))
    const base = { roomId: ROOM, logEpoch: 0, rootId: first.rootId }
    const resolve = { ...base, actionKey: crypto.randomUUID(), kind: "resolve" as const, expectedRevision: 0 }
    await expect(log.review(resolve, "duck")).rejects.toMatchObject({ code: "forbidden" })
    const [winner, losing, reply] = await Promise.all([
      log.review(resolve, "you"),
      log.review({ ...resolve, actionKey: crypto.randomUUID() }, "you"),
      log.review({ ...base, kind: "reply", actionKey: crypto.randomUUID(), text: "answer" }, "duck"),
    ])
    expect(winner).toMatchObject({ resolved: true, revision: 1 })
    expect(losing).toEqual({ ...winner, conflict: true })
    expect(reply).toMatchObject({ rootId: first.rootId, revision: 1 })
    const reopened = await log.review({
      ...base, kind: "reopen", actionKey: crypto.randomUUID(), expectedRevision: 1,
    }, "you")
    expect(reopened).toMatchObject({ resolved: false, revision: 2 })
    const reattached = await log.review({
      ...base, kind: "reattach", actionKey: crypto.randomUUID(), expectedRevision: 2,
      anchor: { ...anchor, inputId: "next", from: 2, to: 6 },
    }, "you")
    expect(reattached).toMatchObject({ anchor: { inputId: "next" }, revision: 3 })
    expect(await log.remove({ roomId: ROOM, messageId: first.rootId })).toBe(false)
    expect(await log.update({ roomId: ROOM, messageId: first.rootId, parts: [text("changed")] })).toBeUndefined()
    const restored = openRoomLog({ documents })
    await restored.recover()
    expect(await restored.review(resolve, "you")).toEqual(winner)
    const messages = await restored.messages(ROOM)
    const events = messages.filter(({ review }) => review)
    expect(events.map(({ review }) => review?.kind))
      .toEqual(["start", "start", "resolve", "reply", "reopen", "reattach"])
    expect(events.slice(2).every(({ threadRoot }) => threadRoot === first.rootId)).toBe(true)
    expect(reviewStates(messages).get(first.rootId)).toEqual(reattached)
    expect(await restored.review({ ...resolve, actionKey: crypto.randomUUID() }, "you"))
      .toEqual({ ...reattached, conflict: true })
    await restored.clear(ROOM)
    await expect(restored.review(resolve, "you")).rejects.toMatchObject({ code: "stale" })
    await expect(restored.review(start, "duck")).rejects.toMatchObject({ code: "stale" })
    expect(await restored.messages(ROOM)).toEqual([])
  })

  test("a retried send gets the original receipt across reconnect and restart, until clear", async () => {
    const { log, documents } = logFor()
    const payload = { roomId: ROOM, sendId: crypto.randomUUID(), logEpoch: 0, text: "why?" }
    const post = { payload, prepareRefs, recipients: () => ["a", "b"] }
    const [first, other] = await Promise.all([log.post(post), log.post(post)])
    expect(first.fresh).toBe(true)
    expect(other.fresh).toBe(false)
    expect(other.message.id).toBe(first.message.id)
    expect(first.message.deliveries).toEqual([
      { duckId: "a", status: "pending" }, { duckId: "b", status: "pending" },
    ])
    await expect(log.post({ ...post, payload: { ...payload, text: "what?" } })).rejects.toMatchObject({ code: "conflict" })
    const answerTo = { messageId: first.message.id, duckId: "a" }
    const reply = await log.append({ roomId: ROOM, author: "a", parts: [text("yes")], answerTo })
    expect(await log.settle(ROOM, answerTo, "failed")).toBe(false)
    await expect(log.append({ roomId: ROOM, author: "a", parts: [text("again")], answerTo })).rejects.toMatchObject({ code: "stale" })

    const reopened = openRoomLog({ documents })
    await reopened.recover()
    const retry = await reopened.post(post)
    expect(retry.fresh).toBe(false)
    expect(retry.message.deliveries).toEqual([
      { duckId: "a", status: "replied", replyId: reply.id }, { duckId: "b", status: "interrupted" },
    ])
    expect(await reopened.messages(ROOM)).toHaveLength(2)
    await reopened.clear(ROOM)
    expect(await reopened.epoch(ROOM)).toBe(1)
    await expect(reopened.post(post)).rejects.toMatchObject({ code: "stale" })
    expect(await reopened.messages(ROOM)).toHaveLength(0)
  })

  test("reservation is unique and cannot block clear or survive its stale append", async () => {
    const { log } = logFor()
    const payload = { roomId: ROOM, sendId: crypto.randomUUID(), logEpoch: 0, text: "why?", contextId: "capture" }
    const post = { payload, prepareRefs, recipients: () => ["a"] }
    await expect(log.post(post)).rejects.toMatchObject({ code: "unavailable" })
    let released = 0
    await expect(log.post({
      ...post,
      reserve: async () => {
        await log.clear(ROOM)
        return { bind() {}, turn: () => undefined, release() { released++ } }
      },
    })).rejects.toMatchObject({ code: "stale" })
    expect(released).toBe(1)
    expect(await log.messages(ROOM)).toEqual([])
  })

  test("late retries use the original public id and never read the secret twice", async () => {
    const { log, documents } = logFor()
    const payload = { roomId: ROOM, sendId: crypto.randomUUID(), logEpoch: 0, text: "why?", contextId: "capture" }
    const post = { payload, prepareRefs, recipients: () => ["a"] }
    const fresh = await log.post({
      ...post, payload: { ...payload, ticket: "secret_ticket" },
      reserve: async () => ({ bind() {}, turn: () => undefined, release() {} }),
    })
    const retry = await log.post(post)
    expect(retry.fresh).toBe(false)
    expect(retry.message.id).toBe(fresh.message.id)
    expect(JSON.stringify(await documents.list("room-log-segment"))).not.toContain("secret_ticket")
  })

  test("thread replies resolve to the same root and cannot cross rooms or clears", async () => {
    const { log } = logFor()
    const body = { roomId: ROOM, author: "you", parts: [text("one")] }
    const root = await log.append(body)
    const child = await log.append({ ...body, threadRoot: root.id })
    expect((await log.append({ ...body, threadRoot: child.id })).threadRoot).toBe(root.id)
    await expect(log.append({ ...body, roomId: "room_2", threadRoot: root.id })).rejects.toMatchObject({ code: "stale" })
    await log.clear(ROOM)
    await expect(log.append({ ...body, threadRoot: child.id })).rejects.toMatchObject({ code: "stale" })
  })

  test("settles a question across a segment boundary in the reply commit", async () => {
    const { log, documents } = logFor()
    const payload = { roomId: ROOM, sendId: crypto.randomUUID(), logEpoch: 0, text: "x".repeat(270_000) }
    const { message } = await log.post({ payload, prepareRefs, recipients: () => ["duck"] })
    const commits: DocumentEnvelope[][] = []
    documents.subscribe((changes) => commits.push(changes))
    const answerTo = { messageId: message.id, duckId: "duck" }
    const reply = await log.append({ roomId: ROOM, author: "duck", parts: [text("yes")], answerTo })
    expect(commits).toHaveLength(1)
    expect(commits[0]?.filter((change) => change.kind === "room-log-segment")).toHaveLength(2)
    const [question] = await log.messages(ROOM)
    expect(question?.deliveries?.[0]?.replyId).toBe(reply.id)
  })

  test("keeps messages in the order they were appended, and the index counts them", async () => {
    const { log, documents } = logFor()

    const first = await log.append({ roomId: ROOM, author: "you", parts: [text("one")] })
    const second = await log.append({ roomId: ROOM, author: "duck_1", parts: [text("two")] })
    const third = await log.append({ roomId: ROOM, author: "you", parts: [text("three")] })

    const messages = await log.messages(ROOM)
    expect(messages.map((message) => message.id)).toEqual([first.id, second.id, third.id])
    expect(messages.map((message) => message.author)).toEqual(["you", "duck_1", "you"])

    const index = await indexOf(documents, ROOM)
    expect(index.segments).toHaveLength(1)
    expect(index.segments[0]?.count).toBe(3)
    expect(index.segments[0]?.bytes).toBeGreaterThan(0)
  })

  test("keeps every message when several ducks post at the same time", async () => {
    const { log, documents } = logFor()

    const posted = await Promise.all(
      ["duck_1", "duck_2", "duck_3"].map((author) =>
        log.append({ roomId: ROOM, author, parts: [text(`from ${author}`)] }),
      ),
    )

    const messages = await log.messages(ROOM)
    expect(messages.map((message) => message.id)).toEqual(posted.map((message) => message.id))
    expect((await indexOf(documents, ROOM)).segments[0]?.count).toBe(3)
  })

  test("raises every tab's mark in the same commit as a duck's message", async () => {
    const { log, documents, changes } = logFor(["tab_chat", "tab_canvas"])

    await log.append({ roomId: ROOM, author: "duck_1", parts: [text("look")] })

    const chat = await documents.read("unread", unreadDocumentId(ROOM, "tab_chat"))
    const canvas = await documents.read("unread", unreadDocumentId(ROOM, "tab_canvas"))
    expect(chat?.body).toEqual({ roomId: ROOM, tabId: "tab_chat", at: AT })
    expect(canvas?.body).toEqual({ roomId: ROOM, tabId: "tab_canvas", at: AT })

    const unread = changes.filter((change) => change.kind === "unread")
    expect(unread.map((change) => change.id).sort()).toEqual(
      [unreadDocumentId(ROOM, "tab_canvas"), unreadDocumentId(ROOM, "tab_chat")].sort(),
    )
  })

  test("raises no mark for a message you wrote", async () => {
    const { log, changes } = logFor(["tab_chat"])

    await log.append({ roomId: ROOM, author: "you", parts: [text("hi")] })

    expect(changes.filter((change) => change.kind === "unread")).toEqual([])
  })

  test("closes a segment at the message cap and keeps reading across both", async () => {
    const { log, documents } = logFor()

    for (let index = 0; index < SEGMENT_MAX_MESSAGES + 1; index += 1) {
      await log.append({ roomId: ROOM, author: "you", parts: [text(`message ${index}`)] })
    }

    const index = await indexOf(documents, ROOM)
    expect(index.segments.map((segment) => segment.count)).toEqual([SEGMENT_MAX_MESSAGES, 1])

    const messages = await log.messages(ROOM)
    expect(messages).toHaveLength(SEGMENT_MAX_MESSAGES + 1)
    expect(messages[0]?.parts).toEqual([text("message 0")])
    expect(messages.at(-1)?.parts).toEqual([text(`message ${SEGMENT_MAX_MESSAGES}`)])
  })

  test("clears every segment, and the next message starts the log anew", async () => {
    const { log, documents } = logFor()
    for (let index = 0; index < SEGMENT_MAX_MESSAGES + 1; index += 1) {
      await log.append({ roomId: ROOM, author: "you", parts: [text(`message ${index}`)] })
    }

    expect(await log.clear(ROOM)).toEqual([])

    expect(await log.messages(ROOM)).toEqual([])
    expect((await indexOf(documents, ROOM)).segments).toEqual([])

    await log.append({ roomId: ROOM, author: "you", parts: [text("first again")] })
    expect((await log.messages(ROOM)).map((message) => message.parts)).toEqual([
      [text("first again")],
    ])
    expect((await indexOf(documents, ROOM)).segments.map((segment) => segment.index)).toEqual([1])
  })

  test("clearing answers the refs the messages held, from every segment", async () => {
    const { log } = logFor()
    const picture = (at: number) => ({
      kind: "picture" as const, id: `pic_00000000-0000-4000-8000-00000000000${at}.png`,
      name: "shot.png", mediaType: "image/png" as const,
    })
    const append = (...refs: ReturnType<typeof picture>[]) =>
      log.append({ roomId: ROOM, author: "you", parts: [text("look")], refs })
    await append(picture(1), picture(2))
    await Promise.all(Array.from({ length: SEGMENT_MAX_MESSAGES }, () => append()))
    await append(picture(3))

    expect(await log.clear(ROOM)).toEqual([picture(1), picture(2), picture(3)])
    expect(await log.clear(ROOM)).toEqual([])
  })

  test("a post keeps its refs as they were prepared, and a retry prepares nothing", async () => {
    const { log } = logFor()
    const ref = { kind: "file" as const, id: "a.ts" }
    let prepared = 0
    const post = {
      payload: { roomId: ROOM, sendId: crypto.randomUUID(), logEpoch: 0, text: "look", refs: [ref] },
      prepareRefs: async () => { prepared += 1; return [{ ...ref, version: 3 }] },
      recipients: () => [],
    }
    const { message } = await log.post(post)
    expect(message.refs).toEqual([{ ...ref, version: 3 }])
    expect((await log.post(post)).message.id).toBe(message.id)
    expect(prepared).toBe(1)
  })

  test("rewrites a running card's parts in place, without adding a message", async () => {
    const { log, documents } = logFor()

    const card = await log.append({ roomId: ROOM, author: "system", parts: [text("reading…")] })
    const settled = await log.update({
      roomId: ROOM,
      messageId: card.id,
      parts: [text("done: +2 −1")],
    })

    expect(settled?.id).toBe(card.id)
    const messages = await log.messages(ROOM)
    expect(messages).toHaveLength(1)
    expect(messages[0]?.parts).toEqual([text("done: +2 −1")])
    expect((await indexOf(documents, ROOM)).segments[0]?.count).toBe(1)
  })

  test("reports a card that is no longer in the log instead of writing a new message", async () => {
    const { log } = logFor()

    const updated = await log.update({ roomId: ROOM, messageId: "gone", parts: [text("x")] })

    expect(updated).toBeUndefined()
    expect(await log.messages(ROOM)).toEqual([])
  })

  test("a dropped card leaves the log, so the room never keeps a placeholder it cannot settle (§4 step 6)", async () => {
    const { log, documents } = logFor()

    const card = await log.append({ roomId: ROOM, author: "system", parts: [text("reading…")] })
    const kept = await log.append({ roomId: ROOM, author: "system", parts: [text("a real card")] })

    expect(await log.remove({ roomId: ROOM, messageId: card.id })).toBe(true)
    expect(await log.remove({ roomId: ROOM, messageId: card.id })).toBe(false)

    expect((await log.messages(ROOM)).map((message) => message.id)).toEqual([kept.id])
    expect((await indexOf(documents, ROOM)).segments[0]?.count).toBe(1)
  })

  test("a card posted after a line moves the time and keeps the line (§6)", async () => {
    const { log, documents } = logFor()

    const said = await log.append({
      roomId: ROOM,
      author: "you",
      parts: [text("the line")],
      at: AT,
    })
    await log.append({ roomId: ROOM, author: "system", parts: [text("reading…")], at: AT + 1 })

    expect((await indexOf(documents, ROOM)).last).toEqual({
      at: AT + 1,
      preview: "the line",
      messageId: said.id,
    })
  })

  test("editing the message the line came from rewrites the line, even with a card after it (§6)", async () => {
    const { log, documents } = logFor()

    const said = await log.append({ roomId: ROOM, author: "you", parts: [text("before")], at: AT })
    await log.append({ roomId: ROOM, author: "system", parts: [text("reading…")], at: AT + 1 })

    await log.update({ roomId: ROOM, messageId: said.id, parts: [text("after")] })

    expect((await indexOf(documents, ROOM)).last).toEqual({
      at: AT + 1,
      preview: "after",
      messageId: said.id,
    })
  })

  test("editing any other message leaves the line as it is (§6)", async () => {
    const { log, documents } = logFor()

    const older = await log.append({ roomId: ROOM, author: "you", parts: [text("older")], at: AT })
    const newer = await log.append({
      roomId: ROOM,
      author: "you",
      parts: [text("newer")],
      at: AT + 1,
    })

    await log.update({ roomId: ROOM, messageId: older.id, parts: [text("rewritten")] })

    expect((await indexOf(documents, ROOM)).last).toEqual({
      at: AT + 1,
      preview: "newer",
      messageId: newer.id,
    })
  })

  test("removing the newest message puts the line back on the one before it (§6)", async () => {
    const { log, documents } = logFor()

    const first = await log.append({ roomId: ROOM, author: "you", parts: [text("first")], at: AT })
    const second = await log.append({
      roomId: ROOM,
      author: "you",
      parts: [text("second")],
      at: AT + 1,
    })

    expect(await log.remove({ roomId: ROOM, messageId: second.id })).toBe(true)

    expect((await indexOf(documents, ROOM)).last).toEqual({
      at: AT,
      preview: "first",
      messageId: first.id,
    })
  })

  test("removing a room's only message leaves it with no line (§6)", async () => {
    const { log, documents } = logFor()

    const only = await log.append({ roomId: ROOM, author: "you", parts: [text("only")], at: AT })

    expect(await log.remove({ roomId: ROOM, messageId: only.id })).toBe(true)

    expect((await indexOf(documents, ROOM)).last).toBeUndefined()
  })

  test("a streamed update to a running card reads no segment but the one it edits (§6)", async () => {
    const engine = scriptedEngine()
    const store = openDocumentStore({ engine })
    /** Every document the log asked for, so the test can say what one call cost. */
    const reads: string[] = []
    const documents: DocumentStore = {
      ...store,
      read: async (kind, id) => {
        reads.push(`${kind}/${id}`)
        return store.read(kind, id)
      },
    }
    const log = openRoomLog({ documents, now: () => AT, markIds: async () => [] })

    // A room of cards only, long enough to close its first segment: what a watcher's room is.
    let card: Message | undefined
    for (let index = 0; index < SEGMENT_MAX_MESSAGES + 1; index += 1) {
      card = await log.append({ roomId: ROOM, author: "system", parts: [text(`step ${index}`)] })
    }
    reads.length = 0

    await log.update({ roomId: ROOM, messageId: (card as Message).id, parts: [text("done")] })

    const segments = reads.filter((read) => read.startsWith("room-log-segment/"))
    expect(segments).toEqual([`room-log-segment/${ROOM}:2`])
  })
})

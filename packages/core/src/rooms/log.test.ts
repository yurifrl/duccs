import {
  SEGMENT_MAX_MESSAGES,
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

/** The room's index as stored: what the sidebar reads, which the log itself does not expose (§11, §12). */
async function indexOf(documents: DocumentStore, roomId: string): Promise<RoomLogIndex> {
  const stored = await documents.read("room-log-index", roomId)
  return stored?.body as RoomLogIndex
}

function logFor(tabIds: readonly string[] = []): {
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
    tabIds: async () => tabIds,
  })
  return { log, documents, changes }
}

describe("room log", () => {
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

    await log.clear(ROOM)

    expect(await log.messages(ROOM)).toEqual([])
    expect((await indexOf(documents, ROOM)).segments).toEqual([])

    await log.append({ roomId: ROOM, author: "you", parts: [text("first again")] })
    expect((await log.messages(ROOM)).map((message) => message.parts)).toEqual([
      [text("first again")],
    ])
    expect((await indexOf(documents, ROOM)).segments.map((segment) => segment.index)).toEqual([1])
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
    const log = openRoomLog({ documents, now: () => AT, tabIds: async () => [] })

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

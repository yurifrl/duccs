import { SEGMENT_MAX_MESSAGES, type DocumentEnvelope, type MessagePart } from "@duck/contracts"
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
})

import { describe, expect, spyOn, test } from "bun:test"
import { CHAT_MARK, type DocumentEnvelope, type Message, roomLine } from "@duck/contracts"

import {
  applyPatch,
  applySnapshot,
  ducks,
  EMPTY_STORE,
  findRoom,
  isUnread,
  keyOf,
  messagesOfRoom,
  roomListings,
  rooms,
  unreadOfRoom,
} from "@duck/client"

const room = (version: number, name: string): DocumentEnvelope => ({
  kind: "room",
  id: "one-pass",
  version,
  body: { id: "one-pass", name, duckIds: ["duck"], fanOutPerSave: 2 },
})

const duckSpec: DocumentEnvelope = {
  kind: "duck-spec",
  id: "duck",
  version: 1,
  body: {
    id: "duck",
    name: "duck",
    title: "reads the code and answers",
    description: "the one you talk to",
    color: "duck",
    origin: "custom",
    instructions: "answer plainly",
    blind: false,
    skills: [],
    capabilities: [],
    caresAbout: [],
    routines: [],
    tabs: { names: {} },
    limits: {
      maxTurns: 6,
      duckCallDepth: 1,
      turnTimeoutMs: 120_000,
      budgetUsd: 0.5,
      compaction: { reserveTokens: 16_000, keepRecentTokens: 8_000 },
    },
  },
}

/** A snapshot payload: the documents under test, and nothing invented beside them. */
const snap = (...documents: DocumentEnvelope[]) => ({ documents })
describe("store", () => {
  test("keyOf names a document by kind and id", () => {
    expect(keyOf("room", "one-pass")).toBe("room/one-pass")
  })

  test("a snapshot replaces everything held", () => {
    const first = applySnapshot(snap(room(1, "one-pass")))
    const second = applySnapshot(snap(room(3, "walk it once")))

    expect(first.documents.size).toBe(1)
    expect(rooms(second)[0]?.name).toBe("walk it once")
  })

  test("a patch merges into what is held", () => {
    const store = applyPatch(applySnapshot(snap(room(1, "one-pass"))), [duckSpec])

    expect(store.documents.size).toBe(2)
    expect(rooms(store)).toHaveLength(1)
    expect(ducks(store)).toHaveLength(1)
  })

  test("a change older than the held version is dropped", () => {
    const store = applyPatch(applySnapshot(snap(room(2, "kept"))), [room(1, "stale")])

    expect(rooms(store)[0]?.name).toBe("kept")
  })

  test("a body that is not a room never reaches a component", () => {
    const store = applySnapshot(snap({ kind: "room", id: "broken", version: 1, body: { id: "x" } }))

    expect(rooms(store)).toHaveLength(0)
    expect(findRoom(store, "broken")).toBeUndefined()
  })

  test("the empty store holds nothing and finds nothing", () => {
    expect(EMPTY_STORE.documents.size).toBe(0)
    expect(findRoom(EMPTY_STORE, "one-pass")).toBeUndefined()
    expect(findRoom(EMPTY_STORE, undefined)).toBeUndefined()
  })

  test("a room's messages follow the segment order its index names", () => {
    const segment = (roomId: string, index: number, text: string): DocumentEnvelope => ({
      kind: "room-log-segment",
      id: `${roomId}:${index}`,
      version: 1,
      body: {
        roomId,
        index,
        messages: [
          {
            id: `msg_${index}`,
            roomId,
            author: "duck",
            at: index,
            parts: [{ type: "text", text }],
          },
        ],
      },
    })
    const store = applySnapshot(
      snap(
        {
          kind: "room-log-index",
          id: "one-pass",
          version: 1,
          body: {
            roomId: "one-pass",
            segments: [
              { index: 2, count: 1, bytes: 100 },
              { index: 1, count: 1, bytes: 100 },
            ],
          },
        },
        segment("one-pass", 1, "written first"),
        segment("one-pass", 2, "written second"),
      ),
    )

    const texts = messagesOfRoom(store, "one-pass").map((message) =>
      message.parts.flatMap((part) => ("text" in part ? [part.text] : [])),
    )
    expect(texts).toEqual([["written second"], ["written first"]])
  })

  test("an unread mark lands on its tab, not on the room as a whole", () => {
    const store = applySnapshot(
      snap(room(1, "one-pass"), {
        kind: "unread",
        id: "unread/one-pass/one-pass-files",
        version: 1,
        body: { roomId: "one-pass", tabId: "one-pass-files", at: 5 },
      }),
    )

    expect([...unreadOfRoom(store, "one-pass").keys()]).toEqual(["one-pass-files"])
    expect(unreadOfRoom(store, "other").size).toBe(0)
  })

  test("one body nobody can read leaves the readable rows beside it alone", () => {
    const store = applySnapshot(
      snap(room(1, "one-pass"), { kind: "room", id: "broken", version: 1, body: { id: "x" } }),
    )

    // Whatever the store does with a body it cannot use — drop it, keep it, tell
    // someone — the documents beside it stay readable and in their order.
    expect(rooms(store).map((entry) => entry.name)).toEqual(["one-pass"])
    expect(findRoom(store, "one-pass")?.name).toBe("one-pass")
  })

  test("a body nobody can read is named in the log, so the gap is not silent", () => {
    const store = applySnapshot(
      snap(room(1, "one-pass"), { kind: "room", id: "broken", version: 1, body: { id: "x" } }),
    )

    // The row is left off the screen, so the log is the only place that can say why: the kind
    // and the id are what a reader needs to find the document that sent it (§11).
    const warned = spyOn(console, "warn")
    try {
      expect(rooms(store)).toHaveLength(1)
      const said = warned.mock.calls.map((call) => call.join(" ")).join("\n")
      expect(said).toContain("room")
      expect(said).toContain("broken")
    } finally {
      warned.mockRestore()
    }
  })

  test("a body nobody can read is named once per version, not once per read", () => {
    const store = applySnapshot(
      snap(room(1, "one-pass"), { kind: "room", id: "broken", version: 1, body: { id: "x" } }),
    )

    // A selector runs on every render, and the roster reads the same documents once per duck, so
    // the log has to say a version was dropped once — not once per read (§11).
    const warned = spyOn(console, "warn")
    try {
      for (let read = 0; read < 12; read++) expect(rooms(store)).toHaveLength(1)
      expect(warned).toHaveBeenCalledTimes(1)

      // A new version is a new arrival, so the log names it too.
      const newer = applyPatch(store, [
        { kind: "room", id: "broken", version: 2, body: { id: "x" } },
      ])
      expect(rooms(newer)).toHaveLength(1)
      expect(warned).toHaveBeenCalledTimes(2)
    } finally {
      warned.mockRestore()
    }
  })

  test("a body nobody can read is named with the version that was refused", () => {
    const store = applySnapshot(
      snap(room(1, "one-pass"), { kind: "room", id: "broken", version: 1, body: { id: "x" } }),
    )

    // Two refusals of one document differ only by version, so the version is what tells the
    // second line from the first when both say the same kind and id (§11).
    const warned = spyOn(console, "warn")
    try {
      expect(rooms(store)).toHaveLength(1)
      const newer = applyPatch(store, [
        { kind: "room", id: "broken", version: 2, body: { id: "x" } },
      ])
      expect(rooms(newer)).toHaveLength(1)

      const said = warned.mock.calls.map((call) => call.join(" "))
      expect(said).toHaveLength(2)
      expect(said[0]).toContain("broken@1")
      expect(said[1]).toContain("broken@2")
    } finally {
      warned.mockRestore()
    }
  })

  test("the sidebar's count, line and dot come from the room's index, not its messages (§4, §6, §11)", () => {
    // A room nobody has open: its segments never arrive, so the three values the sidebar paints
    // are the index's alone — the headers' counts, the summary's line, and its newest time.
    const quiet = applySnapshot(
      snap(
        {
          kind: "room-log-index",
          id: "quiet",
          version: 1,
          body: {
            roomId: "quiet",
            segments: [{ index: 1, count: 3, bytes: 400 }],
            last: { at: 7, preview: "the line it ends on" },
          },
        },
        {
          kind: "unread",
          id: "quiet:quiet-chat",
          version: 1,
          body: { roomId: "quiet", tabId: "quiet-chat", at: 5 },
        },
      ),
    )

    expect(roomListings(quiet).get("quiet")).toEqual({
      count: 3,
      preview: "the line it ends on",
      unread: true,
    })

    // The room's mark has caught up with its newest message, so the dot goes out.
    const read = applyPatch(quiet, [
      {
        kind: "unread",
        id: "quiet:quiet-chat",
        version: 2,
        body: { roomId: "quiet", tabId: "quiet-chat", at: 8 },
      },
    ])
    expect(roomListings(read).get("quiet")?.unread).toBe(false)
  })

  test("the chat's own mark lights a room that has no tabs, and one never marked stays dark (§4)", () => {
    const index = (roomId: string): DocumentEnvelope => ({
      kind: "room-log-index",
      id: roomId,
      version: 1,
      body: { roomId, segments: [{ index: 1, count: 1, bytes: 100 }], last: { at: 7, preview: "hello" } },
    })
    const chatMark = (version: number, at: number): DocumentEnvelope => ({
      kind: "unread",
      id: `bare:${CHAT_MARK}`,
      version,
      body: { roomId: "bare", tabId: CHAT_MARK, at },
    })
    const store = applySnapshot(snap(index("bare"), index("older"), chatMark(1, 7)))

    expect(roomListings(store).get("bare")?.unread).toBe(true)
    // A room stored before the chat had a mark holds none until a duck posts there again.
    expect(roomListings(store).get("older")?.unread).toBe(false)
    expect(roomListings(applyPatch(store, [chatMark(2, 8)])).get("bare")?.unread).toBe(false)
  })

  test("a room with no messages has a count of none and no line to show (§6)", () => {
    const store = applySnapshot(
      snap({
        kind: "room-log-index",
        id: "empty",
        version: 1,
        body: { roomId: "empty", segments: [] },
      }),
    )

    expect(roomListings(store).get("empty")).toEqual({ count: 0, unread: false })
    expect(roomListings(store).get("never-written")).toBeUndefined()
  })

  test("a room whose messages are at hand reads the same as its index does (§6, §12)", () => {
    const message = (at: number, author: string, parts: Message["parts"]): Message => ({
      id: `msg_${at}`,
      roomId: "busy",
      author,
      at,
      parts,
    })
    const messages = [
      message(4, "you", [{ type: "text", text: "written first" }]),
      message(5, "duck", [{ type: "data-source", data: { domain: "db", url: "u", quote: "q" } }]),
      message(6, "system", [{ type: "text", text: "a running card" }]),
    ]
    const store = applySnapshot(
      snap(
        {
          kind: "room-log-index",
          id: "busy",
          version: 1,
          body: {
            roomId: "busy",
            segments: [{ index: 1, count: messages.length, bytes: 500 }],
            last: { at: 6, preview: "source" },
          },
        },
        {
          kind: "room-log-segment",
          id: "busy:1",
          version: 1,
          body: { roomId: "busy", index: 1, messages },
        },
        {
          kind: "unread",
          id: "busy:busy-chat",
          version: 1,
          body: { roomId: "busy", tabId: "busy-chat", at: 4 },
        },
      ),
    )

    const held = messagesOfRoom(store, "busy")
    const shown = [...held].reverse().find((entry) => entry.author !== "system")
    const marks = [...unreadOfRoom(store, "busy").values()]

    // What the messages say is what the index says: the same count, the same line for the
    // newest message a person or duck wrote, the same verdict on the dot.
    expect(roomListings(store).get("busy")).toEqual({
      count: held.length,
      preview: shown === undefined ? undefined : roomLine(shown),
      unread: marks.some((mark) => isUnread(mark, held.at(-1)?.at)),
    })
  })
})

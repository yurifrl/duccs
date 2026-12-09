import { describe, expect, test } from "bun:test"

import { MAX_ROOM_LINE_CHARS } from "../src/limits"
import {
  type Message,
  type MessagePart,
  MessagePartSchema,
  MessageSchema,
  roomLast,
  roomLine,
} from "../src/message"

describe("MessagePart", () => {
  test("accepts text", () => {
    expect(MessagePartSchema.parse({ type: "text", text: "hi" })).toEqual({
      type: "text",
      text: "hi",
    })
  })

  test("accepts an open tool part", () => {
    const part: MessagePart = { type: "tool-bash", state: "done", output: "ok" }
    expect(MessagePartSchema.parse(part)).toEqual(part)
  })

  test("accepts a nested hidden block", () => {
    const part: MessagePart = {
      type: "data-hidden",
      data: {
        title: "reading",
        wraps: [{ type: "data-code", data: { lines: ["x"] } }],
      },
    }
    expect(MessagePartSchema.parse(part)).toEqual(part)
  })

  test("rejects an unknown part type", () => {
    expect(() => MessagePartSchema.parse({ type: "nope" })).toThrow()
  })
})

describe("Message", () => {
  test("accepts a duck author and a thread root", () => {
    const message: Message = {
      id: "m1",
      roomId: "r1",
      author: "duck-1",
      at: 1,
      parts: [{ type: "text", text: "hello" }],
      threadRoot: "m0",
      refs: [{ kind: "file", id: "src/a.ts" }],
    }
    expect(MessageSchema.parse(message)).toEqual(message)
  })

  test("rejects a message with no parts", () => {
    expect(() => MessageSchema.parse({ id: "m1", roomId: "r1", author: "you", at: 1 })).toThrow()
  })
})

describe("roomLine", () => {
  const lineOf = (parts: MessagePart[]): string =>
    roomLine({ id: "m1", roomId: "r1", author: "you", at: 1, parts })

  test("a message's text is its line, trimmed (§6)", () => {
    expect(lineOf([{ type: "text", text: "  the files changed  " }])).toBe("the files changed")
  })

  test("with no text, its first data part stands in by its type name (§6)", () => {
    expect(
      lineOf([
        {
          type: "data-source",
          data: { domain: "example.com", url: "https://example.com/a", quote: "the quote" },
        },
      ]),
    ).toBe("source")
    expect(lineOf([{ type: "data-hidden", data: { title: "reading", wraps: [] } }])).toBe("hidden")
  })

  test("with neither, the line says there is nothing to show (§6)", () => {
    expect(lineOf([{ type: "tool-bash", state: "done", output: "ok" }])).toBe("—")
  })

  test("a line too long for every connection's index is cut, and says so (§6, §11)", () => {
    const line = lineOf([{ type: "text", text: "x".repeat(MAX_ROOM_LINE_CHARS + 40) }])
    expect(line).toHaveLength(MAX_ROOM_LINE_CHARS)
    expect(line.endsWith("…")).toBe(true)
    expect(line.slice(0, -1)).toBe("x".repeat(MAX_ROOM_LINE_CHARS - 1))
  })

  test("a cut never splits a character in two, even where the pair straddles it (§6, §11)", () => {
    // The cut lands inside the pair: 118 letters put the emoji on the 119th and 120th positions.
    const straddling = lineOf([
      { type: "text", text: `${"x".repeat(MAX_ROOM_LINE_CHARS - 2)}🚀${"y".repeat(40)}` },
    ])
    expect(straddling).toBe(`${"x".repeat(MAX_ROOM_LINE_CHARS - 2)}…`)

    // A line of nothing but pairs: the cut still lands between characters, not inside one.
    const emoji = lineOf([{ type: "text", text: "🚀".repeat(80) }])
    expect(emoji).toBe(`${"🚀".repeat(59)}…`)
  })
})

describe("roomLast", () => {
  const message = (at: number, author: string, text: string): Message => ({
    id: `m${at}`,
    roomId: "r1",
    author,
    at,
    parts: [{ type: "text", text }],
  })

  test("a room with no message has no last line (§6, §12)", () => {
    expect(roomLast([])).toBeUndefined()
  })

  test("the time is the newest message's, and the line the newest one a person or duck wrote (§6)", () => {
    expect(roomLast([message(1, "you", "the first")])).toEqual({
      at: 1,
      preview: "the first",
      messageId: "m1",
    })
    expect(roomLast([message(1, "you", "the first"), message(2, "system", "reading…")])).toEqual({
      at: 2,
      preview: "the first",
      messageId: "m1",
    })
  })

  test("a room holding only cards has a time to compare marks with and no line (§4, §6)", () => {
    expect(roomLast([message(3, "system", "reading…")])).toEqual({ at: 3 })
  })
})

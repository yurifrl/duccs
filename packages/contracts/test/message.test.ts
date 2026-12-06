import { describe, expect, test } from "bun:test"

import { type Message, type MessagePart, MessagePartSchema, MessageSchema } from "../src/message"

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

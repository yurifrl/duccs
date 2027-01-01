import { describe, expect, test } from "bun:test"

import { MAX_MESSAGE_PICTURES, MAX_PICTURE_BYTES, MAX_ROOM_LINE_CHARS } from "../src/limits"
import {
  type Message,
  type MessagePart,
  MessagePartSchema,
  messageDigest,
  MessageRefSchema,
  MessageSchema,
  roomLast,
  roomLine,
} from "../src/message"
import { operations } from "../src/operation"
import { PICTURE_TYPES, pictureType } from "../src/picture"

const pictureRef = (extension = "png") =>
  ({ kind: "picture" as const, id: `pic_${crypto.randomUUID()}.${extension}`, name: "screen shot.png" })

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
  test("review events carry normalized fingerprints and a valid thread shape", () => {
    const anchor = {
      roomId: "r", workspaceId: "w", fileId: "f", inputId: "i", path: "lib/a.ts",
      revision: "a".repeat(64), from: 1, to: 3, selectionLength: 2, selectionDigest: "b".repeat(64),
      leftLength: 1, leftDigest: "c".repeat(64), rightLength: 0, rightDigest: "d".repeat(64),
    }
    const message = { roomId: "r", id: "root", author: "you", parts: [], at: 1 }
    const common = { actionKey: crypto.randomUUID(), logEpoch: 1, revision: 0 } as const
    const start = { ...message, review: { ...common, kind: "start" as const, anchor } }
    expect(MessageSchema.parse(start)).toEqual(start)
    expect(MessageSchema.safeParse({ ...start, threadRoot: "invalid" }).success).toBe(false)
    for (const partial of [{ path: "../x" }, { path: "/absolute" }, { path: "C:\\unsafe" }, { from: 3 },
      { to: 2 }, { leftLength: 2 }, { rightLength: 33 }, { revision: "unverified" }, { source: "leak" }]) {
      expect(MessageSchema.safeParse({
        ...start, review: { ...start.review, anchor: { ...anchor, ...partial } },
      }).success).toBe(false)
    }
    for (const kind of ["reply", "resolve", "reopen", "reattach"] as const) {
      const review = kind === "reattach" ? { ...common, kind, revision: 1, anchor } : { ...common, kind, revision: 1 }
      const action = { ...message, id: "action", threadRoot: "root", review }
      expect(MessageSchema.parse(action)).toEqual(action)
      expect(MessageSchema.safeParse({ ...message, review }).success).toBe(false)
    }
  })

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

  test("refs stored before pictures still parse", () => {
    const message: Message = {
      id: "m1", roomId: "r1", author: "you", at: 1, parts: [],
      refs: [{ kind: "file", id: "src/a.ts", version: 3 }, { kind: "file", id: "b" }, { kind: "duck", id: "d" },
        { kind: "surface", id: "s" }],
    }
    expect(MessageSchema.parse(message)).toEqual(message)
  })

  test("a stored picture ref carries its media type", () => {
    const message = { id: "m1", roomId: "r1", author: "you", at: 1, parts: [] }
    const stored = { ...pictureRef(), mediaType: "image/png" as const }
    expect(MessageSchema.parse({ ...message, refs: [stored] }).refs).toEqual([stored])
    expect(MessageSchema.safeParse({ ...message, refs: [pictureRef()] }).success).toBe(false)
  })

  test("rejects a message with no parts", () => {
    expect(() => MessageSchema.parse({ id: "m1", roomId: "r1", author: "you", at: 1 })).toThrow()
  })
})

describe("picture refs", () => {
  test("a posted ref keeps its name and loses a media type the client set", () => {
    const ref = pictureRef()
    expect(MessageRefSchema.parse({ ...ref, mediaType: "image/svg+xml" })).toEqual(ref)
    expect(MessageRefSchema.parse({ ...ref, name: "  a.png " })).toEqual({ ...ref, name: "a.png" })
  })

  test("a name that is empty, too long, or holds a separator or control character is refused", () => {
    for (const name of ["", "  ", "a/b.png", "a\\b.png", "a\nb.png", "a\0.png", "x".repeat(256)]) {
      expect(MessageRefSchema.safeParse({ ...pictureRef(), name }).success).toBe(false)
    }
  })

  test("an id names one of the four types, and nothing else is an id", () => {
    for (const [extension, mediaType] of Object.entries(PICTURE_TYPES)) {
      expect(pictureType(pictureRef(extension).id)).toBe(mediaType)
    }
    const { id } = pictureRef()
    for (const bad of ["pic_1.png", `../${id}`, `${id}\n`, `${id}/x`, id.replace(".png", ".svg"), id.slice(4),
      id.replace(".png", ""), id.replace("pic_", "pic_A")]) {
      expect(MessageRefSchema.safeParse({ ...pictureRef(), id: bad }).success).toBe(false)
      expect(() => pictureType(bad)).toThrow()
    }
  })

  test("a retry with a different picture has a different digest", async () => {
    const ref = pictureRef()
    const digest = await messageDigest({ text: "", refs: [ref] })
    expect(await messageDigest({ text: "", refs: [{ ...ref }] })).toBe(digest)
    expect(await messageDigest({ text: "", refs: [pictureRef()] })).not.toBe(digest)
  })

  test("every client may post a picture ref, up to the message's limit", () => {
    const { input, inputBySurface } = operations["message.post"]
    const post = (count: number) => ({
      roomId: "r1", text: "", sendId: crypto.randomUUID(), logEpoch: 0,
      refs: [{ kind: "duck", id: "d" }, ...Array.from({ length: count }, () => pictureRef())],
    })
    for (const schema of [input, inputBySurface.tui]) {
      expect(schema.safeParse(post(MAX_MESSAGE_PICTURES)).success).toBe(true)
      expect(schema.safeParse(post(MAX_MESSAGE_PICTURES + 1)).success).toBe(false)
    }
  })
})

describe("picture operations", () => {
  test("only the web client has them, and neither waits its turn", () => {
    for (const id of ["picture.add", "picture.read"] as const) {
      expect(operations[id]).toMatchObject({ expose: ["web"], execution: "parallel" })
    }
  })

  test("an upload takes a picture at the size limit and refuses a larger one or other text", () => {
    const { input } = operations["picture.add"]
    const upload = (bytes: number) => ({ roomId: "r1", data: Buffer.alloc(bytes).toString("base64") })
    expect(input.safeParse(upload(MAX_PICTURE_BYTES)).success).toBe(true)
    expect(input.safeParse(upload(MAX_PICTURE_BYTES + 1)).success).toBe(false)
    expect(input.safeParse({ roomId: "r1", data: "" }).success).toBe(false)
    expect(input.safeParse({ roomId: "r1", data: "not base64!" }).success).toBe(false)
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

  test("with no text and no block, the line counts the pictures", () => {
    const line = (count: number, parts: MessagePart[] = []) => roomLine({
      id: "m1", roomId: "r1", author: "you", at: 1, parts,
      refs: Array.from({ length: count }, () => ({ ...pictureRef(), mediaType: "image/png" as const })),
    })
    expect(line(1)).toBe("picture")
    expect(line(3, [{ type: "text", text: "" }])).toBe("3 pictures")
    expect(line(1, [{ type: "text", text: "look" }])).toBe("look")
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

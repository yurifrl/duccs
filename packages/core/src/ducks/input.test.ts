import { type ChangeRecord, type DuckSpec, MAX_WATCHED_INPUT_BYTES, type StoredMessageRef, type WakeEvent, type WatchList } from "@duck/contracts"
import { describe, expect, test } from "bun:test"

import { duckSpec } from "../testing"
import { changeInput, turnInput, turnPictures } from "./input"

const PATH = "src/main.go"
const DIFF = ["@@ -1,3 +1,4 @@", " ctx", "+added", "-gone", " ctx"].join("\n")

const CHANGE: ChangeRecord = {
  id: "change_1",
  roomId: "room_1",
  path: PATH,
  at: 10,
  hash: "abc",
  diff: DIFF,
}

const WATCH: WatchList = { roomId: "room_1", paths: ["src/**"] }

const FILE_EVENT: WakeEvent = {
  kind: "file",
  id: "event_1",
  roomId: "room_1",
  change: CHANGE,
}

const MESSAGE_EVENT: WakeEvent = {
  kind: "message",
  id: "event_2",
  roomId: "room_1",
  message: {
    id: "message_1",
    roomId: "room_1",
    author: "you",
    at: 11,
    parts: [{ type: "text", text: "@Loop Duck why" }],
  },
}

function messageEvent(text: string, refs?: StoredMessageRef[]): WakeEvent {
  return {
    kind: "message",
    id: "event_3",
    roomId: "room_1",
    message: { id: "message_2", roomId: "room_1", author: "you", at: 12, parts: [{ type: "text", text }], refs },
  }
}

function spec(overrides: Partial<DuckSpec> = {}): DuckSpec {
  return duckSpec({ id: "loop", name: "Loop Duck", ...overrides })
}

describe("the input a turn carries", () => {
  test("a pinned source replaces the saved copy without hiding other allowed files", () => {
    const input = turnInput(spec(), MESSAGE_EVENT, {
      files: [{ path: PATH, content: "obsolete" }, { path: "other.c", content: "allowed" }],
      publicInput: "updated question",
      omitPath: PATH,
    })
    expect(input).toContain("updated question")
    expect(input).toContain("allowed")
    expect(input).not.toContain("obsolete")
  })

  test("a blind duck a message is addressed to hears those words and nothing of the room", () => {
    const input = turnInput(spec({ blind: true }), messageEvent("why"), {
      addressed: true,
      files: [{ path: PATH, content: "package main\n" }],
    })

    expect(input).toBe("why")
  })

  test("a blind duck a message is not addressed to hears that something matched, and nothing else", () => {
    const blind = spec({ blind: true })
    const message = turnInput(blind, messageEvent("why"))
    const file = turnInput(blind, FILE_EVENT, {
      watch: WATCH,
      change: { change: CHANGE, content: "package main\n" },
    })

    expect(message).not.toContain("why")
    expect(file).not.toContain(PATH)
    expect(file).not.toContain("package main")
    expect(message).toBe(file)
  })

  test("a duck that is not blind hears what was said", () => {
    expect(turnInput(spec(), MESSAGE_EVENT)).toBe("@Loop Duck why")
  })

  test("a message carries the files the room watches, whole, and names the ones it has no text for", () => {
    const input = turnInput(spec(), messageEvent("where do i declare the vec?"), {
      files: [{ path: "/p/main.rs", content: "fn main() {}" }, { path: "/p/big.bin" }],
    })

    expect(input.startsWith("where do i declare the vec?")).toBe(true)
    expect(input).toContain("/p/main.rs:\n```rust\nfn main() {}\n```")
    expect(input).toContain("- /p/big.bin")
    expect(input).not.toContain("/p/big.bin:\n")
  })

  test("a message in a room that watches nothing is the message alone", () => {
    expect(turnInput(spec(), messageEvent("hello"), { files: [] })).toBe("hello")
  })

  test("watched files past the room's share are named, not shown", () => {
    const big = "x".repeat(MAX_WATCHED_INPUT_BYTES)
    const input = turnInput(spec(), messageEvent("hi"), {
      files: [{ path: "/p/a.rs", content: big }, { path: "/p/b.rs", content: "fn b() {}" }],
    })

    expect(input).toContain("/p/a.rs:\n")
    expect(input).toContain("- /p/b.rs")
  })

  test("a save carries the path, the stat, the diff and the current text", () => {
    const input = turnInput(spec(), FILE_EVENT, {
      watch: WATCH,
      change: { change: CHANGE, content: "package main\n\nfunc main() {}\n" },
    })

    expect(input).toContain(PATH)
    expect(input).toContain("+1 −1")
    expect(input).toContain("+added")
    expect(input).toContain("package main")
    expect(input).toContain(WATCH.paths[0]!)
  })

  test("a save with no text kept says so, and still carries the diff", () => {
    const input = changeInput({ change: CHANGE }, WATCH)

    expect(input).toContain("read it with your tools")
    expect(input).toContain("@@ -1,3 +1,4 @@")
  })

  test("a deletion and a change too large each say which they were", () => {
    expect(changeInput({ change: { ...CHANGE, deleted: true, diff: undefined } }, WATCH)).toContain(
      "deleted",
    )
    expect(
      changeInput({ change: { ...CHANGE, tooLarge: true, diff: undefined } }, WATCH),
    ).toContain("too large")
  })
})

describe("the pictures a turn shows", () => {
  const picture = {
    kind: "picture" as const, id: "pic_00000000-0000-4000-8000-000000000001.png",
    name: "login screen.png", mediaType: "image/png" as const,
  }
  const event = messageEvent("why?", [{ kind: "duck", id: "loop" }, picture])
  const blind = spec({ blind: true })

  test("are those of a message the duck gets first-hand", () => {
    expect(turnPictures(spec(), event)).toEqual([picture])
    expect(turnPictures(spec(), event, { secondhand: true })).toEqual([])
    expect(turnPictures(spec(), messageEvent("why?"))).toEqual([])
    expect(turnPictures(spec(), FILE_EVENT)).toEqual([])
  })

  test("reach a blind duck only with a message addressed to it", () => {
    expect(turnPictures(blind, event, { addressed: true })).toEqual([picture])
    expect(turnPictures(blind, event)).toEqual([])
    expect(turnInput(blind, event)).not.toContain("login screen")
  })

  test("are named in the text, whoever is shown them, and a message of pictures alone is their names", () => {
    expect(turnInput(spec(), event)).toBe("why?\n[picture: login screen.png]")
    expect(turnInput(spec(), messageEvent("", [picture]))).toBe("[picture: login screen.png]")
  })
})

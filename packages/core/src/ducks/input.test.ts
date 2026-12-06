import type { ChangeRecord, DuckSpec, WakeEvent, WatchList } from "@duck/contracts"
import { describe, expect, test } from "bun:test"

import { duckSpec } from "../testing"
import { changeInput, turnInput } from "./input"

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

function spec(overrides: Partial<DuckSpec> = {}): DuckSpec {
  return duckSpec({ id: "loop", name: "Loop Duck", ...overrides })
}

describe("the input a turn carries", () => {
  test("a blind duck hears that something matched, and nothing else", () => {
    const blind = spec({ blind: true })
    const message = turnInput(blind, MESSAGE_EVENT)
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

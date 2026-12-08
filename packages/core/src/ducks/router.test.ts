import {
  MAX_WAKES_PER_CAUSALITY,
  MAX_WAKE_DEPTH,
  type ChangeRecord,
  type Message,
  type Room,
} from "@duck/contracts"
import { describe, expect, test } from "bun:test"

import { duckSpec } from "../testing"
import { createTurnQueue } from "./queue"
import { matches, routeEvent, routeWakes } from "./router"

const ROOM: Room = { id: "room_1", name: "Hall", duckIds: [], fanOutPerSave: 4 }
const WATCH = { roomId: "room_1", paths: ["src/**"] }

function message(author: string, text: string): Message {
  return { id: `msg_${author}`, roomId: ROOM.id, author, at: 1, parts: [{ type: "text", text }] }
}

function change(path: string): ChangeRecord {
  return { id: "change_1", roomId: ROOM.id, path, at: 1, hash: "abc" }
}

describe("routing an event", () => {
  test("a message reaches every duck that sees the channel, named or not", () => {
    const specs = [
      duckSpec({ id: "quack", name: "quack" }),
      duckSpec({ id: "splash", name: "splash" }),
    ]

    const wakes = routeEvent({
      event: { kind: "message", id: "e1", roomId: ROOM.id, message: message("you", "@splash look") },
      room: ROOM,
      specs,
    })

    expect(wakes).toEqual([
      { duckId: "quack", why: "it reads every message in the channel" },
      { duckId: "splash", why: "the message names @splash" },
    ])
  })

  test("a message is not bounded by the room's fan-out per save", () => {
    const specs = Array.from({ length: 6 }, (_, index) => duckSpec({ id: `d${index}`, name: `d${index}` }))

    const wakes = routeEvent({
      event: { kind: "message", id: "e1", roomId: ROOM.id, message: message("you", "hello") },
      room: ROOM,
      specs,
      fanOutPerSave: 2,
    })

    expect(wakes).toHaveLength(6)
  })

  test("a blind duck hears a message only when it is named, spaces in the name and all", () => {
    const specs = [
      duckSpec({ id: "loop", name: "Loop Duck", blind: true }),
      duckSpec({ id: "quack", name: "quack", blind: true }),
    ]

    const wakes = routeEvent({
      event: {
        kind: "message",
        id: "e2",
        roomId: ROOM.id,
        message: message("you", "@Loop Duck why does this loop?"),
      },
      room: ROOM,
      specs,
    })

    expect(wakes.map((wake) => wake.duckId)).toEqual(["loop"])
    // A longer name that merely starts with the duck's name is another duck.
    expect(
      routeEvent({
        event: { kind: "message", id: "e3", roomId: ROOM.id, message: message("you", "@Looping nope") },
        room: ROOM,
        specs,
      }),
    ).toEqual([])
  })

  test("a file change reaches only the ducks whose patterns cover it", () => {
    const specs = [
      duckSpec({ id: "srcs", caresAbout: ["src/**"] }),
      duckSpec({ id: "docs", caresAbout: ["docs/*.md"] }),
    ]

    const wakes = routeEvent({
      event: { kind: "file", id: "e1", roomId: ROOM.id, change: change("src/room/log.ts") },
      room: ROOM,
      specs,
      watch: WATCH,
    })

    expect(wakes.map((wake) => wake.duckId)).toEqual(["srcs"])
  })

  test("a watched file the room never listed does not reach a duck", () => {
    const wakes = routeEvent({
      event: { kind: "file", id: "e1", roomId: ROOM.id, change: change("src/a.ts") },
      room: ROOM,
      specs: [duckSpec({ id: "srcs", caresAbout: ["src/**"] })],
    })

    expect(wakes).toEqual([])
  })

  test("a routine's own file trigger counts as a care", () => {
    const wakes = routeEvent({
      event: { kind: "file", id: "e1", roomId: ROOM.id, change: change("src/b.ts") },
      room: ROOM,
      specs: [
        duckSpec({
          id: "routine-duck",
          routines: [{ id: "r1", name: "watch src", on: { kind: "file", pattern: "src/**" }, instruction: "look" }],
        }),
      ],
      watch: WATCH,
    })

    expect(wakes.map((wake) => wake.duckId)).toEqual(["routine-duck"])
  })

  test("every route says why the duck was chosen, for the reaction record", () => {
    const wakes = routeEvent({
      event: { kind: "message", id: "e1", roomId: ROOM.id, message: message("you", "@quiet hi") },
      room: ROOM,
      specs: [duckSpec({ id: "quiet" })],
    })

    expect(wakes[0]?.why).toContain("@quiet")
  })

  test("one save starts no more ducks than the room allows", () => {
    const specs = Array.from({ length: 6 }, (_, index) =>
      duckSpec({ id: `d${index}`, name: `d${index}`, caresAbout: ["src/**"] }),
    )

    const wakes = routeEvent({
      event: { kind: "file", id: "e1", roomId: ROOM.id, change: change("src/a.ts") },
      room: ROOM,
      specs,
      watch: WATCH,
      fanOutPerSave: 2,
    })

    expect(wakes).toHaveLength(2)
  })

  test("a wake chain stops at the depth bound and never repeats a duck", () => {
    const specs = [duckSpec({ id: "a" }), duckSpec({ id: "b" })]
    const chain = Array.from({ length: MAX_WAKE_DEPTH }, () => "a")

    expect(routeWakes([{ duckId: "b" }], { room: ROOM, specs, chain })).toEqual([])
    expect(routeWakes([{ duckId: "a" }, { duckId: "a" }, { duckId: "b" }], { room: ROOM, specs })).toHaveLength(2)
  })

  test("a fan-out beyond the design's wake cap is cut", () => {
    const specs = Array.from({ length: MAX_WAKES_PER_CAUSALITY + 4 }, (_, index) =>
      duckSpec({ id: `d${index}` }),
    )

    const wakes = routeWakes(
      specs.map((spec) => ({ duckId: spec.id })),
      { room: ROOM, specs, chain: ["seed"] },
    )

    expect(wakes).toHaveLength(MAX_WAKES_PER_CAUSALITY)
  })

  test("a pattern crosses folders with `**` and stays inside one with `*`", () => {
    expect(matches("src/**", "src/a/b/c.ts")).toBe(true)
    expect(matches("src/**/*.ts", "src/a/b.ts")).toBe(true)
    expect(matches("src/*.ts", "src/a/b.ts")).toBe(false)
    expect(matches("src/?.ts", "src/a.ts")).toBe(true)
    expect(matches("src/*.ts", "src/a.ts")).toBe(true)
  })
})

describe("the turn queue", () => {
  test("a second offer takes the one waiting slot instead of queueing behind it", async () => {
    const queue = createTurnQueue()
    const ran: string[] = []
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    queue.offer("c1", async () => {
      ran.push("first")
      await gate
    })
    queue.offer("c1", async () => {
      ran.push("second")
    })
    queue.offer("c1", async () => {
      ran.push("third")
    })

    release()
    await queue.idle("c1")

    expect(ran).toEqual(["first", "third"])
  })

  test("different conversations run beside each other", async () => {
    const queue = createTurnQueue()
    const done: string[] = []

    queue.offer("c1", async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      done.push("c1")
    })
    queue.offer("c2", async () => {
      done.push("c2")
    })
    await queue.idle()

    expect(done.sort()).toEqual(["c1", "c2"])
    expect(queue.running()).toBe(0)
  })

  test("a turn that throws does not stop the next one, and the failure is reported", async () => {
    const failures: unknown[] = []
    const queue = createTurnQueue({ onError: (_conversation, error) => failures.push(error) })
    const ran: string[] = []

    queue.offer("c1", async () => {
      throw new Error("boom")
    })
    queue.offer("c1", async () => {
      ran.push("after")
    })
    await queue.idle("c1")

    expect(ran).toEqual(["after"])
    expect(failures).toHaveLength(1)
  })
})

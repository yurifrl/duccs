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
import { isAddressed, matches, routeEvent, routeSpoken, routeWakes, threadDucks } from "./router"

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

  test("a direct message is addressed to its duck without a name, blind or not", () => {
    const direct: Room = { ...ROOM, kind: "direct" }
    const said = message("you", "why does this loop?")
    for (const blind of [true, false]) {
      const spec = duckSpec({ id: "loop", name: "Loop Duck", blind })
      expect(isAddressed(direct, said, spec)).toBe(true)
      expect(isAddressed(ROOM, said, spec)).toBe(false)
      const event = { kind: "message" as const, id: "e4", roomId: ROOM.id, message: said }
      expect(routeEvent({ event, room: direct, specs: [spec] })).toEqual([
        { duckId: "loop", why: "the person wrote to it directly" },
      ])
    }
  })

  test("a save reaches the ducks whose file patterns cover the path", () => {
    const specs = [
      duckSpec({ id: "srcs", caresAbout: ["src/**"] }),
      duckSpec({ id: "docs", caresAbout: ["docs/*.md"] }),
      // A duck that names no file pattern is not woken by a save, whatever it hears.
      duckSpec({ id: "any", wakesOnDucks: true }),
    ]

    const wakes = routeEvent({
      event: { kind: "file", id: "e1", roomId: ROOM.id, change: change("src/room/log.ts") },
      room: ROOM,
      specs,
      watch: WATCH,
    })

    expect(wakes.map((wake) => wake.duckId)).toEqual(["srcs"])
  })

  test("a save wakes nobody whose patterns miss the path", () => {
    const wakes = routeEvent({
      event: { kind: "file", id: "e1", roomId: ROOM.id, change: change("src/a.ts") },
      room: ROOM,
      specs: [duckSpec({ id: "docs", caresAbout: ["docs/*.md"] })],
      watch: WATCH,
    })

    expect(wakes).toEqual([])
  })

  test("what a duck says wakes the ducks that listen, when the speaker allows it, and tells them what was said", () => {
    const speaker = duckSpec({ id: "a", name: "Ada", wakesDucks: true })
    const specs = [
      speaker,
      duckSpec({ id: "b", name: "Bo", wakesOnDucks: true }),
      duckSpec({ id: "c", name: "Cy" }),
    ]

    const heard = routeSpoken({ speaker, text: "the loop is fine", specs, chain: ["a"] })

    expect(heard.map((wake) => wake.duckId)).toEqual(["b"])
    expect(heard[0]?.input).toBe("Ada said:\n\nthe loop is fine")
    // A speaker that does not allow it wakes nobody, and neither does a chain at its depth.
    expect(routeSpoken({ speaker: { ...speaker, wakesDucks: false }, text: "x", specs, chain: ["a"] })).toEqual([])
    expect(
      routeSpoken({ speaker, text: "x", specs, chain: Array.from({ length: MAX_WAKE_DEPTH }, () => "a") }),
    ).toEqual([])
    // A duck already in the chain is not woken again, so two ducks cannot answer each other forever.
    expect(routeSpoken({ speaker, text: "x", specs, chain: ["b", "a"] })).toEqual([])
  })

  test("a blind listener gets no quote from another duck or a hook", () => {
    const speaker = duckSpec({ id: "a", wakesDucks: true })
    const specs = [duckSpec({ id: "b", blind: true, wakesOnDucks: true })]
    const spoken = routeSpoken({ speaker, text: "private", specs, chain: ["a"] })
    const asked = routeWakes([{ duckId: "b", input: "private" }], { specs, room: ROOM })
    for (const routed of [spoken, asked]) {
      expect(routed).toHaveLength(1)
      expect(routed[0]?.input).toBeUndefined()
    }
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

describe("routing a message in a channel that has its own agent", () => {
  const AGENT_ROOM: Room = { ...ROOM, agent: { enabled: true, rules: [], certainty: 0.6 } }
  const specs = [
    duckSpec({ id: "loop", name: "Loop Duck" }),
    duckSpec({ id: "quack", name: "quack" }),
  ]
  const route = (text: string, thread?: string[]) =>
    routeEvent({
      event: { kind: "message", id: "e1", roomId: ROOM.id, message: message("you", text) },
      room: AGENT_ROOM,
      specs,
      ...(thread ? { thread } : {}),
    })

  test("a message that names no duck goes to the channel alone", () => {
    expect(route("why does this loop twice?")).toEqual([
      { duckId: "channel", why: "the channel decides who answers" },
    ])
    // A name inside the sentence does not address the duck.
    expect(route("can @quack look?").map((wake) => wake.duckId)).toEqual(["channel"])
  })

  test("a message that opens by naming ducks goes to exactly those, with no agent", () => {
    expect(route("@Loop Duck look at this")).toEqual([{ duckId: "loop", why: "the message opens by naming it" }])
    expect(route("@quack @loop both of you").map((wake) => wake.duckId)).toEqual(["quack", "loop"])
    expect(route("@everyone thoughts?").map((wake) => wake.duckId)).toEqual(["loop", "quack"])
  })

  test("a reply in a thread goes to the ducks already in it, and an opening name still wins", () => {
    expect(route("and why?", ["quack"])).toEqual([{ duckId: "quack", why: "it wrote in this thread" }])
    expect(route("@loop and you?", ["quack"]).map((wake) => wake.duckId)).toEqual(["loop"])
    // A duck that left the channel is not woken by its old thread.
    expect(route("and why?", ["gone"]).map((wake) => wake.duckId)).toEqual(["channel"])
  })

  test("with the agent off, every duck reads every message, as before", () => {
    const off = routeEvent({
      event: { kind: "message", id: "e1", roomId: ROOM.id, message: message("you", "@quack look") },
      room: { ...ROOM, agent: { enabled: false, rules: [], certainty: 0.6 } },
      specs,
    })
    expect(off.map((wake) => wake.duckId)).toEqual(["loop", "quack"])
  })

  test("the ducks of a thread are its authors, the first message's included, without you or the system", () => {
    const say = (id: string, author: string, threadRoot?: string): Message => ({
      id, roomId: ROOM.id, author, at: 1, parts: [], ...(threadRoot ? { threadRoot } : {}),
    })
    const log = [
      say("m1", "loop"), say("m2", "you", "m1"), say("m3", "quack", "m1"), say("m4", "loop", "m1"),
      say("m5", "system", "m1"), say("m6", "html"),
    ]
    expect(threadDucks(log, "m1")).toEqual(["loop", "quack"])
    expect(threadDucks(log, undefined)).toEqual([])
  })
})

describe("the turn queue", () => {
  test("a second offer takes the one waiting slot instead of queueing behind it", async () => {
    const queue = createTurnQueue({ roomLimit: 2 })
    const ran: string[] = []
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    queue.offer({ conversationId: "c1", roomId: "r1" }, async () => {
      ran.push("first")
      await gate
    })
    queue.offer({ conversationId: "c1", roomId: "r1" }, async () => {
      ran.push("second")
    })
    queue.offer({ conversationId: "c1", roomId: "r1" }, async () => {
      ran.push("third")
    })

    release()
    await queue.idle("c1")

    expect(ran).toEqual(["first", "third"])
  })

  test("manual FIFO runs before suggestions and coalesced saves, with separate limits", async () => {
    const queue = createTurnQueue({ roomLimit: 1 })
    const turn = { conversationId: "c1", roomId: "r1" }
    const ran: string[] = []
    const dropped: string[] = []
    const job = (label: string) => async () => { ran.push(label) }
    const drop = (reason: string) => dropped.push(reason)
    queue.offer(turn, job("active"))
    queue.offer(turn, job("old save"), drop)
    queue.offer(turn, job("save"))
    queue.offer({ ...turn, lane: { suggestion: "a" } }, job("repeated"), drop)
    queue.offer({ ...turn, lane: { suggestion: "a" } }, job("suggestion"))
    expect(queue.offer({ ...turn, lane: { suggestion: "b" } }, job("extra"), drop)).toBe(false)
    const manual = Array.from({ length: 16 }, (_, n) => String(n))
    for (const entry of manual) expect(queue.offer({ ...turn, lane: "manual" }, job(entry))).toBe(true)
    expect(queue.offer({ ...turn, lane: "manual" }, job("overflow"), drop)).toBe(false)
    await queue.idle()
    expect(ran).toEqual(["active", ...manual, "suggestion", "save"])
    expect(dropped).toEqual(["interrupted", "interrupted", "busy", "busy"])
  })

  test("cancel and shutdown release pending callers and interrupt active work", async () => {
    const queue = createTurnQueue({ roomLimit: 1 })
    const turn = { roomId: "r", conversationId: "one", lane: "manual" as const }
    const dropped: string[] = []
    const drop = (reason: string) => dropped.push(reason)
    queue.offer(turn, (signal) => new Promise((resolve) => signal.addEventListener("abort", () => resolve())))
    const controller = new AbortController()
    queue.offer({ ...turn, signal: controller.signal }, async () => {}, drop)
    controller.abort()
    queue.offer({ ...turn, conversationId: "two" }, async () => {}, drop)
    queue.offer(turn, async () => {}, drop)
    queue.close()
    expect(queue.offer(turn, async () => {}, drop)).toBe(false)
    await queue.idle()
    expect(dropped).toEqual(Array(4).fill("interrupted"))
    expect(queue.running()).toBe(0)
  })

  test("different conversations run beside each other", async () => {
    const queue = createTurnQueue({ roomLimit: 2 })
    const done: string[] = []

    queue.offer({ conversationId: "c1", roomId: "r1" }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      done.push("c1")
    })
    queue.offer({ conversationId: "c2", roomId: "r1" }, async () => {
      done.push("c2")
    })
    await queue.idle()

    expect(done.sort()).toEqual(["c1", "c2"])
    expect(queue.running()).toBe(0)
  })

  test("a room that sets its own limit runs that many, and raising it starts the turns that waited", async () => {
    const queue = createTurnQueue({ roomLimit: 2 })
    const started: string[] = []
    const release: (() => void)[] = []
    const turn = (conversationId: string, roomId: string): void => {
      queue.offer({ conversationId, roomId }, async () => {
        started.push(conversationId)
        await new Promise<void>((resolve) => release.push(resolve))
      })
    }

    queue.limit("r1", 1)
    for (const duck of ["a", "b", "c", "d"]) turn(`r1#${duck}`, "r1")
    // Another room keeps the limit it was made with.
    turn("r2#a", "r2")
    turn("r2#b", "r2")
    expect(started).toEqual(["r1#a", "r2#a", "r2#b"])

    queue.limit("r1", 3)
    expect(started).toEqual(["r1#a", "r2#a", "r2#b", "r1#b", "r1#c"])
    expect(queue.state("r1#d")).toBe("queued")

    // Lowering it lets what runs finish, and starts nothing new until there is a place again.
    queue.limit("r1", 1)
    release[0]?.()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(queue.state("r1#d")).toBe("queued")

    for (;;) {
      const next = release.shift()
      if (!next) break
      next()
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    await queue.idle()
    expect(started).toContain("r1#d")
  })

  test("a room runs only as many turns at once as its limit, and the next starts when a place frees", async () => {
    const queue = createTurnQueue({ roomLimit: 2 })
    const started: string[] = []
    const release = new Map<string, () => void>()
    let most = 0
    const turn = (conversationId: string, roomId: string): void => {
      queue.offer({ conversationId, roomId }, async () => {
        started.push(conversationId)
        most = Math.max(most, queue.running())
        await new Promise<void>((resolve) => release.set(conversationId, resolve))
      })
    }

    turn("r1#a", "r1")
    turn("r1#b", "r1")
    turn("r1#c", "r1")
    // Another room has places of its own.
    turn("r2#a", "r2")

    expect(started).toEqual(["r1#a", "r1#b", "r2#a"])
    expect(queue.state("r1#c")).toBe("queued")

    release.get("r1#a")?.()
    await queue.idle("r1#a")
    expect(started).toEqual(["r1#a", "r1#b", "r2#a", "r1#c"])

    for (const id of ["r1#b", "r1#c", "r2#a"]) release.get(id)?.()
    await queue.idle()
    expect(most).toBe(3)
    expect(queue.running()).toBe(0)
  })

  test("a turn that throws does not stop the next one, and the failure is reported", async () => {
    const failures: unknown[] = []
    const queue = createTurnQueue({ roomLimit: 2, onError: (_conversation, error) => failures.push(error) })
    const ran: string[] = []

    queue.offer({ conversationId: "c1", roomId: "r1" }, async () => {
      throw new Error("boom")
    })
    queue.offer({ conversationId: "c1", roomId: "r1" }, async () => {
      ran.push("after")
    })
    await queue.idle("c1")

    expect(ran).toEqual(["after"])
    expect(failures).toHaveLength(1)
  })
})

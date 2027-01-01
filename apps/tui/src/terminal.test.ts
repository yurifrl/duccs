import { expect, test } from "bun:test"
import { createTestRenderer } from "@opentui/core/testing"
import { duckForImport, operations, type CommandPayloads } from "@duck/contracts"
import { mount } from "./index"
import type { Client } from "./request"
import { composeViews } from "./views"

const views = composeViews({ surfaces: [], alternative: () => undefined, diffLine: () => "" })

async function session() {
  const room = { id: "a", name: "First", duckIds: ["syntax"], fanOutPerSave: 1 }
  const posts: CommandPayloads["message.post"][] = []
  const rooms = [room, { ...room, id: "b", name: "Second", duckIds: [] }]
  const replies = new Map<string, unknown>([
    ["room.list", { rooms }], ["duck.list", { ducks: [{ id: "syntax", name: "Syntax" }] }],
    ["message.list", { messages: [], logEpoch: 7 }], ["surface.list", { surfaces: [] }], ["tab.list", { tabs: [] }],
    ["settings.public", { revision: "one", capabilityDefaults: {}, models: [], capabilities: [] }],
    ["watch.get", { roomId: room.id, entries: [] }],
    ["workspace.list", { folders: [{ id: "project", root: "/project", name: "Project", kind: "dir",
      channels: [{ roomId: room.id, grants: [], watches: [] }] }] }],
    ["workspace.browse", { path: "/project", total: 1, entries: [{ kind: "file", path: "notes.md" }] }],
  ])
  const state = { fail: false, exits: 0 }
  const client: Client = { async invoke(name, input) {
    if (name === "message.post") {
      const post = operations[name].input.parse(input)
      posts.push(post)
      if (state.fail) throw new Error("private transport details")
      return { ok: true, payload: { messageId: post.sendId, logEpoch: post.logEpoch } }
    }
    if (name === "room.roster.add") {
      const { roomId, duckId } = operations[name].input.parse(input)
      const current = rooms.find(room => room.id === roomId)!
      current.duckIds.push(duckId)
      return { ok: true, payload: current }
    }
    if (name === "room.direct.open") {
      const { duckId } = operations[name].input.parse(input)
      const direct = { ...room, id: "dm", kind: "direct" as const, name: "Old name", duckIds: [duckId] }
      rooms.push(direct)
      return { ok: true, payload: direct }
    }
    if (name === "room.create") {
      const created = { ...room, id: "c", ...operations[name].input.parse(input) }
      rooms.push(created)
      return { ok: true, payload: created }
    }
    return { ok: true, payload: replies.get(name) }
  } }
  const setup = await createTestRenderer({ width: 96, height: 22 })
  const app = mount(setup.renderer, client, () => { state.exits++ }, views)
  const frame = async () => {
    await Bun.sleep(0)
    await setup.renderOnce()
    return setup.captureCharFrame()
  }
  await app.ready
  await frame()
  return {
    state, posts, rooms, replies, frame, keys: setup.mockInput,
    async shortcut(key: string) {
      setup.mockInput.pressKey("d", { ctrl: true })
      expect(await frame()).toContain("Shortcuts")
      setup.mockInput.pressKey(key)
    },
    async escape(hint: string) {
      // The input decoder briefly holds Esc as a possible prefix for an Alt key.
      setup.mockInput.pressEscape()
      for (let i = 0; i < 30; i++) {
        if ((await frame()).includes(hint)) return
        await Bun.sleep(5)
      }
      expect(await frame()).toContain(hint)
    },
    async [Symbol.asyncDispose]() { app.dispose(); await setup.dispose() },
  }
}

test("an older core explains unavailable commands without invoking them or losing the draft", async () => {
  const setup = await createTestRenderer({ width: 96, height: 22 })
  const room = { id: "room", name: "Room", duckIds: [], fanOutPerSave: 1 }
  const replies = new Map<string, unknown>([
    ["room.list", { rooms: [room] }], ["message.list", { messages: [], logEpoch: 0 }],
    ["tab.list", { tabs: [] }], ["surface.list", { surfaces: [] }], ["duck.list", { ducks: [] }],
  ])
  const calls: string[] = []
  const app = mount(setup.renderer, {
    async describe() { return [] },
    async invoke(id) { calls.push(id); return { ok: true, payload: replies.get(id) } },
  }, () => {}, views)
  try {
    await app.ready
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Restart DUCCS to enable invitations")
    await setup.mockInput.typeText("Keep this")
    setup.mockInput.pressKey("d", { ctrl: true })
    setup.mockInput.pressKey("i")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Restart DUCCS to load updated controls")
    expect(calls).toHaveLength(replies.size)
    setup.mockInput.pressKey("d", { ctrl: true })
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Keep this")
  } finally {
    app.dispose()
    await setup.dispose()
  }
})

test("native input owns printable shortcuts, sanitizes paste and restores the right room's draft", async () => {
  await using chat = await session()
  const { keys, frame, posts } = chat
  expect(await frame()).toContain("Message #First")
  await keys.typeText("q j k r 234 ")
  await keys.pasteBracketedText("alpha\nbeta\x1b[2J")
  await chat.shortcut("]")
  const second = await frame()
  expect(second).toContain("Message #Second")
  expect(second).not.toContain("alpha")
  await keys.typeText("another draft")
  await chat.shortcut("[")
  expect(await frame()).toContain("q j k r 234 alpha")
  keys.pressEnter()
  expect(await frame()).toContain("Write a message")
  expect(posts).toHaveLength(1)
  expect(posts[0]).toMatchObject({ roomId: "a", logEpoch: 7, text: "q j k r 234 alpha\nbeta�[2J" })
  expect(chat.state.exits).toBe(0)
  await chat.escape("q quit")
  keys.pressKey("q")
  expect(chat.state.exits).toBe(1)
})

test("a saved question in an empty room shows that nobody received it, even after reopening", async () => {
  await using chat = await session()
  const { keys, frame, replies } = chat
  await chat.shortcut("]")
  const empty = await frame()
  expect(empty).toContain("No ducks in this room")
  expect(empty).toContain("Ctrl+D I")
  await keys.typeText("Can anyone help?")
  replies.set("message.list", { messages: [{ id: "q", author: "you", roomId: "b", at: 1,
    parts: [{ type: "text", text: "Can anyone help?" }], deliveries: [] }], logEpoch: 7, activity: [] })
  keys.pressEnter()
  expect(await frame()).toContain("No duck received this message.")
  await chat.shortcut("[")
  expect(await frame()).not.toContain("No ducks in this room")
  await chat.shortcut("]")
  expect(await frame()).toContain("No duck received this message.")
  expect(chat.posts).toHaveLength(1)
  await chat.shortcut("i")
  await frame()
  keys.pressEnter()
  await frame()
  await chat.shortcut("u")
  expect(await frame()).toContain("> Can anyone help?")
  expect(chat.posts).toHaveLength(1)
  keys.pressEnter()
  await frame()
  expect(chat.posts[1]).toMatchObject({ roomId: "b", text: "Can anyone help?" })
  expect(chat.posts[1].sendId).not.toBe(chat.posts[0].sendId)
})

test("invite into this room keeps the draft and refreshes its mention choices", async () => {
  await using chat = await session()
  const { keys, frame } = chat
  await chat.shortcut("]")
  await frame()
  await keys.typeText("Check this ")
  await chat.shortcut("i")
  expect(await frame()).toContain("Invite Syntax")
  keys.pressEnter()
  const result = await frame()
  expect(result).toContain("Message #Second")
  expect(result).toContain("Check this")
  expect(result).not.toContain("No ducks")
  await keys.typeText("@syn")
  expect(await frame()).toContain("@Syntax")
  keys.pressEnter()
  await frame()
  keys.pressEnter()
  await frame()
  expect(chat.posts[0]).toMatchObject({ roomId: "b", refs: [{ kind: "duck", id: "syntax" }] })
})

test("reply from a thread preserves the room draft and targets the original root", async () => {
  await using chat = await session()
  const { keys, frame } = chat
  chat.replies.set("message.list", { messages: [{ id: "answer", threadRoot: "root", roomId: "a", author: "syntax", at: 1,
    parts: [{ type: "text", text: "Try a set" }] }], logEpoch: 7 })
  await chat.shortcut("r")
  await frame()
  await keys.typeText("Main draft")
  await chat.shortcut("t")
  expect(await frame()).toContain("Try a set")
  keys.pressArrow("down")
  keys.pressEnter()
  expect(await frame()).toContain("Reply to")
  keys.pressEnter()
  expect(await frame()).toContain("Reply ·")
  await keys.typeText("Show me")
  keys.pressEnter()
  await frame()
  expect(chat.posts[0]).toMatchObject({ roomId: "a", threadRoot: "root", text: "Show me" })
  await chat.escape("Main draft")
  keys.pressEnter()
  await frame()
  expect(chat.posts[1].threadRoot).toBeUndefined()
})

test("only active members appear above the draft and unsuccessful turns have a public outcome", async () => {
  await using chat = await session()
  const { keys, frame, replies } = chat
  const question = { id: "q", author: "you", roomId: "a", at: 1, parts: [{ type: "text", text: "Help" }] }
  replies.set("message.list", { messages: [question], logEpoch: 7, activity: [
    { duckId: "syntax", state: "running" }, { duckId: "stranger", state: "running" },
  ] })
  await keys.typeText("Help")
  keys.pressEnter()
  const working = await frame()
  expect(working).toContain("Syntax is thinking…")
  expect(working).not.toContain("stranger")
  expect(working.indexOf("thinking…")).toBeLessThan(working.indexOf("Message #First"))
  await keys.typeText("still typing")
  await chat.escape("q quit")
  replies.set("message.list", { messages: [{ ...question, deliveries: [{ duckId: "syntax", status: "failed" }] }], logEpoch: 7, activity: [] })
  keys.pressKey("r")
  const failed = await frame()
  expect(failed).not.toContain("thinking…")
  expect(failed).toContain("@syntax · Could not answer")
  expect(failed).toContain("still typing")
})

test("Enter completes a mention, then retries an unconfirmed send with the same identity", async () => {
  await using chat = await session()
  const { keys, frame, posts } = chat
  await keys.typeText("@sy")
  keys.pressEnter()
  expect(posts).toHaveLength(0)
  await keys.typeText("help")
  keys.pressKey("j", { ctrl: true })
  await keys.typeText("here")
  chat.state.fail = true
  keys.pressEnter()
  const failed = await frame()
  expect(failed).toContain("draft kept")
  expect(failed).not.toContain("private transport details")
  expect(failed).toContain("@Syntax help")
  chat.state.fail = false
  keys.pressEnter()
  expect(await frame()).toContain("Write a message")
  expect(posts).toHaveLength(2)
  expect(posts[0]).toEqual(posts[1])
  expect(posts[1]).toMatchObject({ text: "@Syntax help\nhere", refs: [{ kind: "duck", id: "syntax" }] })
})

test("reusing a question keeps its picture and labels the draft with the picture's name", async () => {
  await using chat = await session()
  const picture = { kind: "picture" as const, id: "pic_00000000-0000-4000-8000-000000000001.png", name: "garden.png" }
  chat.replies.set("message.list", { messages: [{ id: "q", author: "you", roomId: "a", at: 1, deliveries: [],
    parts: [{ type: "text", text: "What grows here?" }], refs: [{ ...picture, mediaType: "image/png" }] }], logEpoch: 7 })
  await chat.shortcut("r")
  await chat.frame()
  await chat.shortcut("u")
  const reused = await chat.frame()
  expect(reused).toContain("Message #First  garden.png")
  expect(reused).not.toContain("pic_")
  chat.keys.pressEnter()
  await chat.frame()
  expect(chat.posts[0].text).toBe("What grows here?")
  expect(chat.posts[0].refs).toEqual([picture])
})

test("file searches do not post literal paths and retain files discovered by browsing", async () => {
  await using chat = await session()
  const { keys, frame, posts } = chat
  await keys.typeText("/files notes")
  keys.pressEnter()
  expect(await frame()).toContain("Project")
  expect(posts).toHaveLength(0)
  for (let i = 0; i < 3; i++) { keys.pressArrow("down"); await frame() }
  keys.pressEnter()
  expect(await frame()).toContain("notes.md")
  await chat.escape("Message #First")
  expect(await frame()).toContain("notes.md")
  keys.pressEnter()
  await keys.typeText("Explain this")
  keys.pressEnter()
  await frame()
  expect(posts).toHaveLength(1)
  expect(posts[0]).toMatchObject({ text: "Explain this", refs: [{ kind: "file", id: "/project/notes.md" }] })
})

test("Ctrl+T leaves the composer alone and the leader palette finds New room", async () => {
  await using chat = await session()
  const { keys, frame } = chat
  keys.pressKey("t", { ctrl: true })
  expect(await frame()).toContain("Message #First")
  await keys.typeText("unsent")
  await chat.shortcut("p")
  expect(await frame()).toContain("Command palette")
  await keys.typeText("new room")
  expect(await frame()).toContain("New room")
  keys.pressEnter()
  expect(await frame()).toContain("0 selected")
  await chat.escape("Message #First")
  expect(await frame()).toContain("unsent")
  expect(chat.posts).toHaveLength(0)
})

test("F1 opens the palette while : stays literal and Escape restores the draft", async () => {
  await using chat = await session()
  const { keys, frame } = chat
  await keys.typeText(":draft")
  expect(await frame()).toContain(":draft")
  keys.pressKey("\x1bOP") // F1 in SS3 encoding
  expect(await frame()).toContain("Command palette")
  await keys.typeText("qjk")
  expect(await frame()).toContain("qjk")
  await chat.escape("Message #First")
  await keys.typeText("!")
  expect(await frame()).toContain(":draft!")
  expect(chat.posts).toHaveLength(0)
  expect(chat.state.exits).toBe(0)
})

test("Ctrl+D 2 opens Files without inserting the shortcut into the draft", async () => {
  await using chat = await session()
  await chat.keys.typeText("review")
  await chat.shortcut("2")
  expect(await chat.frame()).toContain("Project")
  await chat.escape("Message #First")
  await chat.keys.typeText(" this")
  expect(await chat.frame()).toContain("review this")
  expect(chat.posts).toHaveLength(0)
})

test("messaging a duck from the workshop lands in its direct message, which offers no invite", async () => {
  await using chat = await session()
  const { keys, frame } = chat
  const spec = duckForImport({ id: "syntax", name: "Syntax", instructions: "Ask" })
  chat.replies.set("duck.get", { spec, version: 1 })
  await keys.typeText("unsent")
  await chat.shortcut("d")
  await frame()
  const choose = async (label: string) => {
    for (let i = 0; i < 20 && !(await frame()).includes(`› ${label}`); i++) keys.pressArrow("down")
    expect(await frame()).toContain(`› ${label}`)
    keys.pressEnter()
    await frame()
  }
  await choose("Syntax · syntax")
  await choose("Message this duck")
  const direct = await frame()
  expect(direct).toContain("Message Syntax")
  expect(direct).toContain(" › Syntax")
  expect(direct).toContain("#First")
  expect(direct).not.toContain("Old name")
  expect(direct).not.toContain("unsent")
  await chat.shortcut("i")
  const panel = await frame()
  expect(panel).toContain("Manage direct message with Syntax")
  expect(panel).not.toContain("Invite")
  expect(panel).not.toContain("Room settings")
})

test("room name input is isolated from the draft and no duck is invited implicitly", async () => {
  await using chat = await session()
  const { keys, frame, rooms } = chat
  await keys.typeText("unsent")
  await chat.shortcut("n")
  expect(await frame()).toContain("0 selected")
  keys.pressEnter()
  expect(await frame()).toContain("New room name")
  keys.pressKey("d", { ctrl: true })
  expect(await frame()).not.toContain("Shortcuts")
  await keys.typeText("quick review 3")
  keys.pressEnter()
  expect(await frame()).toContain("Message #quick review 3")
  expect(rooms.at(-1)?.duckIds).toEqual([])
  await chat.shortcut("]")
  expect(await frame()).toContain("unsent")
})

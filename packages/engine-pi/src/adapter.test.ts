import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"

import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux"

import { bounded, type ConversationEntry, MAX_TOOL_OUTPUT_BYTES } from "@duck/contracts"

import { createEngine, openEngineStorage, openTransientEngine, type EngineHandle } from "./adapter"
import {
  changes,
  config,
  dropFolders,
  echo,
  open,
  parkedCalls,
  scratch,
  scripted,
  words,
} from "./test-support"

/** Wait until the conversation's transcript ends in an answer, without waiting on a clock (§5). */
async function untilAnswered(engine: EngineHandle, conversationId: string): Promise<string[]> {
  const revisions = changes(engine, conversationId)
  for (;;) {
    const since = revisions.at()
    const entries = await engine.reader.entries(conversationId)
    if (entries.at(-1)?.kind === "assistant") return texts(entries)
    await revisions.next(since)
  }
}

afterEach(dropFolders)

function texts(entries: readonly ConversationEntry[]): string[] {
  return entries.map((entry) => entry.content)
}

describe("a model turn", () => {
  test("a private submission, parked call and answer live in one disposable engine", async () => {
    const { faux, models, model } = scripted()
    const marker = crypto.randomUUID()
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("echo", { text: marker }), { stopReason: "toolUse" }),
      fauxAssistantMessage("published answer"),
    ])
    const room = "room-1:duck-1"
    const publicEngine = await open(scratch(), models)
    const turn = await openTransientEngine(models)
    try {
      await turn.configure(room, config(model))
      await turn.submit(room, words(marker), "private")
      const [call] = await parkedCalls(turn, room)
      expect(call?.args).toEqual({ text: marker })
      await turn.signal(call!.wait, { output: marker })
      await turn.reader.idle(room)
      expect(texts(await turn.reader.entries(room))).toContain(marker)
      expect(await publicEngine.reader.entries(room)).toEqual([])
      expect(await publicEngine.reader.pending(room)).toEqual([])
    } finally {
      await Promise.all([turn.close(), publicEngine.close()])
    }
    const next = await openTransientEngine(models)
    try {
      expect(await next.reader.entries(room)).toEqual([])
    } finally {
      await next.close()
    }
  }, 20_000)

  test("a reply cut off at the output limit is read as cut off, and a finished one is not", async () => {
    const { faux, models, model } = scripted()
    faux.setResponses([
      fauxAssistantMessage("half a sent", { stopReason: "length" }),
      fauxAssistantMessage("a whole one"),
    ])
    const engine = await open(scratch(), models)
    const room = "room-1:duck-1"
    await engine.configure(room, config(model))

    await engine.submit(room, words("one"), "ref-1")
    await untilAnswered(engine, room)
    await engine.submit(room, words("two"), "ref-2")
    await engine.reader.idle(room)

    const replies = (await engine.reader.entries(room)).filter((entry) => entry.kind === "assistant")
    expect(replies.map((entry) => [entry.content, entry.cutOff])).toEqual([
      ["half a sent", true],
      ["a whole one", undefined],
    ])
  })

  test("a tool result is cut by bytes at the core's limit, however its lines fall", async () => {
    /** What the model is given when a tool answers `output`. */
    async function read(output: string): Promise<string | undefined> {
      const { faux, models, model } = scripted()
      faux.setResponses([
        fauxAssistantMessage(fauxToolCall("echo", { text: "page" }), { stopReason: "toolUse" }),
        fauxAssistantMessage("read it"),
      ])
      const engine = await open(scratch(), models)
      const room = "room-1:duck-1"
      await engine.configure(room, config(model))
      await engine.submit(room, words("read the page"), "ref-1")
      const [call] = await parkedCalls(engine, room)
      await engine.signal(call!.wait, { output })
      await engine.reader.idle(room)
      return (await engine.reader.entries(room)).find((entry) => entry.kind === "tool-result")?.content
    }

    // What a tool already cut, its notice included, and a page of many short lines pass whole.
    const cut = bounded("w".repeat(2 * MAX_TOOL_OUTPUT_BYTES))
    expect(await read(cut)).toBe(cut)
    const lines = "a line\n".repeat(5_000) + "the last"
    expect(await read(lines)).toBe(lines)
    // One line far over the limit is cut, not dropped.
    const long = (await read("w".repeat(4 * MAX_TOOL_OUTPUT_BYTES))) ?? ""
    expect(long).toStartWith("w".repeat(MAX_TOOL_OUTPUT_BYTES))
    expect(long).toContain("[output truncated at")
    expect(long.length).toBeLessThan(MAX_TOOL_OUTPUT_BYTES + 2048)
  }, 20_000)

  test("a tool call parks, the core answers it, and the answer lands in order", async () => {
    const { faux, models, model } = scripted()
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("echo", { text: "hello" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("HELLO it is"),
    ])
    const engine = await open(scratch(), models)
    const room = "room-1:duck-1"

    await engine.configure(room, config(model))
    await engine.submit(room, words("say hello"), "ref-1")
    // A parked call leaves the conversation idle, so the park the turn waits on is the call, not idleness (§5).
    const parked = await parkedCalls(engine, room)

    expect(parked).toHaveLength(1)
    expect(parked[0]?.name).toBe("echo")
    expect(parked[0]?.args).toEqual({ text: "hello" })

    await engine.commit({
      conversation: room,
      entry: { kind: "tool-result", callId: parked[0]?.callId, content: "HELLO" },
      documents: [{ kind: "room", id: "room-1", body: { title: "hello" } }],
    })
    await engine.reader.idle(room)

    const entries = await engine.reader.entries(room)
    expect(entries.map((entry) => entry.kind)).toEqual([
      "user",
      "assistant",
      "tool-result",
      "assistant",
    ])
    expect(entries.at(-1)?.content).toBe("HELLO it is")
    expect(entries.find((entry) => entry.kind === "tool-result")?.content).toBe("HELLO")
    expect(await engine.reader.pending(room)).toEqual([])

    const stored = await engine.reader.document("room", "room-1")
    expect(stored?.body).toEqual({ title: "hello" })
    await engine.close()
  }, 20_000)

  test("one request ref is one turn, however often it is submitted", async () => {
    const { faux, models, model } = scripted()
    faux.setResponses([fauxAssistantMessage("once")])
    const engine = await open(scratch(), models)
    const room = "room-1:duck-1"

    await engine.configure(room, config(model))
    await engine.submit(room, words("hi"), "ref-1")
    await engine.submit(room, words("hi"), "ref-1")
    await engine.reader.idle(room)

    const entries = await engine.reader.entries(room)
    expect(texts(entries.filter((entry) => entry.kind === "user"))).toEqual(["hi"])
    expect(entries.map((entry) => entry.kind)).toEqual(["user", "assistant"])
    expect(faux.state.callCount).toBe(1)
    await engine.close()
  }, 20_000)
})

describe("a commit", () => {
  test("writes its entry and its documents together, or writes nothing", async () => {
    const { models } = scripted()
    const engine = await open(scratch(), models)
    const room = "room-1:duck-1"
    await engine.configure(room, config({ provider: "faux", model: "faux" }))

    await engine.commit({
      conversation: room,
      entry: { kind: "message", content: "kept" },
      documents: [{ kind: "room", id: "room-1", body: { title: "kept" } }],
    })
    expect(await engine.reader.document("room", "room-1")).toMatchObject({
      version: 1,
      body: { title: "kept" },
    })

    // A body that cannot be stored fails inside the transaction, so the entry beside it must not land either.
    await expect(
      engine.commit({
        conversation: room,
        entry: { kind: "message", content: "lost" },
        documents: [
          { kind: "room", id: "room-2", body: { title: "lost" } },
          { kind: "room", id: "room-3", body: { bad: 1n } },
        ],
      }),
    ).rejects.toBeDefined()

    expect(await engine.reader.document("room", "room-2")).toBeUndefined()
    const entries = await engine.reader.entries(room)
    expect(texts(entries)).toEqual(["kept"])
    await engine.close()
  }, 20_000)

  test("retires a document so neither reads nor listings return it after a reopen", async () => {
    const { models } = scripted()
    const folder = scratch()
    const engine = await open(folder, models)
    const room = "room-1:duck-1"
    await engine.configure(room, config({ provider: "faux", model: "faux" }))

    await engine.commit({
      conversation: room,
      documents: [
        {
          kind: "tab",
          id: "tab-old",
          body: { id: "tab-old", roomId: "r", type: "files", title: "files" },
        },
      ],
    })
    await engine.commit({
      conversation: room,
      retires: [{ kind: "tab", id: "tab-old" }],
    })

    expect(await engine.reader.document("tab", "tab-old")).toBeUndefined()
    expect((await engine.reader.documents("tab")).items).toEqual([])
    await engine.close()

    const reopened = await open(folder, models)
    expect(await reopened.reader.document("tab", "tab-old")).toBeUndefined()
    expect((await reopened.reader.documents("tab")).items).toEqual([])
    await reopened.close()
  }, 20_000)

  test("admits its submission in that transaction, so the turn exists only if the commit landed", async () => {
    const { faux, models, model } = scripted()
    faux.setResponses([fauxAssistantMessage("first"), fauxAssistantMessage("second")])
    const engine = await open(scratch(), models)
    const room = "room-1:duck-1"
    await engine.configure(room, config(model))

    await engine.commit({
      conversation: room,
      admitted: { conversation: room, input: words("one"), ref: "ref-1" },
    })
    expect(await untilAnswered(engine, room)).toEqual(["one", "first"])

    // A commit that fails leaves nothing behind, not even its admission: admitting the same ref afterwards starts the
    // turn for the first time, which a surviving submission would have made a duplicate (§5).
    await expect(
      engine.commit({
        conversation: room,
        admitted: { conversation: room, input: words("two"), ref: "ref-2" },
        documents: [{ kind: "room", id: "room-9", body: { bad: 1n } }],
      }),
    ).rejects.toBeDefined()
    await engine.commit({
      conversation: room,
      admitted: { conversation: room, input: words("two"), ref: "ref-2" },
    })
    expect(await untilAnswered(engine, room)).toEqual(["one", "first", "two", "second"])
    await engine.close()
  }, 20_000)
})

describe("the one database", () => {
  test("rolls back a host write and an engine write made in one host transaction", async () => {
    const { models } = scripted()
    const folder = scratch()
    const storage = await openEngineStorage(join(folder, "duck.db"))
    const engine = await createEngine({ storage, models })
    const room = "room-1:duck-1"
    await engine.configure(room, config({ provider: "faux", model: "faux" }))
    await storage.host.exec("CREATE TABLE core_note (id TEXT PRIMARY KEY, body TEXT NOT NULL)")

    await storage.host.transaction(async (tx) => {
      await tx.run("INSERT INTO core_note (id, body) VALUES (?, ?)", "n1", "kept")
      await engine.commit({
        conversation: room,
        documents: [{ kind: "room", id: "room-1", body: { title: "kept" } }],
      })
    })
    expect(await storage.host.get("SELECT body FROM core_note WHERE id = ?", "n1")).toMatchObject({
      body: "kept",
    })
    expect(await engine.reader.document("room", "room-1")).toMatchObject({ body: { title: "kept" } })

    // A mixed rollback invalidates Pi's in-memory copy. Reopening must also prove durability (§12).
    await expect(
      storage.host.transaction(async (tx) => {
        await tx.run("INSERT INTO core_note (id, body) VALUES (?, ?)", "n2", "lost")
        await engine.commit({
          conversation: room,
          documents: [{ kind: "room", id: "room-2", body: { title: "lost" } }],
        })
        throw new Error("boom")
      }),
    ).rejects.toThrow("boom")
    expect(await storage.host.get("SELECT body FROM core_note WHERE id = ?", "n2")).toBeUndefined()
    await expect(engine.reader.document("room", "room-2")).rejects.toThrow(/closed|closing/)
    await engine.close()

    const reopened = await createEngine({
      storage: await openEngineStorage(join(folder, "duck.db")),
      models,
    })
    expect(await reopened.reader.document("room", "room-1")).toMatchObject({
      body: { title: "kept" },
    })
    expect(await reopened.reader.document("room", "room-2")).toBeUndefined()
    await reopened.close()
  }, 20_000)
})

describe("the one database, used by several turns at once", () => {
  test("commits and reads that overlap all land, and the engine stays healthy", async () => {
    const { models } = scripted()
    const storage = await openEngineStorage(join(scratch(), "duck.db"))
    const engine = await createEngine({ storage, models })
    const rooms = ["room-1:a", "room-1:b", "room-1:c", "room-1:d"]
    for (const room of rooms) await engine.configure(room, config({ provider: "faux", model: "faux" }))

    // Four turns at once, each writing documents and reading them back, as ducks that answer together do.
    await Promise.all(
      rooms.map(async (room, index) => {
        for (let round = 0; round < 10; round += 1) {
          await engine.commit({
            conversation: room,
            documents: [{ kind: "room", id: `doc-${index}`, body: { round } }],
          })
          await engine.reader.document("room", `doc-${(index + 1) % rooms.length}`)
        }
      }),
    )

    for (let index = 0; index < rooms.length; index += 1) {
      expect(await engine.reader.document("room", `doc-${index}`)).toMatchObject({ body: { round: 9 } })
    }
    await engine.close()
  }, 20_000)

  test("a commit from another turn does not join a core transaction that is open, and both land", async () => {
    const { models } = scripted()
    const storage = await openEngineStorage(join(scratch(), "duck.db"))
    const engine = await createEngine({ storage, models })
    const room = "room-1:duck-1"
    await engine.configure(room, config({ provider: "faux", model: "faux" }))
    await storage.host.exec("CREATE TABLE core_note (id TEXT PRIMARY KEY, body TEXT NOT NULL)")

    let other: Promise<void> = Promise.resolve()
    await storage.host.transaction(async (tx) => {
      await tx.run("INSERT INTO core_note (id, body) VALUES (?, ?)", "n1", "kept")
      // Other turns commit while this transaction is open, and read meanwhile.
      other = Promise.all(
        ["room-9", "room-8", "room-7", "room-6"].map(async (id) => {
          for (let round = 0; round < 5; round += 1) {
            await engine.commit({
              conversation: room,
              documents: [{ kind: "room", id, body: { title: "other", round } }],
            })
            await engine.reader.document("room", id)
            await engine.reader.documents("room")
          }
        }),
      ).then(() => undefined)
      await new Promise((resolve) => setTimeout(resolve, 20))
      await tx.run("INSERT INTO core_note (id, body) VALUES (?, ?)", "n2", "kept")
    })
    await other

    expect(await storage.host.get("SELECT body FROM core_note WHERE id = ?", "n2")).toMatchObject({ body: "kept" })
    expect(await engine.reader.document("room", "room-9")).toMatchObject({ body: { title: "other" } })
    await engine.close()
  }, 20_000)
})

describe("watching a turn", () => {
  test("delivers the answer as it grows, before the turn ends", async () => {
    const { faux, models, model } = scripted({ tokensPerSecond: 30 })
    const answer = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen"
    faux.setResponses([fauxAssistantMessage(answer)])
    const engine = await open(scratch(), models)
    const room = "room-1:duck-1"

    const seen: string[] = []
    const stop = engine.watch(room, () => {
      void engine.reader.live(room).then((live) => {
        if (live.text !== "" && seen.at(-1) !== live.text) seen.push(live.text)
      })
    })
    await engine.configure(room, config(model))
    await engine.submit(room, words("count"), "ref-1")
    await engine.reader.idle(room)
    stop()

    // Every revision is longer than the one before and a prefix of the answer, so text arrives while the turn runs (§5).
    expect(seen.length).toBeGreaterThan(1)
    for (let index = 0; index < seen.length; index += 1) {
      expect(answer.startsWith(seen[index] ?? "!")).toBe(true)
      if (index > 0) {
        expect(seen[index - 1]?.length ?? 0).toBeLessThan(seen[index]?.length ?? 0)
      }
    }
    const entries = await engine.reader.entries(room)
    expect(entries.at(-1)?.content).toBe(answer)
    await engine.close()
  }, 30_000)
})

describe("two conversations", () => {
  test("keep their own tools: a call to another's tool never runs here", async () => {
    const { faux, models, model } = scripted()
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("only_b", { text: "hi" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("a carried on without it"),
    ])
    const engine = await open(scratch(), models)
    const a = "room-1:duck-a"
    const b = "room-1:duck-b"

    await engine.configure(a, config(model))
    await engine.configure(b, config(model, [{ ...echo, name: "only_b" }]))
    await engine.submit(a, words("call only_b"), "ref-a")
    await engine.reader.idle(a)

    // a has no such tool, so the engine settles the call itself and nothing ever waits for the core (§5).
    expect(await engine.reader.pending(a)).toEqual([])

    faux.appendResponses([
      fauxAssistantMessage(fauxToolCall("only_b", { text: "hi" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("b carried on alone"),
    ])
    await engine.submit(b, words("call only_b"), "ref-b")
    const parked = await parkedCalls(engine, b)
    expect(parked).toHaveLength(1)
    expect(parked[0]?.name).toBe("only_b")
    expect(parked[0]?.args).toEqual({ text: "hi" })

    await engine.commit({
      conversation: b,
      entry: { kind: "tool-result", callId: parked[0]?.callId, content: "B ONLY" },
    })
    await engine.reader.idle(b)

    // b's tool ran for b alone: its answer is in b's transcript and in no other conversation's (§5).
    expect((await engine.reader.entries(b)).some((entry) => entry.content === "B ONLY")).toBe(true)
    expect((await engine.reader.entries(a)).some((entry) => entry.content.includes("B ONLY"))).toBe(
      false,
    )
    await engine.close()
  }, 20_000)
})

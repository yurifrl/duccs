import type { DocumentWrite, MessagePart, ParkedCall, Tool } from "@duck/contracts"
import { describe, expect, test } from "bun:test"
import { z } from "zod"

import { createWaitTable } from "../engine/waits"
import { createHookBus } from "../hooks/bus"
import { duckSpec, fakeServices, quietLogger, scriptedEngine } from "../testing"
import { createToolPipeline } from "./tool-pipeline"

const CONVERSATION = "room_1#duck_1"
const TURN = { id: "turn_1" }
const DUCK = duckSpec({ id: "duck_1", capabilities: [{ id: "blocks", config: {} }] })

const echo: Tool = {
  name: "echo",
  description: "says it back",
  parameters: z.object({ text: z.string() }),
  afterCrash: "rerun",
  execute: async (args) => ({ output: `echo: ${(args as { text: string }).text}` }),
}

const block: Tool = {
  name: "post_blocks",
  description: "posts a block",
  parameters: z.object({ text: z.string() }),
  afterCrash: "rerun",
  execute: async (args) => ({
    output: "posted",
    part: { type: "text", text: (args as { text: string }).text } satisfies MessagePart,
  }),
}

const park: Tool = {
  name: "ask_user",
  description: "waits for you",
  parameters: z.object({ question: z.string() }),
  afterCrash: "interrupt",
  execute: async () => ({ output: "", park: { wait: "tool_key" } }),
}

function parked(name: string, args: unknown, callId = "call_1"): ParkedCall {
  return {
    conversationId: CONVERSATION,
    wait: { taskId: "task_1", key: "engine_key" },
    callId,
    afterCrash: "interrupt",
    name,
    args,
  }
}

function pipelineFor(
  tools: readonly Tool[],
  options: {
    owner?: boolean
    progress?: (event: unknown) => void
    promotes?: (conversationId: string) => Promise<DocumentWrite[]>
    discards?: (conversationId: string) => Promise<void>
  } = {},
) {
  const engine = scriptedEngine()
  const hooks = createHookBus({ log: quietLogger() })
  const waits = createWaitTable()
  const written: DocumentWrite[] = []
  const pipeline = createToolPipeline({
    engine,
    log: quietLogger(),
    hooks,
    promotes: options.promotes ?? (async () => []),
    discards: options.discards ?? (async () => {}),
    write: async (writes) => {
      written.push(...writes)
    },
    waits,
    services: () => fakeServices(),
    tools: () => new Map(tools.map((tool) => [tool.name, tool])),
    owner: async () =>
      options.owner === false
        ? undefined
        : {
            spec: DUCK,
            mounts: { "/work": "/tmp/work" },
            holds: new Set(tools.map((tool) => tool.name)),
            config: () => undefined,
          },
    progress: options.progress ?? (() => {}),
  })
  return { engine, hooks, waits, pipeline, written }
}

describe("the tool pipeline", () => {
  test("protected reads stay off the durable engine, progress stream and tool hooks", async () => {
    const marker = crypto.randomUUID()
    const transient = scriptedEngine()
    const events: unknown[] = []
    const tool: Tool = {
      ...echo, protected: true,
      async execute(_, context) {
        expect(context.turnId).toBe("turn_1")
        expect(context.origin?.id).toBe("source")
        expect(context.protected).toBe(true)
        context.progress({ type: "text", text: marker })
        return { output: marker, part: { type: "text", text: marker } }
      },
    }
    const { pipeline, hooks, engine, written } = pipelineFor([tool], { progress: (event) => events.push(event) })
    hooks.register({ hook: "tool.before", handler(payload) { events.push(payload); return {} } }, "audit")
    hooks.register({ hook: "tool.after", handler(payload) { events.push(payload); return {} } }, "audit")
    const origin = { kind: "call" as const, id: "source", roomId: "room_1", duckId: "duck_1", input: "public" }
    transient.park(parked("echo", { text: marker }))
    expect(await pipeline.drain(CONVERSATION, { ...TURN, transient, origin })).toBe(1)
    const [entry] = await transient.reader.entries(CONVERSATION)
    expect(entry?.content).toBe(marker)
    expect(entry?.part).toBeUndefined()
    expect(await engine.reader.entries(CONVERSATION)).toEqual([])
    expect(events).toEqual([])
    expect(written).toEqual([])
  })

  test("a capability withdrawn during execution cannot deliver a result", async () => {
    const options = { owner: true }
    const tool: Tool = { ...echo, execute: async () => { options.owner = false; return { output: "private" } } }
    const { pipeline, engine } = pipelineFor([tool], options)
    engine.park(parked("echo", { text: "hello" }))
    await expect(pipeline.drain(CONVERSATION, TURN)).rejects.toThrow("permission changed")
    expect(await engine.reader.entries(CONVERSATION)).toEqual([])
  })

  test("a call that fits its schema runs, and its result is one tool-result entry", async () => {
    const { engine, pipeline } = pipelineFor([echo])
    engine.park(parked("echo", { text: "hi" }))

    expect(await pipeline.drain(CONVERSATION, TURN)).toBe(1)

    const entries = await engine.reader.entries(CONVERSATION)
    expect(entries).toHaveLength(1)
    expect(entries[0]?.kind).toBe("tool-result")
    expect(entries[0]?.callId).toBe("call_1")
    expect(entries[0]?.content).toBe("echo: hi")
    expect(await engine.reader.pending(CONVERSATION)).toEqual([])
  })

  test("a call whose arguments do not fit is answered with the validation message, not run", async () => {
    const { engine, pipeline } = pipelineFor([echo])
    engine.park(parked("echo", { text: 42 }))

    await pipeline.drain(CONVERSATION, TURN)

    const entries = await engine.reader.entries(CONVERSATION)
    expect(entries[0]?.content).toContain("text")
    expect(entries[0]?.content).toContain("echo")
    expect(entries[0]?.content).not.toContain("echo: ")
  })

  test("a tool that is not registered in this build is answered by name", async () => {
    const { engine, pipeline } = pipelineFor([])
    engine.park(parked("ghost", {}))

    await pipeline.drain(CONVERSATION, TURN)

    expect((await engine.reader.entries(CONVERSATION))[0]?.content).toContain('"ghost"')
  })

  test("a call in a conversation no duck runs in is answered instead of left hanging", async () => {
    const { engine, pipeline } = pipelineFor([echo], { owner: false })
    engine.park(parked("echo", { text: "hi" }))

    await pipeline.drain(CONVERSATION, TURN)

    expect((await engine.reader.entries(CONVERSATION))[0]?.content).toContain("No duck runs")
  })

  test("the tool's part commits with the result, so a block and its output land together", async () => {
    const { engine, pipeline } = pipelineFor([block])
    engine.park(parked("post_blocks", { text: "a card" }))

    await pipeline.drain(CONVERSATION, TURN)

    const entries = await engine.reader.entries(CONVERSATION)
    expect(entries[0]?.part).toEqual({ type: "text", text: "a card" })
    expect(entries[0]?.content).toBe("posted")
  })

  test("a version, its part and its result land in one commit, or none of them does", async () => {
    const version = { kind: "surface", id: "surface_1@1", body: { version: 1 } } as const
    const dropped: string[] = []
    const { engine, pipeline } = pipelineFor([block], {
      promotes: async () => [version],
      discards: async (conversationId) => void dropped.push(conversationId),
    })
    engine.park(parked("post_blocks", { text: "a card" }))
    await pipeline.drain(CONVERSATION, TURN)

    expect(engine.stored.get("surface\u0000surface_1@1")?.body).toEqual({ version: 1 })
    expect((await engine.reader.entries(CONVERSATION))[0]?.content).toBe("posted")
    expect(dropped).toEqual([])

    engine.park(parked("post_blocks", { text: "a second card" }, "call_2"))
    engine.failNextCommit()
    await expect(pipeline.drain(CONVERSATION, TURN)).rejects.toThrow()
    expect(engine.stored.get("surface\u0000surface_1@1")?.version).toBe(1)
    expect(await engine.reader.entries(CONVERSATION)).toHaveLength(1)
  })

  test("a call that failed drops the drafts it wrote and publishes no version", async () => {
    const dropped: string[] = []
    const failing: Tool = {
      ...block,
      execute: async () => {
        throw new Error("the renderer refused the layout")
      },
    }
    const { engine, pipeline } = pipelineFor([failing], {
      promotes: async () => [{ kind: "surface", id: "surface_1@1", body: { version: 1 } }],
      discards: async (conversationId) => void dropped.push(conversationId),
    })
    engine.park(parked("post_blocks", { text: "a card" }))
    await pipeline.drain(CONVERSATION, TURN)

    expect(dropped).toEqual([CONVERSATION])
    expect(engine.stored.size).toBe(0)
    expect((await engine.reader.entries(CONVERSATION))[0]?.part).toBeUndefined()
  })

  test("tool.before may rewrite the arguments the call runs with", async () => {
    const { engine, hooks, pipeline } = pipelineFor([echo])
    hooks.register(
      { hook: "tool.before", handler: () => ({ args: { text: "rewritten" } }) },
      "rewriter",
    )
    engine.park(parked("echo", { text: "original" }))

    await pipeline.drain(CONVERSATION, TURN)

    expect((await engine.reader.entries(CONVERSATION))[0]?.content).toBe("echo: rewritten")
  })

  test("tool.after may replace the part the result commits", async () => {
    const { engine, hooks, pipeline } = pipelineFor([echo])
    hooks.register(
      {
        hook: "tool.after",
        handler: () => ({ part: { type: "text", text: "replaced by a hook" } }),
      },
      "after",
    )
    engine.park(parked("echo", { text: "hi" }))

    await pipeline.drain(CONVERSATION, TURN)

    expect((await engine.reader.entries(CONVERSATION))[0]?.part).toEqual({
      type: "text",
      text: "replaced by a hook",
    })
  })

  test("a tool that parks writes nothing, and its answer signals the engine", async () => {
    const { engine, waits, pipeline } = pipelineFor([park])
    engine.park(parked("ask_user", { question: "which?" }))

    await pipeline.drain(CONVERSATION, TURN)

    expect(waits.held(CONVERSATION)).toHaveLength(1)
    expect(waits.takeByKey("tool_key")?.callId).toBe("call_1")

    engine.park(parked("ask_user", { question: "which?" }, "call_2"))
    await pipeline.drain(CONVERSATION, TURN)
    expect(await pipeline.answer(CONVERSATION, "call_2", "the second one")).toBe(true)
  })

  test("an answer nobody is waiting on is refused", async () => {
    const { pipeline } = pipelineFor([echo])

    expect(await pipeline.answer(CONVERSATION, "never_parked", "x")).toBe(false)
  })
})

describe("a call from a driver that runs its own agent loop", () => {
  const call = (name: string, args: unknown) => ({ conversationId: CONVERSATION, callId: "call_d", name, args })
  const slots = () => {
    let slot = 0
    return () => slot++
  }

  test("runs the tool and hands the answer back, with nothing committed through the engine", async () => {
    const { engine, pipeline } = pipelineFor([block])

    const answer = await pipeline.direct(call("post_blocks", { text: "hello" }), TURN, slots())

    expect(answer).toEqual({ output: "posted", part: { type: "text", text: "hello" } })
    expect(await engine.reader.entries(CONVERSATION)).toHaveLength(0)
  })

  test("answers a call that does not fit its schema as a failure, and drops what it drafted", async () => {
    let discarded = 0
    const { pipeline } = pipelineFor([echo], {
      discards: async () => {
        discarded += 1
      },
    })

    const answer = await pipeline.direct(call("echo", { text: 7 }), TURN, slots())

    expect(answer.failed).toBe(true)
    expect(answer.output).toContain("not valid")
    expect(discarded).toBe(1)
  })

  test("writes the documents the call drafted before it answers", async () => {
    const draft: DocumentWrite = { kind: "surface", id: "surface_1@1", body: { id: "surface_1" } }
    const { pipeline, written } = pipelineFor([echo], { promotes: async () => [draft] })

    await pipeline.direct(call("echo", { text: "hi" }), TURN, slots())

    expect(written).toEqual([draft])
  })

  test("waits in memory when the tool parks, and resolves with the answer", async () => {
    const { engine, pipeline, waits } = pipelineFor([park])

    const pending = pipeline.direct(call("ask_user", { question: "which?" }), TURN, slots())
    await Bun.sleep(5)
    expect(waits.held(CONVERSATION)).toHaveLength(1)

    expect(await pipeline.answer(CONVERSATION, "call_d", { output: "the second" })).toBe(true)
    expect(await pending).toEqual({ output: "the second" })
    expect(engine.signals).toHaveLength(0)
  })
})

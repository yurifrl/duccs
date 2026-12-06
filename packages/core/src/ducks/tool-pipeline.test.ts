import type { MessagePart, ParkedCall, Tool } from "@duck/contracts"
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
    name,
    args,
    afterCrash: "rerun",
  }
}

function pipelineFor(tools: readonly Tool[], options: { owner?: boolean } = {}) {
  const engine = scriptedEngine()
  const hooks = createHookBus({ log: quietLogger() })
  const waits = createWaitTable()
  const pipeline = createToolPipeline({
    engine,
    hooks,
    log: quietLogger(),
    waits,
    services: () => fakeServices(),
    tools: () => new Map(tools.map((tool) => [tool.name, tool])),
    owner: async () =>
      options.owner === false ? undefined : { spec: DUCK, mounts: { "/work": "/tmp/work" } },
    progress: () => {},
    promotes: async () => [],
  })
  return { engine, hooks, waits, pipeline }
}

describe("the tool pipeline", () => {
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

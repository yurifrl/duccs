import { describe, expect, test } from "bun:test"
import { type DocumentWrite, DuckSpecSchema, MAX_DUCK_CALL_DEPTH } from "@duck/contracts"

import { callContext, fakeCore } from "../test-support"
import { askDuck, askDuckParameters } from "./ask-duck"

const spec = (id: string, name: string): DocumentWrite => ({
  kind: "duck-spec",
  id,
  body: DuckSpecSchema.parse({
    id,
    name,
    title: "",
    description: "",
    color: "#fff",
    origin: "system",
    driver: "model",
    instructions: "You answer.",
    blind: false,
    skills: [],
    capabilities: [],
    caresAbout: [],
    routines: [],
    tabs: { types: [], max: 1 },
    limits: {
      maxTurns: 8,
      duckCallDepth: MAX_DUCK_CALL_DEPTH,
      turnTimeoutMs: 60_000,
      budgetUsd: 1,
      compaction: { reserveTokens: 1000, keepRecentTokens: 500 },
    },
  }),
})

describe("ask_duck", () => {
  test("asks the core for the call and parks on its own id", async () => {
    const core = fakeCore([spec("dana", "Dana")])
    const result = await askDuck.execute(
      { duckId: "dana", question: "Where does the router live?" },
      callContext(core, { duckId: "mira", conversationId: "room-1/mira", callId: "call-3" }),
    )

    expect(core.calls).toEqual([
      {
        roomId: "room-1",
        conversationId: "room-1/mira",
        duckId: "dana",
        question: "Where does the router live?",
        wait: "call-3",
      },
    ])
    expect(result.park).toEqual({ wait: "call-3" })
    expect(result.part).toEqual({ type: "text", text: "Asked Dana: Where does the router live?" })
    expect(result.output).toContain("room-1/mira>dana")
  })

  test("returns the core's refusal as the call's output, with nothing parked", async () => {
    const core = fakeCore()
    const result = await askDuck.execute(
      { duckId: "ghost", question: "Hello?" },
      callContext(core),
    )

    expect(result.output).toBe("No duck with id ghost is installed.")
    expect(result.park).toBeUndefined()
    expect(result.part).toBeUndefined()
  })

  test("refuses a call with no question before it runs", () => {
    expect(askDuckParameters.safeParse({ duckId: "dana" }).success).toBe(false)
    expect(askDuckParameters.safeParse({ duckId: "", question: "hi" }).success).toBe(false)
  })
})

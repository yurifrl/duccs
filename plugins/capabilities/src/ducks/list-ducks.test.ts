import { describe, expect, test } from "bun:test"
import { type DocumentWrite, DuckSpecSchema, MAX_DUCK_CALL_DEPTH } from "@duck/contracts"

import { callContext, fakeCore } from "../test-support"
import { listDucks } from "./list-ducks"

const spec = (id: string, name: string, title: string, description: string): DocumentWrite => ({
  kind: "duck-spec",
  id,
  body: DuckSpecSchema.parse({
    id,
    name,
    title,
    description,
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

describe("list_ducks", () => {
  test("lists each duck with its title and one-line description", async () => {
    const core = fakeCore([
      spec("dana", "Dana", "the reviewer", "Reads a diff for what it costs."),
      spec("mira", "Mira", "", ""),
    ])
    const result = await listDucks.execute({}, callContext(core, { duckId: "mira" }))

    expect(result.output).toBe(
      ["- Dana (dana) — the reviewer: Reads a diff for what it costs.", "- Mira (mira)"].join("\n"),
    )
  })

  test("skips a spec the room holds but cannot read", async () => {
    const core = fakeCore([
      spec("dana", "Dana", "", ""),
      { kind: "duck-spec", id: "broken", body: { nope: true } },
    ])
    const result = await listDucks.execute({}, callContext(core))
    expect(result.output).toBe("- Dana (dana)")
  })

  test("says so when the room has no ducks", async () => {
    const result = await listDucks.execute({}, callContext(fakeCore()))
    expect(result.output).toBe("This room has no other ducks.")
  })
})

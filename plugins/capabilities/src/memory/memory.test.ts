import { describe, expect, test } from "bun:test"
import { DuckMemorySchema } from "@duck/contracts"

import { callContext, fakeCore } from "../test-support"
import { forget, forgetParameters } from "./forget"
import { readMemory } from "./memory"
import { remember, rememberParameters } from "./remember"

describe("remember and forget", () => {
  test("keeps a fact in the duck's own document", async () => {
    const core = fakeCore()
    const ctx = callContext(core)

    const result = await remember.execute({ text: "The router lives in app/_layout.tsx" }, ctx)

    expect(result.output).toBe("Remembered (1 fact kept).")
    const memory = await readMemory(ctx)
    expect(memory).toEqual({
      duckId: "dana",
      entries: [expect.objectContaining({ text: "The router lives in app/_layout.tsx" })],
    })
    expect(DuckMemorySchema.safeParse(memory).success).toBe(true)
    expect(core.commits.at(-1)?.documents?.[0]?.kind).toBe("duck-memory")
  })

  test("keeps the same fact once", async () => {
    const core = fakeCore()
    const ctx = callContext(core)

    await remember.execute({ text: "One rule" }, ctx)
    const again = await remember.execute({ text: "One rule" }, ctx)

    expect(again.output).toBe("Already remembered.")
    expect((await readMemory(ctx)).entries).toHaveLength(1)
  })

  test("drops a fact by exact text, and says so when nothing matches", async () => {
    const core = fakeCore()
    const ctx = callContext(core)
    await remember.execute({ text: "One rule" }, ctx)
    await remember.execute({ text: "Another rule" }, ctx)

    const dropped = await forget.execute({ text: "One rule" }, ctx)
    expect(dropped.output).toBe("Dropped 1 fact.")
    expect((await readMemory(ctx)).entries.map((entry) => entry.text)).toEqual(["Another rule"])

    const missed = await forget.execute({ text: "One rule" }, ctx)
    expect(missed.output).toBe("Nothing matched, so nothing was dropped.")
  })

  test("drops a fact by id", async () => {
    const core = fakeCore()
    const ctx = callContext(core)
    await remember.execute({ text: "Kept" }, ctx)
    await remember.execute({ text: "Dropped" }, ctx)
    const target = (await readMemory(ctx)).entries.find((entry) => entry.text === "Dropped")

    const result = await forget.execute({ id: target?.id }, ctx)

    expect(result.output).toBe("Dropped 1 fact.")
    expect((await readMemory(ctx)).entries.map((entry) => entry.text)).toEqual(["Kept"])
  })

  test("reads an absent or unreadable document as no memories", async () => {
    const core = fakeCore([{ kind: "duck-memory", id: "dana", body: { nope: true } }])
    expect(await readMemory(callContext(core))).toEqual({ duckId: "dana", entries: [] })
  })

  test("wants exactly one of an id or a text", () => {
    expect(forgetParameters.safeParse({}).success).toBe(false)
    expect(forgetParameters.safeParse({ id: "a", text: "b" }).success).toBe(false)
    expect(forgetParameters.safeParse({ id: "a" }).success).toBe(true)
    expect(rememberParameters.safeParse({ text: "" }).success).toBe(false)
  })
})

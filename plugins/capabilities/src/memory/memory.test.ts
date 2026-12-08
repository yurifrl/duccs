import { describe, expect, test } from "bun:test"
import { DuckMemorySchema } from "@duck/contracts"

import { callContext, fakeCore } from "../test-support"
import { editMemory, editMemoryParameters } from "./edit"
import { forget, forgetParameters } from "./forget"
import { listMemories } from "./list"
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
      entries: [
        expect.objectContaining({ text: "The router lives in app/_layout.tsx", source: "learned" }),
      ],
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

  test("lists every memory with the id the other tools name it by", async () => {
    const core = fakeCore()
    const ctx = callContext(core)
    expect((await listMemories.execute({}, ctx)).output).toBe("You have no memories saved.")

    await remember.execute({ text: "One rule" }, ctx)
    await remember.execute({ text: "Another rule" }, ctx)
    const [first, second] = (await readMemory(ctx)).entries

    expect((await listMemories.execute({}, ctx)).output).toBe(
      `${first?.id}: One rule\n${second?.id}: Another rule`,
    )
  })

  test("rewrites one memory in place, and leaves who wrote it", async () => {
    const core = fakeCore([
      {
        kind: "duck-memory",
        id: "dana",
        body: {
          duckId: "dana",
          entries: [
            { id: "m1", text: "Use npm", at: 1, source: "manual" },
            { id: "m2", text: "Kept", at: 2, source: "learned" },
          ],
        },
      },
    ])
    const ctx = callContext(core)

    const result = await editMemory.execute({ id: "m1", text: "Use Bun" }, ctx)

    expect(result.output).toBe("Memory updated.")
    const { entries } = await readMemory(ctx)
    expect(entries.map((entry) => entry.text)).toEqual(["Use Bun", "Kept"])
    expect(entries[0]).toEqual(expect.objectContaining({ id: "m1", source: "manual" }))
    expect(entries[0]?.at).toBeGreaterThan(1)
    expect(entries[1]).toEqual({ id: "m2", text: "Kept", at: 2, source: "learned" })
  })

  test("changes nothing when the id is unknown or the text is the same", async () => {
    const core = fakeCore()
    const ctx = callContext(core)
    await remember.execute({ text: "One rule" }, ctx)
    const [only] = (await readMemory(ctx)).entries
    const commits = core.commits.length

    const missed = await editMemory.execute({ id: "nope", text: "x" }, ctx)
    const same = await editMemory.execute({ id: only?.id, text: "One rule" }, ctx)

    expect(missed.output).toBe("No memory has that id, so nothing changed.")
    expect(same.output).toBe("That memory already says this.")
    expect(core.commits).toHaveLength(commits)
    expect(editMemoryParameters.safeParse({ id: "a", text: "" }).success).toBe(false)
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

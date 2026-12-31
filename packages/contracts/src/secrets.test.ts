import { describe, expect, test } from "bun:test"

import { memorySecrets } from "./secrets"

describe("a store of provider keys", () => {
  test("holds one value per provider id, and says which ids it holds", async () => {
    const secrets = memorySecrets()

    expect(await secrets.available()).toBe(true)
    expect(await secrets.has("openrouter")).toBe(false)
    expect(await secrets.get("openrouter")).toBeUndefined()

    await secrets.set("openrouter", "sk-first")
    expect(await secrets.has("openrouter")).toBe(true)
    expect(await secrets.get("openrouter")).toBe("sk-first")

    await secrets.set("openrouter", "sk-second")
    expect(await secrets.get("openrouter")).toBe("sk-second")
    expect(await secrets.has("openai")).toBe(false)
  })

  test("forgets a value it is told to remove, and removing nothing is not an error", async () => {
    const secrets = memorySecrets({ openrouter: "sk-first" })

    await secrets.delete("openrouter")
    expect(await secrets.has("openrouter")).toBe(false)
    expect(await secrets.get("openrouter")).toBeUndefined()

    await secrets.delete("openrouter")
    expect(await secrets.has("openrouter")).toBe(false)
  })

  test("starts from the values it was seeded with, so a test can name the keys it wants present", async () => {
    const secrets = memorySecrets({ openrouter: "sk-first", google: "g-first" })

    expect(await secrets.get("google")).toBe("g-first")
    expect(await secrets.available()).toBe(true)
  })
})

import { afterEach, describe, expect, test } from "bun:test"

import {
  createModelCatalog,
  DEFAULT_REACTION_MODEL,
  REACTION_CHAIN,
  reactionModel,
} from "./model"

/** The key variables the chain's providers read; a test sets exactly the ones it wants present. */
const KEYS = ["OPENROUTER_API_KEY", "AIHUB_API_KEY", "WORK_AIHUB_API_KEY", "GEMINI_API_KEY"] as const

const saved = new Map<string, string | undefined>(KEYS.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

/** Leave no key set, then set the ones the test names, so "present" means only what it said. */
function onlyKeys(...present: readonly string[]): void {
  for (const key of KEYS) delete process.env[key]
  for (const key of present) process.env[key] = "test-key"
}

test("the model catalog resolves environment keys without exposing credential files", async () => {
  onlyKeys("AIHUB_API_KEY")
  const catalog = createModelCatalog()
  const provider = catalog.getProvider("aihub")!
  const original = provider.auth.apiKey!
  let visible: boolean | undefined
  catalog.setProvider({
    ...provider,
    auth: {
      apiKey: {
        ...original,
        async resolve(input) {
          visible = await input.ctx.fileExists(import.meta.path)
          return original.resolve(input)
        },
      },
    },
  })
  expect(await catalog.getAuth("aihub")).toMatchObject({ auth: { apiKey: "test-key" } })
  expect(visible).toBe(false)
})

describe("the reaction model chain", () => {
  test("starts at the default and names each model once", () => {
    expect(REACTION_CHAIN[0]).toEqual(DEFAULT_REACTION_MODEL)
    const names = REACTION_CHAIN.map((ref) => `${ref.provider}/${ref.model}`)
    expect(new Set(names).size).toBe(names.length)
  })

  test("has a catalog entry for every chain model, so a chain step is never a missing model", () => {
    const catalog = createModelCatalog()
    for (const ref of REACTION_CHAIN) {
      expect(catalog.getModel(ref.provider, ref.model), `${ref.provider}/${ref.model}`).toBeDefined()
    }
  })

  test("resolves to the first chain entry whose provider has a key", async () => {
    onlyKeys("OPENROUTER_API_KEY", "AIHUB_API_KEY")
    expect(await reactionModel(createModelCatalog())).toEqual(DEFAULT_REACTION_MODEL)

    // Without the gateway's key, the next entry whose key is present answers.
    onlyKeys("OPENROUTER_API_KEY")
    expect((await reactionModel(createModelCatalog())).model).toBe("deepseek/deepseek-v4-flash")

    // The gateway is read from either of its two key variables.
    onlyKeys("WORK_AIHUB_API_KEY")
    expect((await reactionModel(createModelCatalog())).provider).toBe("aihub")

    onlyKeys("GEMINI_API_KEY")
    expect((await reactionModel(createModelCatalog())).model).toBe("gemini-3.5-flash-lite")
  })

  test("says so when no provider in the chain has a key", async () => {
    onlyKeys()
    await expect(reactionModel(createModelCatalog())).rejects.toThrow(/no reaction model available/)
  })
})

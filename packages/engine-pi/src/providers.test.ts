import { afterEach, describe, expect, test } from "bun:test"

import { memorySecrets, type LogPort, type SecretStore } from "@duck/contracts"

import { createModelCatalog, type EngineModels } from "./model"
import { engineProviders } from "./providers"

/** The key variables the bundled providers read; a test sets exactly the ones it wants present. */
const KEYS = ["OPENROUTER_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"] as const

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
  for (const key of present) process.env[key] = "from-the-environment"
}

/** The engine's row for one provider, as the providers page receives it. */
async function rowOf(catalog: EngineModels, providerId: string) {
  const rows = await engineProviders(catalog).list()
  const row = rows.find((provider) => provider.id === providerId)
  if (row === undefined) throw new Error(`the engine lists no provider "${providerId}"`)
  return row
}

describe("a key saved in the store", () => {
  test("answers for a provider the environment gives no key to", async () => {
    onlyKeys()
    const catalog = createModelCatalog(memorySecrets({ openrouter: "sk-saved" }))

    expect(await catalog.getAuth("openrouter")).toMatchObject({ auth: { apiKey: "sk-saved" } })

    const row = await rowOf(catalog, "openrouter")
    expect(row.key).toEqual({ saved: true })
    expect(row.status.state).toBe("connected")
  })

  test("wins over the environment variable that would otherwise run the provider", async () => {
    onlyKeys("OPENROUTER_API_KEY")
    const catalog = createModelCatalog(memorySecrets({ openrouter: "sk-saved" }))

    expect(await catalog.getAuth("openrouter")).toMatchObject({ auth: { apiKey: "sk-saved" } })
  })

  test("is read on the call that needs it, so one saved while the app runs is used at once", async () => {
    onlyKeys()
    const secrets = memorySecrets()
    const catalog = createModelCatalog(secrets)

    expect(await catalog.getAuth("openrouter")).toBeUndefined()

    await secrets.set("openrouter", "sk-saved")
    expect(await catalog.getAuth("openrouter")).toMatchObject({ auth: { apiKey: "sk-saved" } })

    await secrets.delete("openrouter")
    expect(await catalog.getAuth("openrouter")).toBeUndefined()
  })
})

describe("a provider's key as its row says it", () => {
  test("names the environment variable the key in use came from", async () => {
    onlyKeys("OPENROUTER_API_KEY")
    const row = await rowOf(createModelCatalog(memorySecrets()), "openrouter")

    expect(row.key).toEqual({ saved: false, source: "OPENROUTER_API_KEY" })
    expect(row.status.state).toBe("connected")
  })

  test("says no key when neither the store nor the environment has one", async () => {
    onlyKeys()
    const row = await rowOf(createModelCatalog(memorySecrets()), "openrouter")

    expect(row.key).toEqual({ saved: false })
    expect(row.status.state).toBe("not-connected")
  })
})

/** A store this computer has but cannot read: the keychain is locked, or the platform took it away. */
function lockedSecrets(why: string): SecretStore {
  const refuse = async () => {
    throw new Error(why)
  }
  return { available: async () => true, has: refuse, get: refuse, set: refuse, delete: refuse }
}

/** The lines a catalog writes, so "once per provider" can be counted and read. */
function warnings(): { log: LogPort; lines: { message: string; data?: Record<string, unknown> }[] } {
  const lines: { message: string; data?: Record<string, unknown> }[] = []
  return {
    lines,
    log: {
      debug() {},
      info() {},
      warn(message, data) {
        lines.push({ message, data })
      },
      error() {},
    },
  }
}

describe("a key store that cannot be read", () => {
  test("leaves the provider to its environment key instead of failing every turn", async () => {
    onlyKeys("OPENROUTER_API_KEY")
    const catalog = createModelCatalog(lockedSecrets("the keychain is locked"), warnings().log)

    expect(await catalog.getAuth("openrouter")).toMatchObject({
      auth: { apiKey: "from-the-environment" },
    })

    const row = await rowOf(catalog, "openrouter")
    expect(row.key).toEqual({ saved: false, source: "OPENROUTER_API_KEY" })
    expect(row.status.state).toBe("connected")
  })

  test("warns once per provider, naming the provider and never the key", async () => {
    onlyKeys("OPENROUTER_API_KEY")
    const { log, lines } = warnings()
    const catalog = createModelCatalog(lockedSecrets("sensitive provider error: sk-secret"), log)

    await catalog.getAuth("openrouter")
    await catalog.getAuth("openrouter")
    await catalog.getAuth("openrouter")

    expect(lines).toHaveLength(1)
    expect(lines[0]?.data).toMatchObject({ providerId: "openrouter" })
    expect(JSON.stringify(lines)).not.toContain("from-the-environment")
    expect(JSON.stringify(lines)).not.toContain("sk-secret")
  })

  test("says nothing at all when every provider reads, so a healthy store is quiet", async () => {
    onlyKeys("OPENROUTER_API_KEY")
    const { log, lines } = warnings()
    const catalog = createModelCatalog(memorySecrets({ openrouter: "sk-saved" }), log)

    await catalog.getAuth("openrouter")

    expect(lines).toEqual([])
  })
})

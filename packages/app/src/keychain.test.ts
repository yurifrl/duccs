import { describe, expect, test } from "bun:test"
import { randomUUID } from "node:crypto"

import { keychainSecrets, type Keychain } from "./keychain"

/** A keychain that answers from a record and remembers every call, so no test touches the real one. */
function fakeKeychain(
  stored: Record<string, string> = {},
  refuse: string | undefined = undefined,
): { keychain: Keychain; calls: string[]; stored: Record<string, string> } {
  const calls: string[] = []
  const items = { ...stored }
  const guard = (call: string): void => {
    calls.push(call)
    if (refuse !== undefined) throw new Error(refuse)
  }
  return {
    calls,
    stored: items,
    keychain: {
      async get({ service, name }) {
        guard(`get ${service}/${name}`)
        return items[name] ?? null
      },
      async set({ service, name, value }) {
        guard(`set ${service}/${name}`)
        items[name] = value
      },
      async delete({ service, name }) {
        guard(`delete ${service}/${name}`)
        return delete items[name]
      },
    },
  }
}

describe("the keychain store", () => {
  test("keeps one secret per provider id under the app's own service", async () => {
    const { keychain, calls, stored } = fakeKeychain()
    const secrets = keychainSecrets(keychain)

    await secrets.set("openrouter", "sk-saved")

    expect(stored).toEqual({ openrouter: "sk-saved" })
    expect(await secrets.get("openrouter")).toBe("sk-saved")
    expect(await secrets.has("openrouter")).toBe(true)
    expect(calls).toEqual(["set ducc/openrouter", "get ducc/openrouter", "get ducc/openrouter"])
  })

  test("answers undefined for a key this computer never saved", async () => {
    const secrets = keychainSecrets(fakeKeychain().keychain)

    expect(await secrets.get("openrouter")).toBeUndefined()
    expect(await secrets.has("openrouter")).toBe(false)
  })

  test("takes a key out again, and removing one twice is not an error", async () => {
    const { keychain } = fakeKeychain({ openrouter: "sk-saved" })
    const secrets = keychainSecrets(keychain)

    await secrets.delete("openrouter")
    await secrets.delete("openrouter")

    expect(await secrets.has("openrouter")).toBe(false)
  })

  test("is available when the platform store answers at all", async () => {
    expect(await keychainSecrets(fakeKeychain().keychain).available()).toBe(true)
  })

  test("says it is unavailable when the platform has no store, instead of mining a key", async () => {
    const secrets = keychainSecrets(fakeKeychain({}, "no keychain on this computer").keychain)

    expect(await secrets.available()).toBe(false)
    await expect(secrets.get("openrouter")).rejects.toThrow(/no keychain on this computer/)
  })
})

/**
 * The one test that talks to the platform's own store (§11), off unless `DUCC_KEYCHAIN_REAL=1`: it
 * writes to the machine it runs on, and it is the only thing a fake cannot prove — that the store
 * this app asks for answers, keeps a secret and takes it back.
 */
describe.skipIf(process.env.DUCC_KEYCHAIN_REAL !== "1")("against the real keychain", () => {
  test("keeps a secret under a name of its own and takes it back out", async () => {
    const name = `ducc-test-${randomUUID()}`
    const secrets = keychainSecrets()

    expect(await secrets.available()).toBe(true)
    try {
      await secrets.set(name, "throwaway")
      expect(await secrets.get(name)).toBe("throwaway")

      await secrets.delete(name)
      expect(await secrets.has(name)).toBe(false)
    } finally {
      await secrets.delete(name).catch(() => undefined)
    }
  })
})

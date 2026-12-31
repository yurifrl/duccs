import { describe, expect, test } from "bun:test"

import { memorySecrets } from "@duck/contracts"

import { credentialStore } from "./credentials"

describe("the app's key store as pi's credential store", () => {
  test("reads the saved key as an api key credential", async () => {
    const store = credentialStore(memorySecrets({ openrouter: "sk-saved" }))

    expect(await store.read("openrouter")).toEqual({ type: "api_key", key: "sk-saved" })
    expect(await store.read("google")).toBeUndefined()
  })

  test("a change that answers nothing leaves the saved key alone and resolves it (§11)", async () => {
    const secrets = memorySecrets({ openrouter: "sk-saved" })
    const store = credentialStore(secrets)

    // pi's contract: `undefined` from the change means the entry stays as it was, not that it goes.
    const after = await store.modify("openrouter", async (current) => {
      expect(current).toEqual({ type: "api_key", key: "sk-saved" })
      return undefined
    })

    expect(after).toEqual({ type: "api_key", key: "sk-saved" })
    expect(await secrets.get("openrouter")).toBe("sk-saved")
  })

  test("a change that answers nothing when nothing was saved stays nothing", async () => {
    const secrets = memorySecrets()
    const store = credentialStore(secrets)

    expect(await store.modify("google", async () => undefined)).toBeUndefined()
    expect(await secrets.has("google")).toBe(false)
  })

  test("a change that answers a credential writes it to the store", async () => {
    const secrets = memorySecrets()
    const store = credentialStore(secrets)

    const written = await store.modify("google", async () => ({ type: "api_key", key: "g-new" }))

    expect(written).toEqual({ type: "api_key", key: "g-new" })
    expect(await secrets.get("google")).toBe("g-new")
  })

  test("takes a key away through delete, the one way pi drops a provider's credential (§11)", async () => {
    const secrets = memorySecrets({ openrouter: "sk-saved" })
    const store = credentialStore(secrets)

    await store.delete("openrouter")

    expect(await secrets.has("openrouter")).toBe(false)
    expect(await store.read("openrouter")).toBeUndefined()
  })
})

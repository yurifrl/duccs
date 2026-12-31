import { expect, test } from "bun:test"
import { randomBytes } from "node:crypto"
import { createModelCatalog, openPostgresStorage } from "@duck/engine-pi"
import { postgresFixture } from "@duck/engine-pi/testing"

import { deploymentKey, openPostgresSecrets } from "./postgres-secrets"
import { productionOptions } from "./production"

const database = process.env.DUCC_TEST_POSTGRES_URL
const random = () => randomBytes(32).toString("hex")

test("the deployment secret must be an independent key, and remote access needs HTTPS", () => {
  const env = { DATABASE_URL: "postgresql://localhost/ducc", DUCC_TOKEN: random() }
  expect(deploymentKey(undefined)).toBeUndefined()
  for (const bad of ["", "temporary", "0".repeat(63), "g".repeat(64), "0".repeat(65)]) {
    expect(() => deploymentKey(bad)).toThrow("DUCC_SECRETS_KEY")
  }
  expect(() => productionOptions({ ...env, DUCC_SECRETS_KEY: env.DUCC_TOKEN })).toThrow("separate")
  expect(() => productionOptions({ ...env, DUCC_SECRETS_KEY: random(), DUCC_ORIGIN: "http://ducc.example.org" })).toThrow("HTTPS")
})

test.skipIf(!database)("encrypted credentials change live, survive restart and remain bound to their provider", async () => {
  const fixture = await postgresFixture(database!)
  const key = deploymentKey(random())
  const first = random()
  const second = random()
  let db: Awaited<ReturnType<typeof openPostgresStorage>> | undefined
  try {
    db = await openPostgresStorage(fixture.url)
    const disabled = await openPostgresSecrets(db.host)
    expect(await disabled.available()).toBe(false)
    expect(await disabled.get("openai")).toBeUndefined()
    await expect(disabled.set("openai", first)).rejects.toThrow("DUCC_SECRETS_KEY")
    const store = await openPostgresSecrets(db.host, key)
    const models = createModelCatalog(store)
    const encrypted = async () => (await db!.host.get<{ sealed: Uint8Array }>(
      "SELECT sealed FROM ducc_provider_secrets WHERE provider = ?", "openai",
    ))!.sealed
    await store.set("openai", first)
    const original = Buffer.from(await encrypted())
    expect(original.includes(first)).toBe(false)
    await store.set("openai", first)
    expect(Buffer.from(await encrypted()).equals(original)).toBe(false)
    expect(await models.getAuth("openai")).toMatchObject({ auth: { apiKey: first } })
    await Promise.all([store.set("openai", second), store.set("openrouter", first)])
    await db.host.transaction(async () => {
      expect(await models.getAuth("openai")).toMatchObject({ auth: { apiKey: second } })
      expect(await store.get("openrouter")).toBe(first)
    })
    await db.host.close()
    db = await openPostgresStorage(fixture.url)
    await expect(openPostgresSecrets(db.host)).rejects.toThrow("DUCC_SECRETS_KEY")
    await expect(openPostgresSecrets(db.host, deploymentKey(random()))).rejects.toThrow("Cannot open")
    const restored = await openPostgresSecrets(db.host, key)
    expect(await restored.get("openai")).toBe(second)
    await restored.delete("openai")
    await restored.delete("openai")
    const after = await openPostgresSecrets(db.host, key)
    expect(await after.has("openai")).toBe(false)
    expect(await after.get("openrouter")).toBe(first)
    await db.host.run("UPDATE ducc_provider_secrets SET provider = ?", "openai")
    await expect(openPostgresSecrets(db.host, key)).rejects.toThrow("Cannot open")
  } finally {
    await db?.host.close()
    await fixture.close()
  }
}, 20000)

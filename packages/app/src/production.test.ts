import { expect, test } from "bun:test"
import { type WireEvent } from "@duck/contracts"
import { createLogger } from "@duck/core"
import { postgresFixture, scripted } from "@duck/engine-pi/testing"

import { productionBrowser } from "../scripts/production-browser"
import { productionOptions, startProduction } from "./production"

test("production refuses missing database configuration and ambiguous external access", () => {
  const local = { DATABASE_URL: "postgresql://127.0.0.1:5432/ducc" }
  expect(() => productionOptions({})).toThrow("DATABASE_URL")
  expect(() => productionOptions({ ...local, DUCC_MODE: "local" })).toThrow("DUCC_MODE")
  expect(() => productionOptions({ ...local, DUCC_PORT: "65536" })).toThrow("DUCC_PORT")
  const exposed = { ...local, DUCC_HOST: "0.0.0.0" }
  expect(() => productionOptions(exposed)).toThrow("DUCC_ORIGIN")
  expect(() => productionOptions({ ...exposed, DUCC_ORIGIN: "https://example.org/file" })).toThrow("DUCC_ORIGIN")
  expect(() => productionOptions({
    ...exposed, DUCC_ORIGIN: "http://example.org", DUCC_AUTH_MODE: "token", DUCC_TOKEN: crypto.randomUUID(),
  })).toThrow("HTTPS")
  const remote = { ...exposed, DUCC_ORIGIN: "https://example.org" }
  expect(() => productionOptions(remote)).toThrow("DUCC_TOKEN")
  expect(productionOptions({ ...remote, DUCC_TOKEN: crypto.randomUUID() }).address.origin).toBe(remote.DUCC_ORIGIN)
  const credentials = { DUCC_USERNAME: "reader", DUCC_PASSWORD: crypto.randomUUID() }
  expect(() => productionOptions({ ...local, DUCC_USERNAME: "reader" })).toThrow()
  expect(() => productionOptions({ ...local, ...credentials, DUCC_AUTH_MODE: "token" })).toThrow("DUCC_AUTH_MODE")
  expect(() => productionOptions({ ...local, ...credentials, DUCC_TOKEN: credentials.DUCC_PASSWORD })).toThrow()
  expect(() => productionOptions({ ...remote, DUCC_TOKEN: crypto.randomUUID() + "\n" })).toThrow("DUCC_TOKEN")
  const key = "a5".repeat(32)
  expect(() => productionOptions({ ...local, ...credentials, DUCC_PASSWORD: key, DUCC_SECRETS_KEY: key }))
    .toThrow("DUCC_PASSWORD")
  const first = productionOptions(local)
  expect(first.address.hostname).toBe("127.0.0.1")
  expect(first.token).not.toBe(productionOptions(local).token)
})

const database = process.env.DUCC_TEST_POSTGRES_URL

test.skipIf(!database)("production settings and files survive reconnect and restart without exposing text in snapshots", async () => {
  const fixture = await postgresFixture(database!)
  const { models, model } = scripted()
  const events: WireEvent[] = []
  const id = "a".repeat(64)
  async function open() {
    const options = productionOptions({ DATABASE_URL: fixture.url, DUCC_PORT: "0" })
    const app = await startProduction({
      appVersion: "1.0.0", bundled: [],
      release: { id, files: [new File(["<head></head>"], id + "/index.html")] },
    }, {
      ...options,
      log: createLogger({ sink() {} }), models,
    })
    try {
      const link = await productionBrowser(app.url, options.token, event => events.push(event))
      return { app, link, async close() { link.close(); await app.stop() } }
    } catch (error) {
      await app.stop()
      throw error
    }
  }
  let running: Awaited<ReturnType<typeof open>> | undefined
  try {
    running = await open()
    const { link, app } = running
    const defaults = await link.request("settings.get", {})
    if (!defaults.ok) throw new Error("Missing default settings")
    const settings = { ...defaults.payload, defaultModel: model }
    expect((await link.request("settings.set", { settings })).ok).toBe(true)
    expect(await link.request("settings.set", {
      settings: defaults.payload, key: { provider: model.provider, value: "rejected" },
    })).toMatchObject({ ok: false, error: { code: "forbidden" } })
    const channel = await link.request("room.create", { name: "Writing" })
    if (!channel.ok) throw new Error("Could not create a room")
    const roomId = channel.payload.id
    const draft = await link.request("library.create", { roomId, name: "draft.md" })
    if (!draft.ok) throw new Error("Could not create a draft")
    const text = crypto.randomUUID()
    const key = { roomId, id: draft.payload.id }
    expect((await link.request("library.write", {
      ...key, text, expectedVersion: draft.payload.version,
    })).ok).toBe(true)
    await app.core.idle()
    await running.close()
    running = await open()
    expect(await running.link.request("settings.get", {})).toEqual({ ok: true, payload: settings })
    expect(await running.link.request("library.read", key)).toMatchObject({ ok: true, payload: { text } })
    const snapshots = events.filter(event => event.type === "snapshot")
    expect(snapshots.length).toBeGreaterThanOrEqual(2)
    const latest = snapshots.at(-1)!.payload
    expect(latest.storageMode).toBe("production")
    expect(latest.home).toBeUndefined()
    expect(latest.definitionFolder).toBeUndefined()
    expect(latest.documents.some(doc => doc.kind === "library-file")).toBe(true)
    expect(JSON.stringify(events)).not.toContain(text)
    expect(JSON.stringify(events)).not.toContain("library-content")
  } finally {
    try {
      await running?.close()
    } finally {
      await fixture.close()
    }
  }
}, 20_000)

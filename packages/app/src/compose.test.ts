import { afterEach, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { memorySecrets, type Settings } from "@duck/contracts"
import { start, type Running } from "./compose"

/** The key variables the reaction chain's providers read, cleared so only a saved key can answer. */
const KEYS = ["OPENROUTER_API_KEY", "AIHUB_API_KEY", "WORK_AIHUB_API_KEY", "GEMINI_API_KEY"] as const

const saved = new Map<string, string | undefined>(KEYS.map((key) => [key, process.env[key]]))

/** A client the core can answer, for a test that reads its replies (§11). */
const CLIENT = { id: "compose-test", send: () => {}, snapshot: async () => {} }

const folders: string[] = []
const running: Running[] = []

beforeAll(() => {
  for (const key of KEYS) delete process.env[key]
})

afterEach(async () => {
  for (const app of running.splice(0)) await app.stop()
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

/** Starts the app on a throwaway data folder, with the store the test hands it (§11). */
async function appWith(keys: Record<string, string>): Promise<Running> {
  const folder = mkdtempSync(join(tmpdir(), "ducc-compose-"))
  folders.push(folder)
  const app = await start({ dataDir: folder, secrets: memorySecrets(keys) })
  running.push(app)
  return app
}

describe("the store the app starts on", () => {
  test("answers for a provider the environment gives no key to, before a turn runs", async () => {
    const app = await appWith({ aihub: "sk-saved" })

    const listed = await app.core.commands.handle("providers.list", {}, CLIENT)
    expect(listed.payload).toMatchObject({
      providers: expect.arrayContaining([
        expect.objectContaining({
          id: "aihub",
          key: { saved: true },
          status: expect.objectContaining({ state: "connected" }),
        }),
      ]),
    })
  })

  test("writes a key the sheet sent into that store, and the file keeps settings only (§11)", async () => {
    const secrets = memorySecrets()
    const folder = mkdtempSync(join(tmpdir(), "ducc-compose-"))
    folders.push(folder)
    const app = await start({ dataDir: folder, secrets })
    running.push(app)

    const read = await app.core.commands.handle("settings.get", {}, CLIENT)
    const settings = read.payload as Settings
    const written = await app.core.commands.handle(
      "settings.set",
      { settings, key: { provider: "openrouter", value: "sk-typed-into-the-sheet" } },
      CLIENT,
    )

    expect(written.handled).toBe(true)
    expect(await secrets.get("openrouter")).toBe("sk-typed-into-the-sheet")
    expect(readFileSync(app.core.paths.settingsFile, "utf8")).not.toContain("sk-typed-into-the-sheet")
  })
})

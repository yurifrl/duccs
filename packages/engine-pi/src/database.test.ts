import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context"
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { openEngineStorage, tablesOf } from "./database"

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

function scratch(): string {
  const folder = mkdtempSync(join(tmpdir(), "duck-db-"))
  folders.push(folder)
  return folder
}

describe("the one connection", () => {
  // Two ducks that answer at the same time read and commit at the same time. The engine's storage is written against
  // an adapter that queues a transaction behind the one that is open; one that started inside it instead lost its
  // savepoint when the first committed, and the engine shut itself down.
  test("an engine transaction that arrives while another is open waits for it", async () => {
    const storage = await openEngineStorage(join(scratch(), "duck.db"))
    const engine = tablesOf(storage).storage

    // A read of one document is a transaction of its own. Start a second one at every point of the first.
    for (let ticks = 0; ticks < 40; ticks += 1) {
      const first = engine.document(1 as never, "current", BACKGROUND_CONTEXT)
      for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve()
      const second = engine.document(2 as never, "current", BACKGROUND_CONTEXT)
      await expect(Promise.all([first, second])).resolves.toBeDefined()
    }
    await storage.host.close()
  })
})

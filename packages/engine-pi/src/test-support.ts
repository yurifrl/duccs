import { SQL } from "bun"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { EngineConfig, EngineInput, LiveCall, ParkedCall, ToolSpec } from "@duck/contracts"
import { createModels } from "@earendil-works/pi-ai/models"
import { type FauxProviderHandle, fauxProvider } from "@earendil-works/pi-ai/providers/faux"
import { z } from "zod"

import { createEngine, type EngineHandle } from "./adapter"
import { openEngineStorage } from "./database"
import type { EngineModels } from "./model"
import { postgresAddress } from "./postgres"

/** The one tool every test configures: it echoes its text, and never runs in the engine (§5). */
export const echo: ToolSpec = {
  name: "echo",
  description: "Repeat the text back",
  parameters: z.object({ text: z.string() }),
  afterCrash: "interrupt",
}

/** One scripted catalog, its faux provider, and the ref that names the model it serves (§5). */
export interface ScriptedCatalog {
  readonly faux: FauxProviderHandle
  readonly models: EngineModels
  readonly model: EngineConfig["model"]
}

const folders: string[] = []

/** A fresh data folder for one test, removed with the rest when the test file finishes. */
export function scratch(): string {
  const folder = mkdtempSync(join(tmpdir(), "duck-engine-"))
  folders.push(folder)
  return folder
}

/** Remove the folders this file made; a test file calls it from `afterEach`. */
export function dropFolders(): void {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
}

/** A model catalog served by scripted responses, and the ref that names its one model. */
export function scripted(options?: { tokensPerSecond?: number }): ScriptedCatalog {
  const faux = fauxProvider(options)
  const models = createModels()
  models.setProvider(faux.provider)
  return {
    faux,
    models,
    model: { provider: faux.provider.id, model: faux.getModel().id },
  }
}

/** A turn that carries words and no picture. */
export function words(text: string): EngineInput {
  return { text, pictures: [] }
}

/** One conversation's system text, tools and model (§5). */
export function config(
  model: EngineConfig["model"],
  tools: readonly ToolSpec[] = [echo],
): EngineConfig {
  return { system: "You are a duck.", tools: [...tools], model }
}

/**
 * The engine's own notification that one conversation committed (§5). Counting revisions means a change that lands
 * between a check and a wait is never missed, so nothing here waits on a clock.
 */
export function changes(engine: EngineHandle, conversationId: string) {
  let count = 0
  let waiting: (() => void) | undefined
  engine.watch(conversationId, () => {
    count += 1
    waiting?.()
  })
  return {
    at: (): number => count,
    next: (since: number): Promise<void> => {
      const { promise, resolve } = Promise.withResolvers<void>()
      const check = (): void => {
        if (count !== since) {
          resolve()
          return
        }
        waiting = check
      }
      check()
      return promise
    },
  }
}

/** The call a turn parked, which is what the core runs the tool for (§5). */
export async function parkedCalls(
  engine: EngineHandle,
  conversationId: string,
): Promise<ParkedCall[]> {
  const revisions = changes(engine, conversationId)
  for (;;) {
    const since = revisions.at()
    const calls = await engine.reader.pending(conversationId)
    if (calls.length > 0) return calls
    await revisions.next(since)
  }
}

/** The calls a turn has already asked for, waited for before their tool tasks parked (§5). */
export async function callStarted(
  engine: EngineHandle,
  conversationId: string,
): Promise<readonly LiveCall[]> {
  const revisions = changes(engine, conversationId)
  for (;;) {
    const since = revisions.at()
    const turn = await engine.reader.live(conversationId)
    if (turn.calls.length > 0) return turn.calls
    await revisions.next(since)
  }
}

/** An engine over the data folder's one database file (§12). */
export async function open(folder: string, models: EngineModels): Promise<EngineHandle> {
  const storage = await openEngineStorage(join(folder, "duck.db"))
  return createEngine({ storage, models })
}

/** A disposable schema per PostgreSQL test. Never clear a database shared with another suite. */
export async function postgresFixture(url: string) {
  const connection = postgresAddress(url)
  const schema = "engine_test_" + crypto.randomUUID().replaceAll("-", "")
  const admin = new SQL(connection)
  try {
    await admin.unsafe(`CREATE SCHEMA ${schema}`)
    connection.searchParams.set("search_path", schema)
    return {
      url: connection.href,
      admin,
      async close() {
        try {
          await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`)
        } finally {
          await admin.close()
        }
      },
    }
  } catch (error) {
    await admin.close()
    throw error
  }
}

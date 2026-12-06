import { afterEach, describe, expect, test } from "bun:test"

import type { EngineConfig } from "@duck/contracts"

import { createEngine, openEngineStorage } from "./adapter"
import { addOpenAICompatible, createModelCatalog } from "./model"
import { config, dropFolders, echo, parkedCalls, scratch } from "./test-support"

/**
 * The real-provider check (§13): the same engine calls a model over the network instead of the scripted provider, so the
 * provider path, its streaming partials and a real tool call are exercised once against a live gateway. It skips unless
 * `AIHUB_API_KEY` is set, because a check that needs credentials never blocks the ordinary suite.
 */
const key = process.env.AIHUB_API_KEY
const live = key === undefined ? describe.skip : describe

afterEach(dropFolders)

const gateway = {
  provider: process.env.AIHUB_PROVIDER ?? "aihub",
  model: process.env.AIHUB_MODEL ?? "deepseek-v4.1-flash-1017",
  baseUrl: process.env.AIHUB_BASE_URL ?? "https://aihub-gateway.fbrai.dev/v1",
}

const model: EngineConfig["model"] = { provider: gateway.provider, model: gateway.model }

/** One live catalog: the gateway's models, its key read from the environment (§11). */
function gatewayCatalog() {
  const models = createModelCatalog()
  addOpenAICompatible(models, {
    id: gateway.provider,
    baseUrl: gateway.baseUrl,
    apiKeys: ["AIHUB_API_KEY"],
    models: [{ id: gateway.model, contextWindow: 128_000, maxTokens: 2_048 }],
  })
  return models
}

live("a real provider", () => {
  test("streams the answer into the live view before the turn ends", async () => {
    const storage = await openEngineStorage(`${scratch()}/duck.db`, { prefix: "pi" })
    const engine = await createEngine({ storage, models: gatewayCatalog() })
    const room = "room-1:duck-1"

    const seen: string[] = []
    const revisions: Promise<void>[] = []
    engine.watch(room, () => {
      // The port's notification carries no payload, so the reader is asked what the turn shows right now (§5).
      revisions.push(
        engine.reader.live(room).then((view) => {
          seen.push(view.text)
        }),
      )
    })

    await engine.configure(room, config(model, []))
    await engine.submit(
      room,
      "Explain in one paragraph of about 120 words how a bicycle derailleur works. Prose only, no lists.",
      "ref-1",
    )
    await engine.reader.idle(room)
    await Promise.all(revisions)

    const entries = await engine.reader.entries(room)
    const answer = entries.find((entry) => entry.kind === "assistant")?.content ?? ""
    expect(answer.length).toBeGreaterThan(120)

    const growing = seen.filter((text) => text.length > 0)
    // The live view answered mid-turn at least once, and never tore: every frame is the answer so far (§5). How many
    // frames a stream yields depends on the provider's speed, so the count is asserted where it is scripted.
    expect(growing.length).toBeGreaterThan(0)
    expect(growing.filter((text) => !answer.startsWith(text))).toEqual([])

    await engine.close()
  }, 180_000)

  test("a real tool call parks, is answered, and the model carries on", async () => {
    const storage = await openEngineStorage(`${scratch()}/duck.db`, { prefix: "pi" })
    const engine = await createEngine({ storage, models: gatewayCatalog() })
    const room = "room-1:duck-1"

    await engine.configure(room, config(model, [echo]))
    await engine.submit(
      room,
      "Call the echo tool exactly once with the text 'ping', then reply with one short sentence saying you did.",
      "ref-1",
    )
    const parked = await parkedCalls(engine, room)

    expect(parked).toHaveLength(1)
    expect(parked[0]?.name).toBe("echo")
    expect(parked[0]?.args).toEqual({ text: "ping" })

    await engine.commit({
      conversation: room,
      entry: { kind: "tool-result", callId: parked[0]?.callId, content: "ping echoed back" },
    })
    await engine.reader.idle(room)

    const entries = await engine.reader.entries(room)
    expect(entries.map((entry) => entry.kind)).toEqual([
      "user",
      "assistant",
      "tool-result",
      "assistant",
    ])
    expect(entries[2]?.content).toBe("ping echoed back")
    expect((entries[3]?.content ?? "").length).toBeGreaterThan(0)

    await engine.close()
  }, 180_000)
})

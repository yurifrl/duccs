import { describe, expect, test } from "bun:test"
import {
  type CatalogBlock,
  type ConversationEntry,
  type CoreServices,
  DuckSpecSchema,
  type DuckInput,
  type Engine,
  PluginManifestSchema,
} from "@duck/contracts"
import register from "./index"
import manifest from "../plugin.json"

const SPEC = DuckSpecSchema.parse({
  id: "duck-1",
  name: "Dana",
  title: "Dana",
  description: "",
  color: "#fff",
  origin: "system",
  driver: "model",
  instructions: "You watch the router.",
  blind: false,
  skills: [],
  capabilities: [],
  caresAbout: ["src/**"],
  routines: [],
  tabs: { names: {} },
  limits: {
    maxTurns: 8,
    duckCallDepth: 2,
    turnTimeoutMs: 60_000,
    budgetUsd: 1,
    compaction: { reserveTokens: 1000, keepRecentTokens: 500 },
  },
})

/** The core as the driver uses it: the turn port records its input and answers with entries. */
function fakeCore(entries: ConversationEntry[] = []) {
  const turns: DuckInput[] = []
  const engine = {} as Engine
  const services: CoreServices = {
    ids: {
      drivers: [],
      tools: [],
      capabilities: [],
      ducks: [],
      renderers: [],
      tabTypes: [],
      triggers: [],
      promptSections: [],
      saveTargets: [],
      marketSources: [],
      hooks: [],
      tasks: [],
    },
    engine,
    watch: {} as CoreServices["watch"],
    ducks: {} as CoreServices["ducks"],
    tabs: {
      open: async (input) => ({
        id: `tab_${input.duckId}_${input.type}`,
        roomId: input.roomId,
        duckId: input.duckId,
        type: input.type,
        title: input.type,
      }),
    },
    harness: {
      open: async () => ({
        system: "",
        tools: [],
        mounts: {},
        call: async () => ({ output: "" }),
        say: () => {},
      }),
    },
    turns: {
      async run(input) {
        turns.push(input)
        return entries
      },
    },
    pages: { file: () => "", page: () => "", publish: () => {}, preview: () => ({ kind: "site", url: "" }) },
    // The driver reads the turn port and nothing else; every other port is a stub it never calls (§2).
    surfaces: {} as CoreServices["surfaces"],
    paths: {} as CoreServices["paths"],
    state: {} as CoreServices["state"],
    commands: {} as CoreServices["commands"],
    save: {} as CoreServices["save"],
    skills: {} as CoreServices["skills"],
    market: {} as CoreServices["market"],
    plugins: {} as CoreServices["plugins"],
    renderers: {} as CoreServices["renderers"],
    tabTypes: {} as CoreServices["tabTypes"],
    unload: () => {},
  }
  return { services, turns }
}

const INPUT = (overrides: Partial<DuckInput> = {}): DuckInput => ({
  spec: SPEC,
  roomId: "room-1",
  conversationId: "conv-1",
  instruction: "the router changed",
  digest: "you said the retry loop was fine",
  blind: false,
  ...overrides,
})

describe("the model driver", () => {
  test("carries a manifest the host accepts", () => {
    const parsed = PluginManifestSchema.safeParse(manifest)
    expect(parsed.success).toBe(true)
    expect(manifest.id).toBe("driver-model")
  })

  test("registers the model driver and the base rules", () => {
    const registrations = register(fakeCore().services)
    expect(registrations.drivers?.map((driver) => driver.id)).toEqual(["model"])
    const [rules] = registrations.promptSections ?? []
    expect(rules?.id).toBe("base-rules")
    expect(rules?.order).toBeLessThan(0)
    expect(rules?.text.length).toBeGreaterThan(0)
  })

  test("admits one turn with the input as it stands and returns the parts it wrote", async () => {
    const block: CatalogBlock = {
      type: "data-warning",
      data: { level: "warn", text: "the retry loop spins" },
    }
    const input = INPUT()
    const { services, turns } = fakeCore([
      { id: "e1", kind: "assistant", content: "Look at the retry loop." },
      { id: "e2", kind: "tool-result", content: "posted", part: block },
    ])
    const [driver] = register(services).drivers ?? []
    const parts = await driver!.run(input)

    expect(turns).toEqual([input])
    expect(parts).toEqual([{ type: "text", text: "Look at the retry loop." }, block])
  })

  test("a turn that wrote nothing leaves the room untouched", async () => {
    const [driver] = register(fakeCore().services).drivers ?? []
    expect(await driver!.run(INPUT())).toEqual([])
  })

  test("drops a part the contracts do not accept", async () => {
    const [driver] = register(
      fakeCore([
        { id: "e1", kind: "message", content: "", part: { type: "nonsense" } },
        { id: "e2", kind: "message", content: "", part: { type: "text", text: "kept" } },
      ]).services,
    ).drivers ?? []
    expect(await driver!.run(INPUT())).toEqual([{ type: "text", text: "kept" }])
  })
})

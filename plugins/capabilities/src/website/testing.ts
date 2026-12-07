import type { DocumentWrite } from "@duck/contracts"

import { fakePageCore, type FakePageCore } from "../html/testing"
import { WebsiteCapabilityConfigSchema } from "./config"

/**
 * A duck that knows the `website` capability, seeded as the `duck-spec` document
 * the core's roster parses (§3), so a test proves the site a duck shows is the
 * one its own sheet grants.
 */
export function siteDuck(config: unknown): DocumentWrite {
  return {
    kind: "duck-spec",
    id: "dana",
    body: {
      id: "dana",
      name: "Dana",
      title: "the walker",
      description: "",
      color: "#2e6a4e",
      origin: "custom",
      driver: "model",
      instructions: "",
      blind: false,
      skills: [],
      capabilities: [{ id: "website", config }],
      caresAbout: [],
      routines: [],
      tabs: { types: [], max: 1 },
      limits: {
        maxTurns: 1,
        duckCallDepth: 0,
        turnTimeoutMs: 1000,
        budgetUsd: 0,
        compaction: { reserveTokens: 0, keepRecentTokens: 0 },
      },
    },
  }
}

/**
 * A core whose duck knows this site, and whose tool calls carry the same config
 * the host hands a tool the duck's sheet granted (§3).
 */
export function siteCore(config: unknown): FakePageCore {
  const parsed = WebsiteCapabilityConfigSchema.parse(config)
  const core = fakePageCore([siteDuck(parsed)])
  return {
    ...core,
    context(overrides = {}) {
      return core.context({ config: parsed, ...overrides })
    },
  }
}

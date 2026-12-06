import { describe, expect, test } from "bun:test"
import {
  CATALOG_COMPONENT_NAMES,
  type Capability,
  type PromptSection,
  type Tool,
  PluginManifestSchema,
  PLUGIN_REGISTRATION_KINDS,
} from "@duck/contracts"

import register, { CAPABILITIES, PROMPT_SECTIONS } from "./index"
import manifest from "../plugin.json"

const registered = register()
const TOOLS: Tool[] = CAPABILITIES.flatMap((capability) => capability.tools)

describe("the capabilities plugin", () => {
  test("carries a manifest the host accepts", () => {
    const parsed = PluginManifestSchema.safeParse(manifest)
    expect(parsed.success).toBe(true)
    expect(manifest.id).toBe("capabilities")
  })

  test("registers only kinds the host knows", () => {
    for (const kind of Object.keys(registered)) {
      expect(PLUGIN_REGISTRATION_KINDS).toContain(kind as (typeof PLUGIN_REGISTRATION_KINDS)[number])
    }
  })

  test("registers the four capabilities built so far", () => {
    expect(CAPABILITIES.map((capability) => capability.id)).toEqual([
      "blocks",
      "ask",
      "ducks",
      "memory",
    ])
    expect(registered.capabilities).toBe(CAPABILITIES)
  })

  test("gives every capability a well-formed shape and a prompt section of its own", () => {
    for (const capability of CAPABILITIES) {
      expect(capability.id.length).toBeGreaterThan(0)
      expect(capability.tools.length).toBeGreaterThan(0)
      expect(capability.promptSection.length).toBeGreaterThan(0)
      expect(["real", "recorded", "refused"]).toContain(capability.replay)
    }
  })

  test("leaves every tool to its capability, never also a flat table", () => {
    expect(registered.tools).toBeUndefined()

    const names = TOOLS.map((tool) => tool.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names.sort()).toEqual([
      "ask_duck",
      "ask_user",
      "forget",
      "list_ducks",
      "post_block",
      "remember",
    ])
  })

  test("gives every tool a schema the engine validates before the call runs", () => {
    for (const tool of TOOLS) {
      expect(typeof tool.description).toBe("string")
      expect(tool.description.length).toBeGreaterThan(0)
      expect(typeof tool.parameters.safeParse).toBe("function")
      expect(["rerun", "interrupt"]).toContain(tool.afterCrash)
    }
  })

  test("registers one prompt section per capability, in the same order", () => {
    expect(PROMPT_SECTIONS).toHaveLength(CAPABILITIES.length)
    PROMPT_SECTIONS.forEach((section: PromptSection, index: number) => {
      expect(section.id).toBe(`capability-${CAPABILITIES[index]?.id}`)
      expect(section.text).toBe(CAPABILITIES[index]?.promptSection)
    })
    const orders = PROMPT_SECTIONS.map((section) => section.order)
    expect([...orders].sort((a, b) => a - b)).toEqual(orders)
    expect(registered.promptSections).toBe(PROMPT_SECTIONS)
  })

  test("the blocks prompt is the blocks capability's section", () => {
    const blocks = CAPABILITIES.find((capability: Capability) => capability.id === "blocks")
    expect(blocks?.promptSection).toContain(CATALOG_COMPONENT_NAMES[0])
  })

  test("each tool is typed as a Tool the engine can run", () => {
    for (const tool of TOOLS) {
      const asTool: Tool = tool
      expect(typeof asTool.execute).toBe("function")
    }
  })
})

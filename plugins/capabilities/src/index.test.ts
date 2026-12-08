import { describe, expect, test } from "bun:test"
import {
  CATALOG_COMPONENT_NAMES,
  type Capability,
  type Tool,
  PluginManifestSchema,
  PLUGIN_REGISTRATION_KINDS,
} from "@duck/contracts"

import manifest from "../plugin.json"
import register from "./index"
import { fakeCore } from "./test-support"

const registered = register(fakeCore().services)
const CAPABILITIES: Capability[] = registered.capabilities ?? []
const PROMPT_SECTIONS = registered.promptSections ?? []
const TOOLS: Tool[] = CAPABILITIES.flatMap((capability) => capability.tools)

/** The capabilities whose prompt section every duck reads the same way. */
const STATIC = CAPABILITIES.filter((capability) => typeof capability.promptSection === "string")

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

  test("registers every built-in capability the lifecycle needs", () => {
    const ids = CAPABILITIES.map((capability) => capability.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ["blocks", "ask", "ducks", "memory", "workspace", "files.read", "shell"]) {
      expect(ids).toContain(id)
    }
    for (const id of ["docs", "save", "mcp", "html", "website", "markdown"]) {
      expect(ids).toContain(id)
    }
    // `canvas` is built over the host's renderers, so it arrives with the static ones (§3, §6).
    expect(ids).toContain("canvas")
  })

  test("gives every capability a shape the sheet can render", () => {
    for (const capability of CAPABILITIES) {
      expect(capability.id.length).toBeGreaterThan(0)
      expect(capability.description.length).toBeGreaterThan(0)
      expect(capability.tools.length).toBeGreaterThan(0)
      expect(typeof capability.configSchema.safeParse).toBe("function")
      expect(["real", "recorded", "refused"]).toContain(capability.replay)
    }
  })

  test("leaves every tool to its capability, never also a flat table", () => {
    expect(registered.tools).toBeUndefined()

    const names = TOOLS.map((tool) => tool.name)
    expect(names.length).toBeGreaterThanOrEqual(requiredTools.length)
    for (const name of requiredTools) expect(names).toContain(name)
    expect(new Set(names).size).toBe(names.length)
  })

  test("gives every tool a schema the engine validates before the call runs", () => {
    for (const tool of TOOLS) {
      expect(tool.name.length).toBeGreaterThan(0)
      expect(tool.description.length).toBeGreaterThan(0)
      expect(typeof tool.parameters.safeParse).toBe("function")
      expect(["rerun", "interrupt"]).toContain(tool.afterCrash)
    }
  })

  test("registers one prompt section per static capability, in the same order", () => {
    expect(PROMPT_SECTIONS.map((section) => section.id)).toEqual(
      STATIC.map((capability) => `capability-${capability.id}`),
    )
    PROMPT_SECTIONS.forEach((section, index) => {
      expect(section.text).toBe(STATIC[index]?.promptSection as string)
    })

    const orders = PROMPT_SECTIONS.map((section) => section.order)
    expect([...orders].sort((a, b) => a - b)).toEqual(orders)
    expect(registered.promptSections).toBe(PROMPT_SECTIONS)

    // A config-shaped section is the core's to resolve, so it is absent here rather than empty.
    for (const capability of CAPABILITIES) {
      if (typeof capability.promptSection === "function") {
        expect(typeof capability.promptSection({})).toBe("string")
        expect(PROMPT_SECTIONS.some((section) => section.id === `capability-${capability.id}`)).toBe(
          false,
        )
      }
    }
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

/** The tool names §5 gives the app, so a rename or a dropped capability fails this suite. */
const requiredTools = [
  "post_block",
  "ask_user",
  "ask_duck",
  "list_ducks",
  "remember",
  "list_memories",
  "edit_memory",
  "forget",
  "read",
  "write",
  "edit",
  "list",
  "search",
  "read_file",
  "list_files",
  "search_files",
  "bash",
  "docs_fetch",
  "docs_quote",
  "save",
  "mcp_call",
  "canvas_create",
  "canvas_patch",
  "canvas_read",
]

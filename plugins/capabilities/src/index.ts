import type {
  Capability,
  CoreServices,
  PluginRegistrations,
  PromptSection,
} from "@duck/contracts"

import { askCapability } from "./ask"
import { blocksCapability } from "./blocks"
import { createCanvasCapability } from "./canvas"
import { docsCapability } from "./docs"
import { ducksCapability } from "./ducks"
import { filesReadCapability } from "./files-read"
import { htmlCapability } from "./html"
import { markdownCapability } from "./markdown"
import { mcpCapability } from "./mcp"
import { memoryCapability } from "./memory"
import { saveCapability } from "./save"
import { shellCapability } from "./shell"
import { websiteCapability } from "./website"
import { workspaceCapability } from "./workspace"

/** Every capability whose row reads the same whoever ducks hold it, in prompt-section order. */
const BUILT_IN: Capability[] = [
  blocksCapability,
  askCapability,
  ducksCapability,
  memoryCapability,
  htmlCapability,
  websiteCapability,
  markdownCapability,
  workspaceCapability,
  filesReadCapability,
  shellCapability,
  docsCapability,
  saveCapability,
  mcpCapability,
]

/**
 * Every capability this plugin ships (§3): the built-ins, then `canvas`, which draws
 * with the renderer a duck's own config names and so is built over the renderers the
 * host registered rather than importing one of their plugins (§2, §6).
 */
export function capabilitiesFor(services: CoreServices): Capability[] {
  return [...BUILT_IN, createCanvasCapability(services.renderers)]
}

/**
 * The prompt sections that read the same for every duck, after the base rules `driver-model`
 * registers. A capability whose section its own config shapes — `canvas` above all — is
 * resolved by the core per duck, so it carries no entry here (§3).
 */
export function promptSectionsFor(capabilities: readonly Capability[]): PromptSection[] {
  return capabilities.flatMap((capability, index) =>
    typeof capability.promptSection === "string"
      ? [{ id: `capability-${capability.id}`, order: 100 + index, text: capability.promptSection }]
      : [],
  )
}

/** The tab type an explainer duck's text tab carries; the render plugins own the canvas ones (§6). */
const TAB_TYPES: PluginRegistrations["tabTypes"] = [{ id: "markdown", title: "Notes" }]

/**
 * The module the host calls (§2): registrations as data, and nothing else. The tools register
 * through their capability alone, so this plugin lists no `tools` table of its own.
 */
export default function register(services: CoreServices): PluginRegistrations {
  const capabilities = capabilitiesFor(services)
  return {
    capabilities,
    promptSections: promptSectionsFor(capabilities),
    tabTypes: TAB_TYPES,
  }
}

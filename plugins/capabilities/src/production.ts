import { MARKDOWN_TAB_TYPE, type Capability, type CoreServices, type PluginRegistrations, type PromptSection } from "@duck/contracts"

import { askCapability } from "./ask"
import { blocksCapability } from "./blocks"
import { createCanvasCapability } from "./canvas"
import { docsCapability } from "./docs"
import { ducksCapability } from "./ducks"
import { markdownCapability } from "./markdown"
import { memoryCapability } from "./memory"
import { websiteCapability } from "./website"

/** The same conversation and page tools are available to both hosts, in prompt order. */
export const CHAT_CAPABILITIES = [blocksCapability, askCapability, ducksCapability, memoryCapability] as const
export const PAGE_CAPABILITIES = [websiteCapability, markdownCapability] as const

/**
 * The prompt sections that read the same for every duck, after the base rules `driver-model`
 * registers. A capability whose section its own config shapes — especially `canvas` — is
 * resolved by the core per duck, so it carries no entry here (§3).
 */
export function promptSectionsFor(capabilities: readonly Capability[]): PromptSection[] {
  return capabilities.flatMap((capability, index) =>
    typeof capability.promptSection === "string"
      ? [{ id: `capability-${capability.id}`, order: 100 + index, text: capability.promptSection }]
      : [],
  )
}

export function registrationsFor(capabilities: Capability[]): PluginRegistrations {
  return {
    capabilities,
    promptSections: promptSectionsFor(capabilities),
    tabTypes: [{ id: MARKDOWN_TAB_TYPE, title: "Notes" }],
  }
}

/** The server imports only tools that work without host paths, processes or a page publisher. */
export default function register(services: CoreServices): PluginRegistrations {
  return registrationsFor([
    ...CHAT_CAPABILITIES,
    ...PAGE_CAPABILITIES,
    docsCapability,
    createCanvasCapability(services.renderers),
  ])
}

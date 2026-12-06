import type { Capability, PluginRegistrations, PromptSection } from "@duck/contracts"

import { askCapability } from "./ask"
import { blocksCapability } from "./blocks"
import { ducksCapability } from "./ducks"
import { memoryCapability } from "./memory"

/** Every built-in capability this plugin ships, in the order their prompt sections are read. */
export const CAPABILITIES: Capability[] = [
  blocksCapability,
  askCapability,
  ducksCapability,
  memoryCapability,
]

/** One prompt section per capability, after the base rules `driver-model` registers. */
export const PROMPT_SECTIONS: PromptSection[] = CAPABILITIES.map((capability, index) => ({
  id: `capability-${capability.id}`,
  order: 100 + index,
  text: capability.promptSection,
}))

/**
 * The module the host calls (§2): registrations as data, and nothing else. The tools register
 * through their capability alone, so this plugin lists no `tools` table of its own.
 */
export default function register(): PluginRegistrations {
  return {
    capabilities: CAPABILITIES,
    promptSections: PROMPT_SECTIONS,
  }
}

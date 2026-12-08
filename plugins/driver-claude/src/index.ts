import type { CoreServices, PluginRegistrations } from "@duck/contracts"

import { createClaudeDriver } from "./driver"
import { claudeProvider } from "./providers"

/**
 * The Claude agent driver (§2, §3): the plugin registers the loop and the provider that names it. A
 * duck whose model's provider is `claude` runs its turn on the Claude Agent SDK instead of the
 * bundled engine. The duck is the same spec — the same prompt, the same capabilities, the same
 * tools — only the agent loop that drives it changes.
 */
export default function register(services: CoreServices): PluginRegistrations {
  return { drivers: [createClaudeDriver(services)], providers: [claudeProvider(services)] }
}

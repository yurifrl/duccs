import type { CoreServices, PluginRegistrations } from "@duck/contracts"

import { createClaudeDriver } from "./driver"

/**
 * The Claude agent driver (§2, §3): a duck whose `driver` is `claude-agent` runs its turn on the
 * Claude Agent SDK instead of the bundled engine. The duck is the same spec — the same prompt, the
 * same capabilities, the same tools — only the agent loop that drives it changes.
 */
export default function register(services: CoreServices): PluginRegistrations {
  return { drivers: [createClaudeDriver(services)] }
}

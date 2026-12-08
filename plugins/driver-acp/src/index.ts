import type { CoreServices, PluginRegistrations } from "@duck/contracts"

import { createAcpDriver } from "./driver"
import { createPool } from "./pool"
import { createAcpSource } from "./providers"
import { createUsageTask } from "./usage"

/**
 * The ACP agent driver (§2, §3): the plugin registers the loop an ACP agent runs a turn with, the
 * provider source that lists the agents a person added, and the task that asks those agents how
 * they spend their plan. A duck whose model names one of those agents runs its turn in that agent
 * instead of the bundled engine — the same spec, the same prompt, the same tools, another loop.
 */
export default function register(services: CoreServices): PluginRegistrations {
  const pool = createPool()
  return {
    drivers: [createAcpDriver(services, pool)],
    providers: [createAcpSource(services, pool)],
    tasks: [createUsageTask()],
  }
}

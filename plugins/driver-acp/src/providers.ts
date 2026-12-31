import {
  type CoreServices,
  type CustomAgent,
  type Provider,
  type ProviderSource,
  type ProviderStatus,
  requireLocalPaths,
} from "@duck/contracts"

import { ACP_PROVIDER_SOURCE_ID, configuredAgents, seenFacts } from "./agents"
import { ACP_DRIVER_ID } from "./driver"
import type { AgentPool } from "./pool"

/**
 * The sentence every agent's status line carries (§3, decision 5): the protocol cannot stop an agent
 * from using tools of its own, so the row says what the app can and cannot check. It is exported
 * because it is the page's sentence, not this source's, and it must not be written twice.
 */
export const OWN_TOOLS_NOTE = "it may use tools of its own, which the app cannot check"

/**
 * The ACP agents the person added, as providers (§3): one provider per agent, its id the id a duck's
 * model names, its driver the one this plugin runs turns with. A row can only report what it already
 * knows — the models and version a turn saw, the usage answer the task heard — because listing a
 * provider is called on every turn and must start no process and make no request.
 */
export function createAcpSource(services: CoreServices, pool: AgentPool): ProviderSource {
  const paths = requireLocalPaths(services)
  return {
    id: ACP_PROVIDER_SOURCE_ID,
    async list(): Promise<Provider[]> {
      const agents = configuredAgents(paths)
      return Promise.all(agents.map((agent) => row(services, pool, agent)))
    },
    async restart(providerId?: string): Promise<void> {
      await pool.restart(providerId)
    },
  }
}

/** One agent as the providers page sees it (§3). */
async function row(services: CoreServices, pool: AgentPool, agent: CustomAgent): Promise<Provider> {
  const facts = await seenFacts(services.state, agent.id)
  return {
    id: agent.id,
    name: agent.name,
    driver: ACP_DRIVER_ID,
    status: statusOf(agent, pool),
    models: facts.models ?? [],
    ...(facts.version === undefined ? {} : { version: { version: facts.version } }),
    ...(facts.usage === undefined ? {} : { usage: facts.usage }),
    custom: true,
  }
}

/**
 * What the agent can do right now (§3): on this computer and running, on it but not started this
 * run, or not on it at all. Nothing here starts something to find out.
 */
function statusOf(agent: CustomAgent, pool: AgentPool): ProviderStatus {
  if (Bun.which(agent.command) === null) {
    return { state: "not-downloaded", line: `\`${agent.command}\` is not on this computer, so ${OWN_TOOLS_NOTE}` }
  }
  if (pool.live(agent.id)) {
    return { state: "connected", line: `running on this computer, and ${OWN_TOOLS_NOTE}` }
  }
  return { state: "not-connected", line: `on this computer, not started in this run; ${OWN_TOOLS_NOTE}` }
}

import { methods } from "@agentclientprotocol/sdk"
import { type CustomAgent, type ProjectPaths, requireLocalPaths, type TaskDefinition } from "@duck/contracts"

import { configuredAgents, rememberAgent } from "./agents"
import { askOnce, onText, openRuntime } from "./runtime"

/** How often an agent's usage command may run (§3): a plan's balance, not a turn's work. */
const EVERY_MS = 300_000
/** How long one usage answer gets before its agent is cancelled and its process ended (§3). */
const ANSWER_MS = 60_000

/**
 * The usage answers of the agents that have a usage command (§3): each is asked in a session of its
 * own, in a process of its own that ends as soon as it has answered, and the last answer is kept for
 * the provider's row. The row starts nothing, so this task is the only place usage is ever asked;
 * ending the plugin ends the agents it started.
 */
export function createUsageTask(): TaskDefinition {
  return {
    id: "acp-usage",
    start(services, state) {
      const paths = requireLocalPaths(services)
      const sweep = async (): Promise<void> => {
        for (const agent of configuredAgents(paths)) {
          if (agent.usageCommand === undefined) continue
          const answer = await asked(agent, agent.usageCommand, paths.ducks).catch(() => "")
          if (answer !== "") await rememberAgent(state, agent.id, { usage: answer })
        }
      }
      const timer = setInterval(() => void sweep(), EVERY_MS)
      void sweep()
      return () => {
        clearInterval(timer)
      }
    },
  }
}

/** One agent's answer to its usage command, as the text it said (§3). */
async function asked(agent: CustomAgent, command: string, cwd: ProjectPaths["ducks"]): Promise<string> {
  const runtime = await openRuntime(agent, cwd)
  try {
    const session = await runtime.agent.request(methods.agent.session.new, { cwd, mcpServers: [] })
    const said: string[] = []
    const stop = onText(runtime, session.sessionId, (text) => said.push(text))
    try {
      await askOnce(runtime, agent.name, session.sessionId, command, ANSWER_MS)
    } finally {
      stop()
    }
    return said.join("").trim()
  } finally {
    await runtime.stop()
  }
}

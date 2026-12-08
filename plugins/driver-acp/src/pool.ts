import type { CustomAgent } from "@duck/contracts"

import { openRuntime, type AgentRuntime } from "./runtime"

/**
 * The agent processes one plugin started (§3): a turn reuses the process its last turn started, so
 * an agent that keeps its own context is not spawned per turn, and "Restart agents" is the one way
 * to end them. One agent keeps one process per folder, so two ducks never share the folder the
 * agent was started in.
 */
export interface AgentPool {
  /** One agent's runtime in one folder, started if this is the first turn that asked for it (§3). */
  open(agent: CustomAgent, cwd: string): Promise<AgentRuntime>
  /** Whether an agent has a live connection right now: what its status line says (§3). */
  live(agentId: string): boolean
  /** Ends one agent's processes, or every one of them; the next turn starts its own (§3). */
  restart(agentId?: string): Promise<void>
  /** Ends every process this plugin started, for the app's own exit (§3). */
  stop(): Promise<void>
}

/**
 * The key one process is remembered under: the agent and the folder it was started in. The
 * separator cannot appear in either, so no pair of them reads as another pair.
 */
function keyOf(agent: CustomAgent, cwd: string): string {
  return `${agent.id}\u0000${cwd}`
}

export function createPool(): AgentPool {
  const running = new Map<string, AgentRuntime>()
  const starting = new Map<string, Promise<AgentRuntime>>()
  let watched = false

  /** The group of every process still running, killed as the app's own process leaves (§3). */
  function killOnExit(): void {
    if (watched) return
    watched = true
    process.once("exit", () => {
      for (const runtime of running.values()) {
        try {
          process.kill(-runtime.group, "SIGKILL")
        } catch {
          // The group is already gone; there is nothing left to take along.
        }
      }
    })
  }

  async function stopAll(): Promise<void> {
    const ending = [...running.values()]
    running.clear()
    for (const runtime of ending) await runtime.stop()
  }

  /** Ends the processes of one agent, every folder it was started in (§3). */
  async function stopAgent(agentId: string): Promise<void> {
    const prefix = `${agentId}\u0000`
    for (const [key, runtime] of running) {
      if (!key.startsWith(prefix)) continue
      running.delete(key)
      await runtime.stop()
    }
  }

  async function open(agent: CustomAgent, cwd: string): Promise<AgentRuntime> {
    const key = keyOf(agent, cwd)
    const live = running.get(key)
    if (live !== undefined && live.alive()) return live
    running.delete(key)
    const begun = starting.get(key)
    if (begun !== undefined) return begun
    killOnExit()
    const opening = openRuntime(agent, cwd)
      .then((runtime) => {
        running.set(key, runtime)
        return runtime
      })
      .finally(() => starting.delete(key))
    starting.set(key, opening)
    return opening
  }

  return {
    open,
    live: (agentId) => [...running].some(([key, runtime]) => key.startsWith(`${agentId}\u0000`) && runtime.alive()),
    async restart(agentId) {
      if (agentId === undefined) {
        await stopAll()
        return
      }
      await stopAgent(agentId)
    },
    stop: stopAll,
  }
}

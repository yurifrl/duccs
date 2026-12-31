import { mkdirSync } from "node:fs"
import { join } from "node:path"

import {
  methods,
  type AgentCapabilities,
  type LoadSessionRequest,
  type NewSessionRequest,
  type PromptResponse,
  type SessionConfigOption,
  type SystemPromptMode,
} from "@agentclientprotocol/sdk"
import {
  requireLocalPaths,
  turnText,
  type CoreServices,
  type CustomAgent,
  type DuckDriver,
  type DuckInput,
  type HarnessTurn,
  type MessagePart,
  type ProjectPaths,
} from "@duck/contracts"

import { choicesOf, configuredAgents, modelOption, modelsOf, rememberAgent } from "./agents"
import type { AgentPool } from "./pool"
import { askOnce, onText, type AgentRuntime } from "./runtime"
import { serveTools, TOOL_SERVER_NAME } from "./tools"

/** The id this plugin's driver registers as; every provider its source lists names it (§3). */
export const ACP_DRIVER_ID = "acp"

/** Where one conversation's session is kept, so the next turn on it resumes instead of starting over (§3). */
function sessionKey(conversationId: string): string {
  return `acp:session:${conversationId}`
}

/** One conversation's session on the agent (§3). */
interface Session {
  id: string
  /** Whether the conversation starts here, which is the only turn a message may carry the instructions on (§3). */
  fresh: boolean
  /** The configuration the session offers, which is where the model list comes from (§3). */
  options: SessionConfigOption[] | null | undefined
}

/** Where a duck's instructions go, decided for every agent the same way (§3, decision 6). */
type Placement = { where: "session"; mode: SystemPromptMode } | { where: "message" }

/**
 * A duck's turn on an ACP agent (§3).
 *
 * The core resolves the duck exactly as it does for the bundled engine — the prompt, the tools, the
 * mounts — and this driver hands the turn to the agent the duck's model names. The agent's own loop
 * runs it: the app offers no file and no terminal access, refuses every permission request, and gives
 * the agent nothing but the duck's tools, over loopback, for the length of the turn. What the agent
 * says comes back as parts, shown live as they arrive and returned at the end.
 */
export function createAcpDriver(services: CoreServices, pool: AgentPool): DuckDriver {
  const paths = requireLocalPaths(services)
  return {
    id: ACP_DRIVER_ID,
    async run(input): Promise<MessagePart[]> {
      const turn = await services.harness.open(input)
      const agent = agentOf(paths, input)
      const cwd = cwdFor(paths, input, turn.mounts)
      const runtime = await pool.open(agent, cwd)
      if (runtime.capabilities.mcpCapabilities?.http !== true) {
        throw new Error(
          `"${agent.name}" cannot reach the duck's tools: it does not take them over HTTP, which every ACP agent must`,
        )
      }

      const parts: MessagePart[] = []
      const tools = await serveTools(turn, (part) => parts.push(part))
      try {
        const placement = placementFor(runtime.capabilities)
        const session = await openSession(services, runtime, turn, input, cwd, tools.url, placement)
        await pickModel(runtime, session, turn.model?.model)
        await ask(runtime, agent.name, session, promptText(turn, input, placement, session), parts, turn, input)
        const seen = modelsOf(session.options)
        await rememberAgent(services.state, agent.id, {
          ...(runtime.info?.version === undefined ? {} : { version: runtime.info.version }),
          ...(seen.length === 0 ? {} : { models: seen }),
        })
        return parts
      } finally {
        await tools.close()
      }
    },
  }
}

/** The agent the duck's model names, or the line that says why there is none (§3). */
function agentOf(paths: Pick<ProjectPaths, "settingsFile">, input: DuckInput): CustomAgent {
  const provider = input.spec.model?.provider
  if (provider === undefined) {
    throw new Error("the duck names no model, so there is no agent to run its turn")
  }
  const agent = configuredAgents(paths).find((configured) => configured.id === provider)
  if (agent === undefined) {
    throw new Error(`"${provider}" is not a custom ACP agent: add it again, or give the duck another model`)
  }
  return agent
}

/**
 * Where the agent runs this turn (§3): the work folder the duck earned, or a folder of its own, so
 * the app never hands an agent a directory it did not make for ducks.
 */
function cwdFor(paths: Pick<ProjectPaths, "ducks">, input: DuckInput, mounts: Record<string, string>): string {
  const work = mounts["/work"]
  if (work !== undefined) return work
  const own = join(paths.ducks, input.spec.id)
  mkdirSync(own, { recursive: true })
  return own
}

/**
 * Where the duck's instructions go (§3, decision 6): the protocol's system prompt when the agent
 * advertises one — replacing its own persona when it takes that mode, appended otherwise — and the
 * first message of the conversation when it does not.
 */
function placementFor(capabilities: AgentCapabilities): Placement {
  const system = capabilities.sessionCapabilities?.systemPrompt
  if (system === undefined || system === null) return { where: "message" }
  const override = system.mode?.override
  return { where: "session", mode: override === undefined || override === null ? "append" : "override" }
}

/** What this turn says to the agent, which carries the instructions only where they belong (§3). */
function promptText(turn: HarnessTurn, input: DuckInput, placement: Placement, session: Session): string {
  const said = turnText(input)
  return placement.where === "message" && session.fresh ? `${turn.system}\n\n${said}` : said
}

/**
 * This conversation's session on the agent (§3): the one it held before when the agent still has it,
 * a new one otherwise. A session the agent no longer knows starts the conversation again rather than
 * failing every turn on it from then on.
 */
async function openSession(
  services: CoreServices,
  runtime: AgentRuntime,
  turn: HarnessTurn,
  input: DuckInput,
  cwd: string,
  url: string,
  placement: Placement,
): Promise<Session> {
  const key = sessionKey(input.conversationId)
  const base: NewSessionRequest = {
    cwd,
    mcpServers: [{ type: "http", name: TOOL_SERVER_NAME, url, headers: [] }],
    ...(placement.where === "session"
      ? { systemPrompt: { mode: placement.mode, content: [{ type: "text", text: turn.system }] } }
      : {}),
  }
  const held = await services.state.get<string>(key)
  if (held !== undefined && runtime.capabilities.loadSession === true) {
    try {
      const load: LoadSessionRequest = { sessionId: held, ...base }
      const loaded = await runtime.agent.request(methods.agent.session.load, load)
      return { id: held, fresh: false, options: loaded.configOptions }
    } catch {
      await services.state.delete(key)
    }
  }
  const created = await runtime.agent.request(methods.agent.session.new, base)
  await services.state.set(key, created.sessionId)
  return { id: created.sessionId, fresh: true, options: created.configOptions }
}

/**
 * Sets the model the duck's model names (§3): only when the session offers that id, so an agent with
 * its own ideas about models keeps its default instead of being sent one it never heard of.
 */
async function pickModel(runtime: AgentRuntime, session: Session, named: string | undefined): Promise<void> {
  const selector = modelOption(session.options)
  if (named === undefined || selector === undefined) return
  if (!choicesOf(selector).some((choice) => choice.value === named)) return
  await runtime.agent.request(methods.agent.session.setConfigOption, {
    sessionId: session.id,
    configId: selector.id,
    value: named,
  })
}

/**
 * Runs the turn and collects what the agent says (§3): every text chunk is a part, shown in the room
 * as it arrives and returned at the end. A turn that ends any way but `end_turn` is an error with one
 * line; what an agent says about a provider refusing stays text, because that is what it is.
 */
async function ask(
  runtime: AgentRuntime,
  name: string,
  session: Session,
  text: string,
  parts: MessagePart[],
  turn: HarnessTurn,
  input: DuckInput,
): Promise<void> {
  const stop = onText(runtime, session.id, (said) => {
    const part: MessagePart = { type: "text", text: said }
    parts.push(part)
    turn.say(part)
  })
  let answer: PromptResponse
  try {
    answer = await askOnce(runtime, name, session.id, text, input.spec.limits.turnTimeoutMs)
  } finally {
    stop()
  }
  if (answer.stopReason !== "end_turn") {
    throw new Error(`"${name}" ended the turn as "${answer.stopReason}"`)
  }
}

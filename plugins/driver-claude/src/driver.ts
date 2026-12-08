import { randomUUID } from "node:crypto"

import { createSdkMcpServer, query, type Query, tool } from "@anthropic-ai/claude-agent-sdk"
import type { CoreServices, DuckDriver, DuckInput, HarnessTool, HarnessTurn, MessagePart } from "@duck/contracts"
import type { z } from "zod"

/** The id a plugin driver carries for the Claude agent; the `claude` provider names it (§3). */
export const CLAUDE_DRIVER_ID = "claude-agent"

/**
 * Where the driver leaves the models the account answered with, so the provider list shows them
 * without opening a session (§3).
 */
export const CLAUDE_MODELS_KEY = "models"

/** The name of the in-process tool server; the SDK exposes each tool as `mcp__<server>__<tool>`. */
const SERVER = "duck"

/** The SDK's entry point, as a parameter so a test drives the driver with a scripted run. */
export type RunQuery = typeof query

/**
 * A duck's turn on the Claude Agent SDK (§3, §5).
 *
 * The core resolves the duck exactly as it does for the bundled engine and hands over the prompt
 * and the tools; this driver gives them to the SDK's agent loop. The duck's tools reach the model
 * through an in-process tool server whose handlers call back into the core, so a block, a canvas
 * version or a question lands in the room the same way whichever loop asked for it. The SDK's own
 * file, shell and web tools stay off: a duck reaches files through its own capabilities.
 *
 * The SDK signs in the way it does by default: `ANTHROPIC_API_KEY` when it is set, otherwise the
 * Claude login already on the machine. The session it opens is kept per conversation, so the duck
 * remembers the room across turns.
 */
export function createClaudeDriver(services: CoreServices, run: RunQuery = query): DuckDriver {
  return {
    id: CLAUDE_DRIVER_ID,
    async run(input): Promise<MessagePart[]> {
      const turn = await services.harness.open(input)
      const parts: MessagePart[] = []
      const sessionKey = `session:${input.conversationId}`
      const resume = await services.state.get<string>(sessionKey)
      const abort = new AbortController()
      const deadline = setTimeout(() => abort.abort(), input.spec.limits.turnTimeoutMs)
      const work = turn.mounts["/work"]

      try {
        const stream = run({
          prompt: promptOf(input),
          options: {
            systemPrompt: turn.system,
            tools: [],
            mcpServers: { [SERVER]: toolServer(turn, parts) },
            allowedTools: turn.tools.map((offered) => `mcp__${SERVER}__${offered.name}`),
            permissionMode: "dontAsk",
            // The duck's prompt and tools come from its spec, not from this machine's Claude settings.
            settingSources: [],
            maxTurns: input.spec.limits.maxTurns,
            abortController: abort,
            ...(work === undefined ? {} : { cwd: work }),
            ...(resume === undefined ? {} : { resume }),
            // The provider that chose this driver also chose the model; without one the agent's default.
            ...(turn.model === undefined ? {} : { model: turn.model.model }),
          },
        })
        for await (const message of stream) {
          if (message.type === "system" && message.subtype === "init") {
            await services.state.set(sessionKey, message.session_id)
          } else if (message.type === "assistant") {
            for (const block of message.message.content) {
              if (block.type !== "text" || block.text.trim() === "") continue
              const part: MessagePart = { type: "text", text: block.text }
              parts.push(part)
              turn.say(part)
            }
          } else if (message.type === "result" && message.subtype !== "success") {
            throw new Error(`the Claude agent ended the turn without an answer (${message.subtype})`)
          }
        }
        await rememberModels(services, stream)
      } finally {
        clearTimeout(deadline)
      }
      return parts
    },
  }
}

/** What the turn is about: the instruction, and the room's digest for a duck that is shown it (§3). */
function promptOf(input: DuckInput): string {
  return input.blind || input.digest === "" ? input.instruction : `${input.digest}\n\n${input.instruction}`
}

/**
 * Leaves the models the account answered with for the provider list, once per turn: what the agent
 * says it can run is the only honest list, and the next turn costs nothing to read (§3).
 */
async function rememberModels(services: CoreServices, session: Query): Promise<void> {
  const models = await session.supportedModels().catch(() => [])
  if (models.length === 0) return
  await services.state.set(
    CLAUDE_MODELS_KEY,
    models.map((model) => ({ id: model.value, name: model.displayName })),
  )
}

/**
 * The duck's tools as one in-process tool server. Each handler runs the call through the core and
 * keeps the part it produced, in the order the turn made them.
 */
function toolServer(turn: HarnessTurn, parts: MessagePart[]) {
  return createSdkMcpServer({
    name: SERVER,
    tools: turn.tools.flatMap((offered) => {
      const shape = shapeOf(offered)
      if (shape === undefined) return []
      return [
        tool(offered.name, offered.description, shape, async (args) => {
          const answer = await turn.call({ callId: `call_${randomUUID()}`, name: offered.name, args })
          if (answer.part !== undefined) parts.push(answer.part)
          return {
            content: [{ type: "text" as const, text: answer.output }],
            ...(answer.failed === true ? { isError: true } : {}),
          }
        }),
      ]
    }),
  })
}

/**
 * The fields of a tool's argument object, which is what the SDK registers a tool with. Every tool
 * in the app takes an object; one that does not cannot be offered to this agent and is left out.
 */
function shapeOf(offered: HarnessTool): Record<string, z.ZodTypeAny> | undefined {
  const shape = (offered.parameters as { shape?: unknown }).shape
  return typeof shape === "object" && shape !== null ? (shape as Record<string, z.ZodTypeAny>) : undefined
}

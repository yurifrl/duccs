import { randomUUID } from "node:crypto"
import { appendFileSync } from "node:fs"

import {
  agent,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  type AgentCapabilities,
  type McpServer,
  type SessionConfigOption,
  type StopReason,
} from "@agentclientprotocol/sdk"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

/**
 * A real ACP agent on a real pipe, so the driver's tests exercise the protocol instead of a stand-in
 * that could pass while the wire did not. What it does is scripted by `DUCK_ACP_FIXTURE`, and every
 * request it answers is appended to `DUCK_ACP_LOG`, so a test can check what the driver actually sent
 * rather than what it meant to send.
 */
export interface FixtureScript {
  /** Whether it advertises `sessionCapabilities.systemPrompt` (§3, decision 6). */
  systemPrompt?: boolean
  /** Whether it advertises `mcpCapabilities.http`; off, a turn cannot reach the duck's tools (§3). */
  http?: boolean
  /** Whether it advertises `loadSession`, so a stored session can be resumed (§3). */
  loadSession?: boolean
  /** The models its `model` config option offers; none leaves it without one (§3). */
  models?: { value: string; name: string }[]
  /** The texts it says, one `agent_message_chunk` each (§3). */
  reply?: string[]
  /** Whether it asks permission before saying anything, as an agent about to touch a file does (§3). */
  permission?: boolean
  /**
   * Whether it calls the duck's first tool over the MCP server the driver gave it (§3). The tools a
   * test offers take a `text` string, which is what the fixture sends.
   */
  useTool?: boolean
  /** The stop reason it answers with; anything but `end_turn` is a turn the driver must call failed. */
  stopReason?: StopReason
  /** Whether it waits for `session/cancel` instead of answering, so the turn's deadline is what ends it. */
  hang?: boolean
}

interface Held {
  promptCount: number
  servers: McpServer[]
}

function scriptOf(): FixtureScript {
  const raw = process.env.DUCK_ACP_FIXTURE
  return raw === undefined || raw === "" ? {} : (JSON.parse(raw) as FixtureScript)
}

function capabilities(script: FixtureScript): AgentCapabilities {
  return {
    loadSession: script.loadSession === true,
    mcpCapabilities: { http: script.http !== false, sse: false },
    sessionCapabilities:
      script.systemPrompt === true ? { systemPrompt: { mode: { override: {} } } } : {},
  }
}

function configOptions(script: FixtureScript): SessionConfigOption[] | null {
  const models = script.models
  if (models === undefined || models.length === 0) return null
  return [
    {
      type: "select",
      id: "model",
      name: "Model",
      category: "model",
      currentValue: models[0]!.value,
      options: models.map((model) => ({ value: model.value, name: model.name })),
    },
  ]
}

/** The loopback server the driver handed over, which is how an agent reaches the duck's tools (§3). */
function loopback(servers: McpServer[]): string | undefined {
  const http = servers.find((server): server is McpServer & { url: string } => "url" in server)
  return http?.url
}

/** The duck's first tool, called over the MCP server the driver pointed this agent at (§3, §5). */
async function callFirstTool(url: string, log: (entry: unknown) => void): Promise<string> {
  const client = new Client({ name: "duck-fixture", version: "0.0.0" })
  await client.connect(new StreamableHTTPClientTransport(new URL(url)))
  try {
    const listed = await client.listTools()
    const first = listed.tools[0]
    if (first === undefined) return ""
    const answer = await client.callTool({ name: first.name, arguments: { text: "hi" } })
    log({ t: "tool", name: first.name, answer })
    return JSON.stringify(answer.content)
  } finally {
    await client.close()
  }
}

export function fixtureAgent(script: FixtureScript, log: (entry: unknown) => void) {
  const sessions = new Map<string, Held>()
  const cancelled = new Map<string, () => void>()
  const app = agent({ name: "duck-fixture" })

  app.onRequest(methods.agent.initialize, () => {
    log({ t: "request", method: "initialize" })
    return {
      protocolVersion: PROTOCOL_VERSION,
      agentCapabilities: capabilities(script),
      agentInfo: { name: "duck-fixture", version: "2.5.0" },
      authMethods: [],
    }
  })

  app.onRequest(methods.agent.session.new, (context) => {
    const sessionId = randomUUID()
    sessions.set(sessionId, { promptCount: 0, servers: context.params.mcpServers })
    log({ t: "request", method: "session/new", params: context.params })
    return { sessionId, configOptions: configOptions(script) }
  })

  app.onRequest(methods.agent.session.load, (context) => {
    const held = { promptCount: 0, servers: context.params.mcpServers }
    sessions.set(context.params.sessionId, held)
    log({ t: "request", method: "session/load", params: context.params })
    return { configOptions: configOptions(script) }
  })

  app.onRequest(methods.agent.session.setConfigOption, (context) => {
    log({ t: "request", method: "session/set_config_option", params: context.params })
    return { configOptions: configOptions(script) ?? [] }
  })

  app.onNotification(methods.agent.session.cancel, (context) => {
    log({ t: "cancelled", sessionId: context.params.sessionId })
    cancelled.get(context.params.sessionId)?.()
  })

  app.onRequest(methods.agent.session.prompt, async (context) => {
    const sessionId = context.params.sessionId
    const held = sessions.get(sessionId)
    if (held === undefined) throw new Error(`no session "${sessionId}"`)
    held.promptCount += 1
    const text = context.params.prompt
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("\n")
    log({ t: "prompt", sessionId, text, turn: held.promptCount })

    if (script.hang === true) {
      await new Promise<void>((resolve) => cancelled.set(sessionId, resolve))
      return { stopReason: "cancelled" }
    }

    if (script.permission === true) {
      const answered = await context.client.request(methods.client.session.requestPermission, {
        sessionId,
        toolCall: { toolCallId: "tool-1", title: "write report.md", kind: "edit", status: "pending" },
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "reject", name: "Reject", kind: "reject_once" },
        ],
      })
      log({ t: "permission", outcome: answered.outcome })
    }

    const said = [...(script.reply ?? ["hello"])]
    if (script.useTool === true) {
      const url = loopback(held.servers)
      if (url === undefined) throw new Error("no MCP server to call the duck's tools on")
      said.push(await callFirstTool(url, log))
    }

    for (const chunk of said) {
      await context.client.notify(methods.client.session.update, {
        sessionId,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: chunk } },
      })
    }
    return { stopReason: script.stopReason ?? "end_turn" }
  })

  return app
}

/** Serves this file as the agent the driver starts, until its stdin closes. Guarded so importing it for its type starts nothing. */
if (import.meta.main) {
  const logFile = process.env.DUCK_ACP_LOG
  const log = (entry: unknown) => {
    if (logFile !== undefined) appendFileSync(logFile, `${JSON.stringify(entry)}\n`)
  }
  const stream = ndJsonStream(
    new WritableStream<Uint8Array>({
      write(chunk) {
        Bun.stdout.write(chunk)
      },
    }),
    Bun.stdin.stream(),
  )
  fixtureAgent(scriptOf(), log).connect(stream)
}

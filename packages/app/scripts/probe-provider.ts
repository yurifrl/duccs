// Asks the provider directly, with no engine and no core, so a turn's 6 s can be
// split into provider time and our time.
//
//   bun packages/app/scripts/probe-provider.ts [data folder] [systemChars]
//
// Three shapes, all streamed over the same OpenAI-compatible endpoint: a bare
// question, the same question with a tool the model may call, and the same with
// a system prompt as long as a duck's (2827 chars in the real runs). The tool
// column is the one a turn's `firstCall` timing compares to.
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { AIHUB } from "@duck/engine-pi"

import { readSettingsFile } from "@duck/contracts/settings-file"

import { DEFAULT_THINKING } from "../src/compose"
import { resolveDataDir } from "../src/data-dir"

const dataDir = process.argv[2] ?? resolveDataDir()
const systemChars = Number(process.argv[3] ?? 2_827)

const settings = readSettingsFile(join(dataDir, "settings.json"))
const key = process.env[AIHUB.apiKeys?.[0] ?? ""] ?? keyFile(dataDir)
const first = AIHUB.models[0]
if (first === undefined) throw new Error("the AIHub catalog names no model")
const model = settings.defaultModel ?? {
  provider: AIHUB.id,
  model: first.id,
  thinking: DEFAULT_THINKING,
}

if (key === undefined || key.length === 0) {
  throw new Error(`no key: set ${AIHUB.apiKeys?.[0]}, or put one in the data folder`)
}
if (model.provider !== AIHUB.id) {
  throw new Error(`this probe speaks ${AIHUB.id}, not ${model.provider}`)
}

/** A stand-in duck prompt: the real one's length, no volatile content. */
const paragraph =
  "You are a rubber duck in a room. Every answer carries at least one rendered block, " +
  "never the corrected code, and one short question that nudges the person forward. " +
  "Read the diff, name what moves, and stop before the answer.\n"
const system = paragraph.repeat(Math.ceil(systemChars / paragraph.length)).slice(0, systemChars)

const blockTool = {
  type: "function" as const,
  function: {
    name: "post_block",
    description: "Posts one rendered block into the room.",
    parameters: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["data-stats", "data-table", "data-mermaid"] },
        data: { type: "object" },
      },
      required: ["type", "data"],
    },
  },
}

/** A stand-in for a duck's other five tools: the roster a model turn actually sees. */
function smallTool(name: string, description: string, properties: Record<string, unknown>) {
  return {
    type: "function" as const,
    function: { name, description, parameters: { type: "object", properties } },
  }
}

const roster = [
  blockTool,
  smallTool("read_file", "Reads one file a duck may reach.", { path: { type: "string" } }),
  smallTool("list_files", "Lists a folder a duck may reach.", { path: { type: "string" } }),
  smallTool("ask_duck", "Asks another duck in the room.", {
    duckId: { type: "string" },
    question: { type: "string" },
  }),
  smallTool("remember", "Keeps one fact across rooms.", { text: { type: "string" } }),
  smallTool("write_file", "Writes one file a duck may reach.", {
    path: { type: "string" },
    text: { type: "string" },
  }),
]

/** The input a file event carries: the change, its stat and the watched paths (§4). */
const changeInput = [
  "A file in this room changed:",
  "- src/loop.ts +4 −2",
  "Watching: src/**",
  "",
  "```diff",
  "@@ -10,4 +10,6 @@ export function scan(items: string[]) {",
  "-  for (const item of items) {",
  "+  return items.find((item) => item.length > 0)",
  "+}",
  "+export function scanAll(items: string[]) {",
  "   for (const item of items) {",
  "     if (item.length === 0) continue",
  "   }",
  "```",
].join("\n")

interface Shape {
  readonly label: string
  readonly system?: string
  readonly tools?: readonly unknown[]
  readonly user?: string
}

const shapes: Shape[] = [
  { label: "bare question" },
  { label: "one tool", tools: [blockTool] },
  { label: `tool + ${systemChars}-char prompt`, system, tools: [blockTool] },
  { label: "roster + prompt", system, tools: roster },
  { label: "roster + prompt + change", system, tools: roster, user: changeInput },
]

for (const shape of shapes) {
  const timed = await ask(shape)
  console.log(
    [
      shape.label.padEnd(28),
      `first delta ${String(timed.firstDelta).padStart(5)} ms`,
      `first tool call ${String(timed.firstCall).padStart(5)} ms`,
      `total ${String(timed.total).padStart(5)} ms`,
      `${timed.chunks} chunks`,
    ].join("  "),
  )
}

function keyFile(dataDir: string): string | undefined {
  try {
    return readFileSync(join(dataDir, "key"), "utf8").trim()
  } catch {
    return undefined
  }
}

/**
 * One streamed completion, timed at three points: the first delta that carries
 * content or a call, the first delta of a tool call, and the stream's close.
 */
async function ask(shape: Shape): Promise<{
  firstDelta: number
  firstCall: number
  total: number
  chunks: number
}> {
  const messages = [
    ...(shape.system === undefined ? [] : [{ role: "system", content: shape.system }]),
    { role: "user", content: shape.user ?? "Why does returning inside the loop matter?" },
  ]
  const started = Date.now()
  let firstDelta = -1
  let firstCall = -1
  let chunks = 0

  const response = await fetch(`${AIHUB.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: model.model,
      stream: true,
      messages,
      ...(shape.tools === undefined ? {} : { tools: shape.tools, tool_choice: "auto" }),
      ...(model.thinking === undefined ? {} : { reasoning_effort: model.thinking }),
    }),
  })
  if (!response.ok || response.body === null) {
    throw new Error(`${response.status} ${await response.text()}`)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let rest = ""
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    rest += decoder.decode(value, { stream: true })
    const lines = rest.split("\n")
    rest = lines.pop() ?? ""
    for (const line of lines) {
      if (!line.startsWith("data:")) continue
      const body = line.slice(5).trim()
      if (body === "" || body === "[DONE]") continue
      chunks += 1
      const delta = JSON.parse(body).choices?.[0]?.delta
      if (delta === undefined) continue
      if (firstDelta < 0 && (delta.content !== undefined || delta.tool_calls !== undefined)) {
        firstDelta = Date.now() - started
      }
      if (firstCall < 0 && delta.tool_calls !== undefined) firstCall = Date.now() - started
    }
  }
  return { firstDelta, firstCall, total: Date.now() - started, chunks }
}

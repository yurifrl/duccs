// What one reaction turn costs on each provider this environment can reach (§11).
//
// The request is the one a save reaction really sends: the system text from the core's own
// prompt assembly, the input its input builder writes for a changed file, and the `blocks`
// capability's real `post_block` tool. It runs through the engine adapter five times per model,
// so the numbers include the engine, the park the tool call makes, and our own answering of it.
//
// The provider's stream is the one place a partial tool call is visible, so `streamSimple` is
// wrapped to time it: first token, the completed `post_block` call, and whether its arguments
// arrived in pieces (a canvas could draw as they do).
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type {
  AssistantMessage,
  AssistantMessageEvent,
  AssistantMessageEventStream,
  Context,
  Model,
  SimpleStreamOptions,
} from "@earendil-works/pi-ai"
import type { ChangeRecord, DuckSpec, ModelRef, ToolContext, WatchList } from "@duck/contracts"
import { DuckSpecSchema } from "@duck/contracts"
import {
  availableModels,
  createEngine,
  createModelCatalog,
  openEngineStorage,
  type EngineHandle,
  type EngineModels,
} from "@duck/engine-pi"
import { blocksCapability } from "@duck/plugin-capabilities/blocks"

import { changeInput } from "../../core/src/ducks/input"
import { buildSections, joinSections } from "../../core/src/ducks/prompt"

/** How many times each model runs; a median over five is a number a decision can rest on. */
const RUNS = 5

/** One attempt's budget; a provider slower than this is a failure, not a slow success. */
const ATTEMPT_TIMEOUT_MS = 45_000

/**
 * The candidates, fastest class first: the providers the build ships with, their quick models
 * (§11). `--only <substring>` narrows the run to the models whose `provider/model` matches, so a
 * provider can be re-measured without paying for the rest.
 */
const CANDIDATES: readonly ModelRef[] = [
  { provider: "cerebras", model: "gpt-oss-120b", thinking: "medium" },
  { provider: "cerebras", model: "qwen-3.8-27b", thinking: "medium" },
  { provider: "google", model: "gemini-3.1-flash-lite", thinking: "medium" },
  { provider: "google", model: "gemini-3.5-flash-lite", thinking: "medium" },
  { provider: "deepseek", model: "deepseek-flash", thinking: "medium" },
  { provider: "openai", model: "gpt-5.4-nano", thinking: "medium" },
  { provider: "openai", model: "gpt-5-mini", thinking: "medium" },
  { provider: "openrouter", model: "deepseek/deepseek-v4-flash", thinking: "medium" },
  { provider: "openrouter", model: "google/gemini-3.1-flash-lite", thinking: "medium" },
  { provider: "aihub", model: "deepseek-v4.1-flash-1017", thinking: "medium" },
  { provider: "aihub", model: "aihub/gemini-3.1-flash-lite", thinking: "medium" },
  { provider: "aihub", model: "aihub/gpt-5.6-luna", thinking: "medium" },
  { provider: "aihub", model: "aihub/claude-haiku-5.5", thinking: "medium" },
].filter((model) => {
  const only = process.argv[2]
  return only === undefined || `${model.provider}/${model.model}`.includes(only)
})

/** The save a reaction answers: one small Go file, its diff, and the room's watch list (§4). */
const CHANGE: ChangeRecord = {
  id: "change-1",
  roomId: "room",
  path: "src/checkout.go",
  at: Date.now(),
  hash: "probe",
  diff: [
    "--- a/src/checkout.go",
    "+++ b/src/checkout.go",
    "@@ -18,6 +18,10 @@ func (s *Service) Checkout(ctx context.Context, cart Cart) (Receipt, error) {",
    " \tif len(cart.Items) == 0 {",
    " \t\treturn Receipt{}, ErrEmptyCart",
    " \t}",
    "+\tif cart.Total > s.maxTotal {",
    "+\t\treturn Receipt{}, ErrOverLimit",
    "+\t}",
    " \treceipt, err := s.charge(ctx, cart)",
  ].join("\n"),
}

/** The file's text after the save, kept by the watcher and handed to the duck (§4). */
const CONTENT = [
  "package checkout",
  "",
  "func (s *Service) Checkout(ctx context.Context, cart Cart) (Receipt, error) {",
  "\tif len(cart.Items) == 0 {",
  "\t\treturn Receipt{}, ErrEmptyCart",
  "\t}",
  "\tif cart.Total > s.maxTotal {",
  "\t\treturn Receipt{}, ErrOverLimit",
  "\t}",
  "\treceipt, err := s.charge(ctx, cart)",
  "\tif err != nil {",
  "\t\treturn Receipt{}, err",
  "\t}",
  "\treturn receipt, nil",
  "}",
].join("\n")

const WATCH: WatchList = { roomId: "room", paths: ["src/checkout.go"] }

/** The duck a save wakes: the same role the app installs, granted the capability to answer (§3). */
const DUCK: DuckSpec = DuckSpecSchema.parse({
  id: "watcher",
  name: "Watcher",
  title: "Reads what changed and explains it",
  description: "Watches the files a room cares about and answers a change with a rendered block.",
  color: "amber",
  origin: "custom",
  instructions: "When a watched file changes, say what changed and why it matters.",
  blind: false,
  skills: [],
  capabilities: [{ id: "blocks", config: {} }],
  caresAbout: ["*.go"],
  routines: [],
  tabs: { names: {} },
  limits: {
    maxTurns: 4,
    duckCallDepth: 0,
    turnTimeoutMs: 120_000,
    budgetUsd: 0.5,
    compaction: { reserveTokens: 0, keepRecentTokens: 0 },
  },
})

const SYSTEM = joinSections(
  buildSections({ spec: DUCK, kind: "channel", memories: [], capabilities: [blocksCapability] }),
)
const INPUT = changeInput({ change: CHANGE, content: CONTENT }, WATCH)

/** The tool the answer goes through, with its real schema and description (§5). */
const POST_BLOCK = blocksCapability.tools[0]!

interface Attempt {
  /** `performance.now()` when the turn was submitted; every mark is relative to it. */
  origin: number
  /** Provider streams (model calls) the run made; a duck that loops shows more than one. */
  calls: number
  /** Parked tool calls the loop answered; a run that needs more than one kept going past the answer. */
  answers: number
  ttftMs?: number
  toolMs?: number
  totalMs?: number
  /** Whether the parked call's arguments parsed as the real schema. */
  valid?: boolean
  /** How many distinct argument snapshots the provider sent before the call completed. */
  partials: number
  error?: string
}

/** The attempt the streaming catalog is reporting into; runs are sequential, so there is one. */
let current: Attempt | undefined

/** Every distinct JSON snapshot of one content block's tool arguments seen so far. */
let snapshots: string[] = []

const now = (): number => performance.now()

function mark(attempt: Attempt): number {
  return now() - attempt.origin
}

/** Times one provider stream and counts how the tool call arrives (§11). */
function observe(event: AssistantMessageEvent): void {
  const attempt = current
  if (attempt === undefined) return
  switch (event.type) {
    case "start":
      attempt.calls += 1
      return
    case "text_delta":
    case "toolcall_delta":
    case "thinking_delta": {
      attempt.ttftMs ??= mark(attempt)
      if (event.type === "toolcall_delta") {
        const block = event.partial.content[event.contentIndex]
        if (block?.type === "toolCall") {
          const snapshot = JSON.stringify(block.arguments)
          if (!snapshots.includes(snapshot)) snapshots.push(snapshot)
        }
      }
      return
    }
    case "toolcall_end": {
      attempt.ttftMs ??= mark(attempt)
      if (event.toolCall.name === POST_BLOCK.name && attempt.toolMs === undefined) {
        attempt.toolMs = mark(attempt)
        attempt.partials = snapshots.length
      }
      return
    }
    case "done": {
      // A provider that never emits `toolcall_end` still finishes with the call in the message.
      const call = event.message.content.find((block) => block.type === "toolCall")
      if (call?.name === POST_BLOCK.name && attempt.toolMs === undefined) {
        attempt.toolMs = mark(attempt)
        attempt.partials = snapshots.length
      }
      return
    }
    case "error":
      attempt.error = `${event.reason}: ${event.error.errorMessage ?? "stream error"}`
      return
    default:
      return
  }
}

/**
 * A catalog that reports each provider stream to `observe` (§11). Everything else is the catalog
 * itself: the engine resolves models and credentials through it and never knows it was wrapped.
 */
function observed(models: EngineModels): EngineModels {
  return new Proxy(models, {
    get(target, property, receiver) {
      if (property !== "streamSimple") return Reflect.get(target, property, receiver)
      return (model: Model<never>, context: Context, options?: SimpleStreamOptions) => {
        const inner = target.streamSimple(
          model as Model<never>,
          context,
          options,
        ) as AssistantMessageEventStream
        const wrapped = {
          [Symbol.asyncIterator]: async function* () {
            for await (const event of inner) {
              observe(event)
              yield event
            }
          },
          result: (): Promise<AssistantMessage> => inner.result(),
        }
        return wrapped as unknown as AssistantMessageEventStream
      }
    },
  })
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/** Answers every parked call as the core would: through the real tool, then `signal` (§5). */
async function answer(engine: EngineHandle, conversation: string, attempt: Attempt): Promise<void> {
  for (const call of await engine.reader.pending(conversation)) {
    const parsed = POST_BLOCK.parameters.safeParse(call.args)
    if (attempt.valid === undefined) attempt.valid = parsed.success
    const result = parsed.success
      ? await POST_BLOCK.execute(call.args, {} as ToolContext)
      : { output: `${POST_BLOCK.name} arguments did not match its schema` }
    await engine.signal(call.wait, result)
    attempt.answers += 1
  }
}

/** One turn: submit, answer what it parks, and stop when the conversation is idle again. */
async function run(engine: EngineHandle, conversation: string, model: ModelRef): Promise<Attempt> {
  const attempt: Attempt = { origin: now(), calls: 0, answers: 0, partials: 0 }
  snapshots = []
  current = attempt
  const deadline = now() + ATTEMPT_TIMEOUT_MS
  let finished = false
  try {
    await engine.configure(conversation, { system: SYSTEM, tools: [POST_BLOCK], model })
    attempt.origin = now()
    await engine.submit(conversation, { text: INPUT, pictures: [] }, `probe-${conversation}-${model.provider}`)
    while (now() < deadline) {
      await answer(engine, conversation, attempt)
      if ((await engine.reader.pending(conversation)).length > 0) continue
      const idle = await Promise.race([
        engine.reader.idle(conversation).then(
          () => true,
          () => true,
        ),
        sleep(10).then(() => false),
      ])
      if (idle) {
        finished = true
        break
      }
    }
    attempt.totalMs = mark(attempt)
    // A duck still going at the deadline keeps calling the tool: the answer it got did not end the turn,
    // which is a failure of its own (a second model call follows every answer).
    if (!finished) {
      attempt.error ??= `still running at the deadline after ${attempt.answers} tool calls`
    }
    if (attempt.ttftMs === undefined) attempt.error ??= "no token before the deadline"
    if (attempt.toolMs === undefined) attempt.error ??= `no ${POST_BLOCK.name} call`
    if (attempt.error === undefined && attempt.valid !== true) {
      attempt.error = `${POST_BLOCK.name} arguments invalid`
    }
  } catch (error) {
    attempt.error = error instanceof Error ? error.message : String(error)
  } finally {
    current = undefined
  }
  return attempt
}

interface Row {
  readonly model: string
  readonly runs: number
  readonly ttft: number | null
  readonly tool: number | null
  readonly total: number | null
  readonly valid: number
  readonly partial: number
  readonly failures: number
  readonly why: string
}

const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2
}

const secs = (ms: number | null): string => (ms === null ? "—" : `${(ms / 1000).toFixed(2)}s`)

async function main(): Promise<void> {
  const catalog = createModelCatalog()
  const reachable = await availableModels(catalog)
  const served = new Map(reachable.map((entry) => [entry.id, new Set(entry.models.map((m) => m.id))]))
  const ordered = new Map(reachable.map((entry) => [entry.id, entry]))

  console.log(`# reaction turn on ${CHANGE.path}: 5 runs each, ${SYSTEM.length} system chars`)
  console.log(`# keys present: ${reachable.map((entry) => entry.id).join(", ")}`)
  console.log(`# per model: first token / completed post_block call / whole turn (median of 5)`)

  const rows: Row[] = []
  for (const model of CANDIDATES) {
    const name = `${model.provider}/${model.model}`
    const provider = ordered.get(model.provider)
    if (provider === undefined) {
      rows.push({
        model: name,
        runs: 0,
        ttft: null,
        tool: null,
        total: null,
        valid: 0,
        partial: 0,
        failures: 0,
        why: "no key in this environment",
      })
      continue
    }
    if (!served.get(model.provider)?.has(model.model)) {
      rows.push({
        model: name,
        runs: 0,
        ttft: null,
        tool: null,
        total: null,
        valid: 0,
        partial: 0,
        failures: 0,
        why: "not served by the provider's catalog",
      })
      continue
    }

    const folder = mkdtempSync(join(tmpdir(), "duck-probe-"))
    const storage = await openEngineStorage(join(folder, "duck.db"))
    const engine = await createEngine({ storage, models: observed(catalog), report: () => {} })
    const attempts: Attempt[] = []
    try {
      for (let run_ = 0; run_ < RUNS; run_ += 1) {
        attempts.push(await run(engine, `probe-${run_}`, model))
      }
    } finally {
      await engine.close()
      rmSync(folder, { recursive: true, force: true })
    }

    const good = attempts.filter((attempt) => attempt.error === undefined)
    rows.push({
      model: name,
      runs: attempts.length,
      ttft: median(good.flatMap((attempt) => (attempt.ttftMs === undefined ? [] : [attempt.ttftMs]))),
      tool: median(good.flatMap((attempt) => (attempt.toolMs === undefined ? [] : [attempt.toolMs]))),
      total: median(
        good.flatMap((attempt) => (attempt.totalMs === undefined ? [] : [attempt.totalMs])),
      ),
      valid: good.filter((attempt) => attempt.valid === true).length,
      partial: good.reduce((sum, attempt) => sum + Math.max(0, attempt.partials - 1), 0),
      failures: attempts.length - good.length,
      why: [...new Set(attempts.flatMap((attempt) => (attempt.error ? [attempt.error] : [])))]
        .join("; ")
        .replace(/\s+/g, " ")
        .slice(0, 110),
    })
    const last = rows.at(-1)!
    console.log(
      `  ${last.model.padEnd(38)} ${secs(last.ttft).padStart(6)} ${secs(last.tool).padStart(6)} ${secs(last.total).padStart(6)}  ${last.failures}/${last.runs} failed`,
    )
  }

  const ranked = [...rows].sort((a, b) => (a.tool ?? Infinity) - (b.tool ?? Infinity))
  const header = ["model", "ttft", "post_block", "turn", "args", "partial", "fail", "why"]
  const body = ranked.map((row) => [
    row.model,
    secs(row.ttft),
    secs(row.tool),
    secs(row.total),
    row.runs === 0 ? "—" : `${row.valid}/${row.runs}`,
    row.runs === 0 ? "—" : row.partial > 0 ? `yes (${row.partial})` : "no",
    row.runs === 0 ? "—" : `${row.failures}/${row.runs}`,
    row.why,
  ])
  const widths = header.map((cell, index) =>
    Math.max(cell.length, ...body.map((cells) => cells[index]!.length)),
  )
  const line = (cells: readonly string[]): string =>
    cells.map((cell, index) => cell.padEnd(widths[index]!)).join("  ").trimEnd()
  console.log("")
  console.log(line(header))
  console.log(line(widths.map((width) => "-".repeat(width))))
  for (const cells of body) console.log(line(cells))
  console.log("")
  console.log(
    `# partial = provider sent the tool arguments in more than one piece (a canvas could draw as they arrive)`,
  )
  console.log(`# times are medians of the ${RUNS} runs that succeeded; a failed run is counted, not timed`)
}

await main()

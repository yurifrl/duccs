import {
  type CommandReplies,
  operations,
  readDuckDefinition,
  type OperationClient,
  type OperationName,
  type OperationResult,
} from "@duck/contracts"
import { readFile } from "node:fs/promises"
import { parse } from "node:path"
import { isDeepStrictEqual, stripVTControlCharacters } from "node:util"

type Duck = NonNullable<CommandReplies["duck.get"]>
type Run = (client: OperationClient) => Promise<{ result: OperationResult; text?: string }>

interface Shortcut {
  words: string[]
  usage: string
  operation: OperationName
  prepare(args: string[], file?: string): Run | Promise<Run>
}

/** Validate the file before opening any session. Only the parsed spec crosses the wire. */
async function definition(file: string) {
  const text = file === "-" ? await Bun.stdin.text() : await readFile(file, "utf8")
  let body: unknown
  try {
    body = Bun.YAML.parse(text)
  } catch {
    throw new Error("Expected one duck definition in YAML or JSON.")
  }
  return readDuckDefinition(body, file === "-" ? "" : parse(file).name)
}

function refused(message: string) {
  return { result: { ok: false, error: { code: "refused", message } } as const }
}

function label(value: string) {
  return stripVTControlCharacters(value).replace(/\p{Cc}/gu, " ")
}

function describe({ spec, version }: Duck): string {
  const model = spec.model ? spec.model.provider + "/" + spec.model.model : "default"
  return [
    label(spec.name) + " (" + label(spec.id) + ")",
    ...(spec.title ? ["Title         " + label(spec.title)] : []),
    ...(spec.description ? ["Description   " + label(spec.description)] : []),
    "Version       " + version,
    "Source        " + (spec.bundled ? "bundled" : spec.origin),
    "Enabled       " + (spec.enabled === false ? "no" : "yes"),
    "Model         " + label(model),
    ...(spec.driver ? ["Driver        " + label(spec.driver)] : []),
    "Max turns     " + spec.limits.maxTurns,
    "Capabilities  " + (spec.capabilities.map(grant => label(grant.id)).join(", ") || "none"),
    "Skills        " + (spec.skills.map(label).join(", ") || "none"),
    "Routines      " + (spec.routines.map(r => label(r.name + " (" + r.on.kind + ")")).join(", ") || "none"),
    "",
    "Instructions",
    spec.instructions.split("\n").map(label).join("\n"),
  ].join("\n")
}

async function readDuck(client: OperationClient, duckId: string): Promise<OperationResult<Duck | null>> {
  const result = await client.invoke("duck.get", { duckId })
  if (!result.ok) return result
  return { ok: true, payload: operations["duck.get"].output.parse(result.payload) }
}

function getDuck(format?: (duck: Duck) => string): Shortcut["prepare"] {
  return args => {
    if (args.length !== 1 || !args[0]) throw new Error("Supply exactly one duck ID.")
    const duckId = args[0]
    return async client => {
      const result = await readDuck(client, duckId)
      if (!result.ok) return { result }
      if (!result.payload) return refused("No duck with ID " + label(duckId) + ".")
      return { result, text: format?.(result.payload) }
    }
  }
}

function getDucks(args: string[]): Run {
  if (args.length) throw new Error("Use get duck <id> to retrieve one duck.")
  return async client => {
    const result = await client.invoke("duck.list", {})
    if (!result.ok) return { result }
    const { ducks } = operations["duck.list"].output.parse(result.payload)
    const rows = [["ID", "NAME"], ...ducks.map(duck => [label(duck.id), label(duck.name)])]
    const width = rows.reduce((max, [id]) => Math.max(max, id.length), 0)
    return { result, text: rows.map(([id, name]) => id.padEnd(width) + "  " + name).join("\n") }
  }
}

async function apply(args: string[], file?: string): Promise<Run> {
  if (args.length || !file) throw new Error("Use apply -f <file> or apply -f - for stdin.")
  const { spec, version } = await definition(file)
  const duckId = spec.id
  return async client => {
    const read = await readDuck(client, duckId)
    if (!read.ok) return { result: read }
    const current = read.payload
    if (current?.spec.bundled) return refused("Choose a new ID. " + label(duckId) + " is a bundled duck.")

    // A versioned file pins its original read. A plain definition pins the read above.
    // A concurrent save is reported to the caller and never retried with a fresher version.
    const expectedVersion = version ?? current?.version ?? 0
    const unchanged = current?.version === expectedVersion && isDeepStrictEqual(current.spec, spec)
    if (!unchanged) {
      const result = await client.invoke("duck.save", { duckId, spec, expectedVersion })
      if (!result.ok) return { result }
    }
    const action = unchanged ? "unchanged" : current ? "configured" : "created"
    const payload = { duckId, action, version: unchanged ? expectedVersion : expectedVersion + 1 }
    return { result: { ok: true, payload }, text: "duck/" + label(duckId) + " " + action }
  }
}

export const duckCommands: readonly Shortcut[] = [
  { words: ["get", "ducks"], usage: "", operation: "duck.list", prepare: getDucks },
  { words: ["get", "duck"], usage: " <id>", operation: "duck.get", prepare: getDuck() },
  { words: ["describe", "duck"], usage: " <id>", operation: "duck.get", prepare: getDuck(describe) },
  { words: ["apply"], usage: " -f <file|->", operation: "duck.save", prepare: apply },
]

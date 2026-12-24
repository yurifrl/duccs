#!/usr/bin/env bun
import {
  describeOperation,
  localPolicy,
  operations,
  type OperationInfo,
  type OperationResult,
} from "@duck/contracts"
import { parseArgs } from "node:util"

const cli = process.env.npm_lifecycle_event === "cli" ? "bun run cli" : "ducc"
const usage = `${cli} <group> <action> [arguments] [--json '<object>' | --json -] [--format json]
${cli} [group [action]] --help
${cli} mcp    Start the MCP server over stdio

Commands run locally and share a running DUCC session automatically.
Use --local to ignore DUCC_URL or --connect to require a running session.
Examples
  ${cli} room list --format json
  ${cli} room create "Review"
  ${cli} message post ROOM "Hello"`

function help(entries: OperationInfo[], path: string, json: boolean) {
  const matches = entries.filter(({ id }) => !path || id === path || id.startsWith(path + "."))
  if (!matches.length)
    throw new UsageError("Unknown command. Use --help to list available commands.")
  if (json) return output({ ok: true, payload: matches }, true)
  const lines = matches
    .map(
      ({ id, description, inputSchema, positionals }) =>
        `  ${id.replaceAll(".", " ")}${positionals?.map((key) => " <" + key + ">").join("") ?? ""}   ${description}` +
        (id === path ? "\n" + JSON.stringify(inputSchema, null, 2) : ""),
    )
    .join("\n")
  console.log(usage + "\n\n" + lines)
  return 0
}

function output(result: OperationResult, json: boolean): number {
  if (json) console.log(JSON.stringify(result))
  else if (result.ok)
    console.log(result.payload === null ? "Done" : JSON.stringify(result.payload, null, 2))
  else console.error(result.error.message)
  if (result.ok) return 0
  if (result.error.code === "usage") return 2
  return result.error.code === "refused" ? 3 : 1
}

class UsageError extends Error {}

function command(entries: OperationInfo[], words: string[], input: unknown) {
  // Longest path wins when an operation is also a command group.
  for (let count = words.length; count > 0; count--) {
    const id = words.slice(0, count).join(".")
    const entry = entries.find((op) => op.id === id)
    if (!entry) continue
    const args = words.slice(count)
    if (!args.length) return { id, input: input === undefined ? {} : input }
    if (input !== undefined) throw new UsageError("Use either arguments or --json.")
    const fields = entry.positionals ?? []
    if (args.length > fields.length)
      throw new UsageError("Unexpected arguments. See " + id.replaceAll(".", " ") + " --help.")
    return { id, input: Object.fromEntries(args.map((value, index) => [fields[index], value])) }
  }
  throw new UsageError("Unknown command. Use --help to list available commands.")
}

export async function main(args: string[]) {
  let json = args.some(
    (arg, i) => arg === "--format=json" || (arg === "--format" && args[i + 1] === "json"),
  )
  try {
    const { positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        help: { type: "boolean", short: "h" },
        local: { type: "boolean" },
        connect: { type: "boolean" },
        json: { type: "string" },
        format: { type: "string" },
      },
    })
    json = values.format === "json"
    if (values.format && !json && values.format !== "text")
      throw new Error("Expected --format json or text")
    if (values.local && values.connect) throw new Error("Select --local or --connect")
    const id = positionals.join(".")
    const listing = values.help || !id
    if (!args.length) {
      console.log(usage + "\n\nRun " + cli + " --help for all commands.")
      return 0
    }
    const { openClient, hasLocalSession } = await import("@duck/app/runtime")
    if (
      listing &&
      !values.connect &&
      (values.local || !process.env.DUCC_URL) &&
      !hasLocalSession()
    ) {
      const bundled = Object.entries(operations)
        .filter(([name, op]) => localPolicy(name, op, "cli"))
        .map(([name, op]) => describeOperation(name, op))
        .sort((a, b) => a.id.localeCompare(b.id))
      return help(bundled, id, json)
    }
    const raw = values.json === "-" ? await Bun.stdin.text() : values.json
    let input: unknown
    try {
      if (raw !== undefined) input = JSON.parse(raw)
    } catch {
      throw new Error("Invalid JSON input")
    }
    try {
      const client = await openClient("cli", { ...values, connect: listing || values.connect })
      try {
        const entries = await client.describe()
        if (listing) return help(entries, id, json)
        const requested = command(entries, positionals, input)
        return output(await client.invoke(requested.id, requested.input), json)
      } finally {
        await client.close()
      }
    } catch (error) {
      if (error instanceof UsageError) throw error
      return output(
        {
          ok: false,
          error: {
            code: "failed",
            message: error instanceof Error ? error.message : "Core unavailable",
          },
        },
        json,
      )
    }
  } catch (error) {
    return output(
      {
        ok: false,
        error: { code: "usage", message: error instanceof Error ? error.message : usage },
      },
      json,
    )
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2))

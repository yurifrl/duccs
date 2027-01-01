#!/usr/bin/env bun
import {
  describeOperation,
  exitCode,
  localPolicy,
  operations,
  type OperationInfo,
  type OperationResult,
} from "@duck/contracts"
import { parseArgs } from "node:util"
import { duckCommands } from "./ducks"

const cli = process.env.npm_lifecycle_event === "cli" ? "bun run cli" : "ducc"
const usage = `${cli} <group> <action> [arguments] [--json '<object>' | --json -] [--format json]
${duckCommands.map(({ words, usage }) => cli + " " + words.join(" ") + usage).join("\n")}
${cli} [group [action]] --help
${cli} mcp    Start the MCP server over stdio
${cli} web    Open the app in your browser
${cli} update check | install    Look for a newer build of this copy, or install it
${cli} --version    Say which build this copy is

Apply reads one YAML or JSON duck. Both reviewer.yaml and reviewer.duck.yaml
default to the ID reviewer. Set id when using stdin. Keep the version from
get duck to protect your edits against a newer save.

Commands use the local session by default. For production, set DUCC_URL to
the server origin and supply DUCC_TOKEN separately in the client environment.
Use HTTPS beyond loopback. Use --local to ignore DUCC_URL or --connect to
require a running session.
Examples
  ${cli} get ducks --format json
  ${cli} describe duck cpp
  ${cli} apply -f docs/examples/ducks/reviewer.yaml
  ${cli} room list --format json
  ${cli} room create "Review"
  ${cli} message post ROOM "Hello"`

function help(entries: OperationInfo[], path: string, json: boolean) {
  const shortcuts = duckCommands.filter(({ words }) =>
    words.join(".") === path || words.join(".").startsWith(path + "."),
  )
  const matches = entries.filter(({ id }) =>
    !path || id === path || id.startsWith(path + ".") || shortcuts.some(cmd => cmd.operation === id),
  )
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

function output(result: OperationResult, json: boolean, text?: string): number {
  if (json) console.log(JSON.stringify(result))
  else if (result.ok)
    console.log(text ?? (result.payload === null ? "Done" : JSON.stringify(result.payload, null, 2)))
  else console.error(result.error.message)
  return exitCode(result.ok ? undefined : result.error)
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
        filename: { type: "string", short: "f", multiple: true },
      },
    })
    json = values.format === "json"
    if (values.format && !json && values.format !== "text")
      throw new Error("Expected --format json or text")
    if (values.local && values.connect) throw new Error("Select --local or --connect")
    const shortcut = duckCommands.find(cmd => cmd.words.every((word, i) => positionals[i] === word))
    if (values.filename && (shortcut?.operation !== "duck.save" || values.filename.length !== 1))
      throw new Error("Supply one file with apply -f <file>.")
    if (shortcut && values.json !== undefined)
      throw new Error("Use --format json for output. Use apply -f - for input.")
    const id = (shortcut?.words ?? positionals).join(".")
    const listing = values.help || !id
    if (!args.length) {
      console.log(usage + "\n\nRun " + cli + " --help for all commands.")
      return 0
    }
    const run = shortcut && !listing
      ? await shortcut.prepare(positionals.slice(shortcut.words.length), values.filename?.[0])
      : undefined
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
      const client = await openClient("cli", { local: values.local, connect: listing || values.connect })
      try {
        if (run) {
          const { result, text } = await run(client)
          return output(result, json, text)
        }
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

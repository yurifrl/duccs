#!/usr/bin/env bun
/** The executable wires the CLI and MCP server together without cross-imports between apps. */
const args = process.argv.slice(2)
try {
  if (args.length === 1 && args[0] === "mcp") await (await import("@duck/mcp")).main()
  else process.exitCode = await (await import("@duck/cli")).main(args)
} catch (error) {
  console.error(error instanceof Error ? error.message : "DUCC could not start")
  process.exitCode = 1
}

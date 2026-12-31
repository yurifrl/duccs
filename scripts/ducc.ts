#!/usr/bin/env bun
import { WORKER } from "@duck/app/runtime"

/** Load only the requested client. A normal CLI command needs no terminal renderer. */
const sessions = new Map([
  ["mcp", async () => (await import("@duck/mcp")).main()],
  ["tui", async () => (await import("@duck/tui")).main()],
  ["web", async () => (await import("@duck/app/session")).web()],
  // An installed program starts the shared core by running itself with this word.
  [WORKER, async () => (await import("@duck/app/session")).shared()],
])
const args = process.argv.slice(2)
try {
  const session = args.length === 1 && sessions.get(args[0])
  if (session) await session()
  else process.exitCode = await (await import("@duck/cli")).main(args)
} catch (error) {
  console.error(error instanceof Error ? error.message : "DUCC could not start")
  process.exitCode = 1
}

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
/** What the program answers about itself, by its first word, whatever core is running. A core
 * is shared and may have been started by another copy of DUCCS, and these are about the copy
 * the command was typed into. */
const own = new Map<string, (rest: string[]) => Promise<number>>([
  ["update", async rest => (await import("@duck/plugin-updater/command")).main(rest)],
  ["--version", async () => {
    console.log(`DUCCS ${(await import("@duck/app/build")).APP_VERSION}`)
    return 0
  }],
])
const args = process.argv.slice(2)
try {
  const session = args.length === 1 && sessions.get(args[0])
  const answer = own.get(args[0] ?? "")
  if (session) await session()
  else process.exitCode = answer ? await answer(args.slice(1)) : await (await import("@duck/cli")).main(args)
} catch (error) {
  console.error(error instanceof Error ? error.message : "DUCCS could not start")
  process.exitCode = 1
}

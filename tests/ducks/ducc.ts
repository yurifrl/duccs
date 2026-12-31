import { execFile } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const run = promisify(execFile)

/** The repository this demo sits in. */
export const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..")

/**
 * One operation of the running app, by the id its command line lists (`room.create`,
 * `message.post`). Every test goes through this one door, so a test sees what the CLI sees.
 *
 * `--connect` makes the command join the app that is already running and refuse when none is: a
 * duck answers inside that app, so a command that started its own would end before the answer.
 */
export async function ducc<T>(operation: string, input: object = {}): Promise<T> {
  const { stdout } = await run(
    process.env.DUCC_BUN ?? "bun",
    [
      join(REPO, "scripts", "ducc.ts"),
      ...operation.split("."),
      "--connect",
      "--json",
      JSON.stringify(input),
      "--format",
      "json",
    ],
    { cwd: REPO, env: process.env, maxBuffer: 32 * 1024 * 1024 },
  ).catch((failure: { stdout?: string; stderr?: string }) => {
    // A refused command still prints its answer; one that printed nothing never reached the app.
    if (failure.stdout?.trim()) return { stdout: failure.stdout }
    throw new Error(`${operation}: ${failure.stderr?.trim() || "the app did not answer. Is it running?"}`)
  })
  const answer = JSON.parse(stdout.trim().split("\n").at(-1) ?? "") as
    | { ok: true; payload: T }
    | { ok: false; error: { code: string; message: string } }
  if (!answer.ok) throw new Error(`${operation}: ${answer.error.message}`)
  return answer.payload
}

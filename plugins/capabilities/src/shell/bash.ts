import {
  MAX_TOOL_OUTPUT_BYTES,
  SHELL_TIMEOUT_MS,
  type Tool,
  WORK_MOUNT,
} from "@duck/contracts"
import { z } from "zod"

import { missingMounts } from "../mounts"
import { capture } from "../output"
import { shellEnv } from "./env"

export const bashParameters = z.object({
  /** One command, run by `/bin/sh -c`; a pipeline is fine. */
  command: z.string().min(1),
})

/** What one command did, before it becomes the text the model reads (§7). */
export interface BashOutcome {
  /** The shell's exit status; 128 plus the signal when the timeout killed it. */
  exitCode: number
  stdout: string
  stderr: string
  /** The command outlived `timeoutMs` and was killed. */
  timedOut: boolean
  /** The limit that was in force, so the report can name it. */
  timeoutMs: number
  /** A stream was longer than `MAX_TOOL_OUTPUT_BYTES`, so its text is a cut prefix. */
  truncated: boolean
}

export interface BashOptions {
  command: string
  /** The absolute host folder the command runs in: the duck's /work. */
  cwd: string
  env: Record<string, string>
  /** Defaults to `SHELL_TIMEOUT_MS`; a test passes a short one. */
  timeoutMs?: number
}

/**
 * Runs one command and reports what happened instead of throwing (§7): a non-zero exit, a timeout
 * and a cut stream are facts in the output, because a command that failed is an answer the duck
 * asked for, not an error in the call.
 */
export async function runBash(options: BashOptions): Promise<BashOutcome> {
  const timeoutMs = options.timeoutMs ?? SHELL_TIMEOUT_MS
  const proc = Bun.spawn(["/bin/sh", "-c", options.command], {
    cwd: options.cwd,
    env: options.env,
    stdout: "pipe",
    stderr: "pipe",
    // A session of its own, so the timeout's kill reaches a pipeline's children too: signalling
    // -pid sends SIGKILL to the whole group, where killing the shell alone leaves `cat` running.
    detached: true,
  })

  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    try {
      process.kill(-proc.pid, "SIGKILL")
    } catch {
      // Its group is already gone, so signal the shell itself and let the read finish.
      proc.kill("SIGKILL")
    }
  }, timeoutMs)

  // A timer that outlived its call would kill a pid the OS has since given to someone else, so it
  // is cleared on every way out of the wait, not only the happy one.
  const [stdout, stderr, exitCode] = await Promise.all([
    capture(proc.stdout, MAX_TOOL_OUTPUT_BYTES),
    capture(proc.stderr, MAX_TOOL_OUTPUT_BYTES),
    proc.exited,
  ]).finally(() => clearTimeout(timer))

  return {
    exitCode,
    stdout: stdout.text,
    stderr: stderr.text,
    timedOut,
    timeoutMs,
    truncated: stdout.truncated || stderr.truncated,
  }
}

/** One outcome as the model reads it: the exit first, then only the streams that said something. */
export function formatOutcome(outcome: BashOutcome): string {
  const lines = [`exit ${outcome.exitCode}`]
  if (outcome.timedOut) lines.push(`[timed out after ${outcome.timeoutMs}ms]`)
  if (outcome.stdout !== "") lines.push("stdout:", outcome.stdout)
  if (outcome.stderr !== "") lines.push("stderr:", outcome.stderr)
  // No second cut here: each stream already carries the marker naming how much the command really
  // printed, and cutting the join would replace that number with the size of the already-cut text.
  // The two bounded streams plus these few lines are the whole budget, and both cuts are honest.
  return lines.join("\n")
}

/** The `bash` tool: one command in /work, its exit code and both streams (§7). */
export const bash: Tool = {
  name: "bash",
  description: "Run one shell command in the duck's /work folder.",
  parameters: bashParameters,
  // A rerun after a crash would run the command a second time — a build, a write, a fetch — so a
  // call in flight is interrupted rather than repeated (§5).
  afterCrash: "interrupt",
  async execute(args, ctx) {
    const { command } = bashParameters.parse(args)

    const missing = missingMounts(ctx.mounts, [WORK_MOUNT])
    if (missing !== undefined) return { output: missing }

    try {
      const outcome = await runBash({
        command,
        cwd: ctx.mounts[WORK_MOUNT],
        env: shellEnv(ctx.mounts),
      })
      return { output: formatOutcome(outcome) }
    } catch (error) {
      // A /work folder deleted under the duck reaches here as a spawn ENOENT, and the model needs a
      // line it can act on rather than a stack trace (§7).
      const reason = error instanceof Error ? error.message : String(error)
      return { output: `The command could not run in ${WORK_MOUNT}: ${reason}.` }
    }
  },
}

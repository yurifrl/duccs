import { CODING_LIMITS } from "@duck/contracts/limits"
import type { ProgramInput, ProgramResult } from "./browser/run"

export interface TestCase extends ProgramInput {
  id: string
  name: string
  stdout: string
  stderr: string
  exitCode: number
}

export const testFields = ["stdout", "stderr", "exitCode"] as const

export interface TestResult {
  status: "queued" | "running" | "passed" | "failed" | "error" | "cancelled"
  stdout?: string
  stderr?: string
  exitCode?: number | null
  error?: string
  durationMs?: number
  inputId?: string
  buildId?: string
}

export function newTest(number: number): TestCase {
  return { id: crypto.randomUUID(), name: "Case " + number, args: [], stdin: "", stdout: "", stderr: "", exitCode: 0 }
}

const utf8 = new TextEncoder()

/** Arguments are literal WASI strings terminated by NUL, with no shell expansion. */
export function testCaseError(test: TestCase): string | undefined {
  if (!Number.isInteger(test.exitCode) || test.exitCode < -2147483648 || test.exitCode > 2147483647)
    return "Enter a 32-bit integer for the expected exit code."
  const limit = CODING_LIMITS.runOutputBytes
  if (test.args.some(arg => arg.includes("\0"))) return "Arguments cannot contain a NUL character."
  const input = test.args.reduce((bytes, arg) => bytes + utf8.encode(arg).byteLength + 1, utf8.encode(test.stdin).byteLength)
  if (input > limit) return "Arguments and standard input exceed " + limit + " bytes."
  if (utf8.encode(test.stdout).byteLength + utf8.encode(test.stderr).byteLength > limit)
    return "Expected output exceeds the program limit of " + limit + " bytes."
}

/** Only the observed streams and exit status leave the runner. A trap is never an expected exit. */
export function compareTest(test: TestCase, run: ProgramResult): TestResult {
  const { stdout, stderr, exitCode } = run
  const actual = { stdout, stderr, exitCode }
  if (run.truncated) return { ...actual, status: "error", error: "Output truncated. " + (run.error ?? "Output limit exceeded.") }
  if (run.trap) return { ...actual, status: "error", error: "Runtime trap" + (run.error ? " · " + run.error : "") }
  if (run.error || exitCode === null) return { ...actual, status: "error", error: run.error ?? "No exit status." }
  const different = testFields.filter(key => test[key] !== actual[key])
  return different.length ? { ...actual, status: "failed", error: "Mismatch in " + different.join(", ") }
    : { ...actual, status: "passed" }
}

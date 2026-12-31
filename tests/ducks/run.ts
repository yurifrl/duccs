/**
 * Runs the duck tests. They get an app of their own, on a data folder of their own, so a run never
 * touches your channels and nothing has to be started first.
 *
 *   bun run test                   every test file
 *   bun run test cpp-tutor syntax  the files named
 */
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"

import { ducc, REPO } from "./ducc.ts"

/** The model that reads a reply and decides whether it matches `llm-rubric`. */
const JUDGE = process.env.DUCC_JUDGE ?? "google:gemini-flash-latest"
/** How many test files run at once. Each has its own channel and folder, so they share nothing. */
const AT_ONCE = Number(process.env.DUCC_TEST_JOBS ?? 3)
/** How long the tests' app gets to start. */
const START_MS = 60_000

const here = import.meta.dir
/** The tests: one `*.yaml` per file. */
const cases = join(here, "cases")
const results = join(here, ".promptfoo")

Object.assign(process.env, {
  DUCK_DATA_DIR: process.env.DUCK_DATA_DIR ?? join(here, ".ducc"),
  DUCC_BUN: process.execPath,
  PROMPTFOO_CONFIG_DIR: results,
  PROMPTFOO_DISABLE_TELEMETRY: "1",
  PROMPTFOO_DISABLE_UPDATE: "1",
})
if (!process.env.GOOGLE_API_KEY && process.env.GEMINI_API_KEY) {
  process.env.GOOGLE_API_KEY = process.env.GEMINI_API_KEY
}
delete process.env.DUCC_URL

interface Graded {
  success: boolean
  testCase: { description?: string }
  gradingResult?: { reason?: string }
  response?: { output?: string; error?: string }
}

/** Runs one test file and prints how each of its steps went. */
async function evaluate(name: string): Promise<boolean> {
  const out = join(results, `${name}.json`)
  rmSync(out, { force: true })
  const run = Bun.spawn(
    [
      join(here, "node_modules", ".bin", "promptfoo"),
      ...["eval", "-c", join(cases, `${name}.yaml`), "-o", out, "--grader", JUDGE],
      ...["--no-cache", "--no-table", "--no-progress-bar"],
    ],
    { cwd: here, env: process.env, stdout: "pipe", stderr: "pipe" },
  )
  const [log, errors] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()])
  await run.exited

  let steps: Graded[]
  try {
    steps = JSON.parse(readFileSync(out, "utf8")).results.results
  } catch {
    console.log(`\n✗ ${name}: promptfoo gave no result\n${(errors || log).slice(-1500)}`)
    return false
  }
  const passed = steps.filter((step) => step.success).length
  const lines = [`\n${passed === steps.length ? "✓" : "✗"} ${name}  ${passed}/${steps.length}`]
  for (const step of steps) {
    lines.push(`  ${step.success ? "✓" : "✗"} ${step.testCase.description}`)
    if (step.success) continue
    lines.push(`      why:  ${step.response?.error ?? step.gradingResult?.reason ?? "unknown"}`)
    if (step.response?.output) lines.push(`      said: ${step.response.output.slice(0, 300).replaceAll("\n", " ")}`)
  }
  console.log(lines.join("\n"))
  return passed === steps.length
}

/** Waits until the app answers a command. */
async function ready(): Promise<void> {
  const deadline = Date.now() + START_MS
  for (;;) {
    try {
      await ducc("room.list")
      return
    } catch (error) {
      if (Date.now() > deadline) throw error
      await Bun.sleep(500)
    }
  }
}

const named = process.argv.slice(2).map((name) => name.replace(/\.yaml$/, ""))
const files = readdirSync(cases)
  .filter((file) => file.endsWith(".yaml"))
  .map((file) => file.slice(0, -".yaml".length))
  .sort()
const unknown = named.filter((name) => !files.includes(name))
if (unknown.length) throw new Error(`no test file ${unknown.join(", ")}; there are: ${files.join(", ")}`)

/** Whether an app is running on a data folder right now. */
function inUse(folder: string): boolean {
  try {
    process.kill(JSON.parse(readFileSync(join(folder, "duck.lock"), "utf8")).pid, 0)
    return true
  } catch {
    return false
  }
}

// A data folder keeps the ducks as they were installed into it, so a run starts from an empty one
// to test the definitions as they are now. The last run's stays readable until then.
const own = join(here, ".ducc")
if (process.env.DUCK_DATA_DIR === own && !inUse(own)) rmSync(own, { recursive: true, force: true })

mkdirSync(results, { recursive: true })
// When an app already holds this data folder (you opened it to read a run), this one exits and the
// tests use that one.
const app = Bun.spawn([process.execPath, join(REPO, "packages", "app", "src", "index.ts")], {
  cwd: REPO,
  env: process.env,
  stdout: Bun.file(join(results, "app.log")),
  stderr: Bun.file(join(results, "app.err")),
})
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    app.kill()
    process.exit(130)
  })
}

let passed = true
try {
  await ready()
  const queue = named.length ? named : [...files]
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let name = queue.shift(); name; name = queue.shift()) {
        if (!(await evaluate(name))) passed = false
      }
    }),
  )
} finally {
  app.kill()
  await app.exited
}
process.exit(passed ? 0 : 1)

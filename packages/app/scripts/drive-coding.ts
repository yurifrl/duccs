import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, parse, resolve } from "node:path"
import { parseArgs } from "node:util"

import { CODING_LIMITS, CodingLanguageSchema } from "@duck/contracts"
import { forEachAsset } from "@duck/contracts/release"
import { beforeLanguage, openCodingFixture } from "./coding-fixture"
import { checkRestart, checkReview, inspectStop, selectField } from "./coding-scenario"

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    provider: { type: "string" },
    fixture: { type: "boolean" },
    packaged: { type: "string" },
  },
})

if (values.packaged === "" || values.provider === "") throw new Error("Expected a non-empty option value")
const jobs = [values.fixture, values.packaged, values.provider].filter(Boolean).length
if (jobs > 1) throw new Error("Specify only one of --provider <language>, --fixture or --packaged <directory>")

const scripts = resolve(import.meta.dir, "../../../plugins/coding/scripts")
const provider = join(scripts, "check.ts")

/** Each isolated browser gets a window's share of the worker budget.
 * All browsers consume the same verified provider directory. */
async function checkLanguages() {
  const assets = await mkdtemp(join(tmpdir(), "duccs-check-coding-"))
  try {
    const offline = process.env.DUCK_TOOLCHAINS_OFFLINE === "1" ? ["--offline"] : []
    const build = Bun.spawn([process.execPath, join(scripts, "build.ts"), assets, ...offline], {
      stdout: "inherit", stderr: "inherit",
    })
    if (await build.exited) throw new Error("Failed to stage browser providers")

    const parallelism = Math.floor(CODING_LIMITS.processWorkers / CODING_LIMITS.workers)
    await forEachAsset(CodingLanguageSchema.options, async language => {
      const env = { ...process.env }
      if (env.DUCK_CODING_SCREENSHOT) {
        const { dir, name, ext } = parse(env.DUCK_CODING_SCREENSHOT)
        env.DUCK_CODING_SCREENSHOT = join(dir, name + "-" + language + ext)
      }
      try {
        const run = Bun.spawn([process.execPath, provider, language, "--assets", assets], {
          env, stdout: "pipe", stderr: "inherit",
        })
        const [code, raw] = await Promise.all([run.exited, new Response(run.stdout).text()])
        const report = JSON.parse(raw)
        if (report.language !== language) throw new Error("Mismatched provider result")
        const passed = code === 0 && report.passed === true
        if (!passed) process.exitCode = 1
        console.log(JSON.stringify({ ...report, passed }))
      } catch (error) {
        process.exitCode = 1
        console.log(JSON.stringify({ language, passed: false, error: String(error) }))
      }
    }, parallelism)
  } finally {
    await rm(assets, { recursive: true, force: true })
  }
}

if (!jobs) {
  await checkLanguages()
} else if (values.provider) {
  const run = Bun.spawn([process.execPath, provider, values.provider], { stdout: "inherit", stderr: "inherit" })
  process.exitCode = await run.exited
} else {
  const started = performance.now()
  const fixture = await openCodingFixture({ packaged: values.packaged })
  try {
    const [evidence, environment] = await Promise.all([
      mkdtemp(join(tmpdir(), "duccs-coding-evidence-")), beforeLanguage(fixture),
    ])
    const stage = performance.now()
    await selectField(fixture)
    const selected = performance.now()
    const input = await inspectStop(fixture, evidence)
    const paused = performance.now()
    const review = await checkReview(fixture, input, evidence)
    const answered = performance.now()
    await checkRestart(fixture, evidence)
    const report = {
      ...environment, release: fixture.release, coreRelease: fixture.coreRelease,
      roomId: fixture.roomId, workspaceId: fixture.workspaceId,
      ...review, evidence, milliseconds: {
        setup: Math.round(stage - started), project: Math.round(selected - stage),
        debugging: Math.round(paused - selected), sharing: Math.round(answered - paused),
        restart: Math.round(performance.now() - answered),
      },
    }
    await Bun.write(join(evidence, "report.json"), JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report))
  } finally {
    await fixture.close()
  }
}

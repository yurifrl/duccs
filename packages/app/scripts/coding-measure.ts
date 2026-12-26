import assert from "node:assert/strict"
import { mkdtemp } from "node:fs/promises"
import { arch, cpus, platform, release, tmpdir, totalmem } from "node:os"
import { join } from "node:path"
import { parseArgs } from "node:util"

import { CodingLanguageSchema } from "@duck/contracts"
import { distribution } from "@duck/contracts/measurements"
import { beforeLanguage, checkWatches, openCodingFixture, type CodingFixture } from "./coding-fixture"
import { attachProject, openProviderFixture } from "./coding-providers"
import { action, editor, evaluate, selectField, visible } from "./coding-scenario"

const projects = CodingLanguageSchema.options

/** Run in the page. Use Chrome's key event timestamp, require a real change
 * to the visible line, then let the browser paint once before the end mark. */
function observeEdits(selector: string) {
  const current = () => document.querySelector(selector)
  const initial = current()?.textContent
  if (!initial) throw new Error("Expected a visible source line")
  const times: number[] = []
  let pending = Promise.resolve()
  let events = 0
  const line = () => current()?.textContent
  const building = () => [...document.querySelectorAll(".coding-row strong")]
    .some(status => status.textContent === "Build…")

  function measure(event: KeyboardEvent) {
    if (!event.isTrusted || (event.key !== " " && event.key !== "Backspace")) return
    if (!(event.target instanceof HTMLElement) || !event.target.isContentEditable) return
    const element = current()
    if (!element || !element.getClientRects().length || document.visibilityState !== "visible") {
      throw new Error("No visible line")
    }
    const before = element.textContent
    const active = building()
    const start = event.timeStamp
    events++
    pending = new Promise((resolve, reject) => {
      const verify = () => {
        if (line() === before) {
          if (performance.now() - start > 2_000) reject(new Error("Edit was not displayed"))
          else requestAnimationFrame(verify)
          return
        }
        requestAnimationFrame(() => {
          if (active) times.push(performance.now() - start)
          resolve()
        })
      }
      requestAnimationFrame(verify)
    })
  }

  document.addEventListener("keydown", measure, true)
  return {
    close: () => document.removeEventListener("keydown", measure, true),
    wait: () => pending,
    read: () => ({ times, events, restored: line() === initial, building: building() }),
  }
}

const line = editor + " .cm-line:first-child"
const read = evaluate("globalThis.editTiming.read()")
const tick = (key: string) => [["press", key], evaluate("globalThis.editTiming.wait()")]

export async function measureTyping({ browser }: CodingFixture, count = 100) {
  const install = `globalThis.editTiming=(${observeEdits.toString()})(${JSON.stringify(line)});true`
  assert.ok(Number.isSafeInteger(count) && count > 0)
  await browser(evaluate(install))
  try {
    let times: number[] = []
    let builds = 0
    let events = 0
    // Each pair must restore the line before capturing the next build input.
    // Each sample must be visible before the next key can change the line.
    while (times.length < count) {
      if (++builds > count) throw new Error("Could not observe enough edits during builds")
      await browser(...action("Build"), visible("Build…"), ["click", line], ["press", "Home"])
      let building = true
      while (building && times.length < count) {
        const steps = await browser(...tick("Space"), ...tick("Backspace"), read)
        const result = steps.at(-1)?.result as { times: number[]; events: number; restored: boolean; building: boolean }
        events += 2
        assert.equal(result.events, events, "Expected real CodeMirror keydown events")
        assert.equal(result.restored, true, "Edits did not restore the source line")
        times = result.times
        building = result.building
      }
      await browser(visible("Built"))
    }
    // Preserve a final restoring keystroke outside the fixed-size sample.
    return { times: times.slice(0, count), restoration: times.slice(count), events, builds }
  } finally {
    await browser(evaluate("globalThis.editTiming.close();delete globalThis.editTiming"))
  }
}

async function coldTrial(packaged: string, language: typeof projects[number]) {
  const provider = language === "cpp" ? undefined : await openProviderFixture(language, packaged)
  const fixture = provider?.fixture ?? await openCodingFixture({ packaged })
  try {
    const environment = await beforeLanguage(fixture)
    if (provider) await attachProject(fixture, provider.input)
    else await selectField(fixture)
    const measurements = await measureTyping(fixture, 10)
    await checkWatches(fixture.client, fixture.roomId)
    const [target] = await fixture.browser(evaluate(
      `[...document.querySelectorAll(".coding-row > strong.status")]
        .find(status => status.textContent === "Built")?.parentElement.querySelector("small")?.textContent`,
    ))
    assert.match(String(target?.result), /^wasm32-/, "Missing build target")
    return {
      ...environment, release: fixture.release, coreRelease: fixture.coreRelease, target: target?.result,
      ...measurements,
    }
  } finally {
    await fixture.close()
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { packaged: { type: "string" }, trial: { type: "boolean" }, language: { type: "string", default: "cpp" } },
  })
  const language = projects.find(name => name === values.language)
  if (!values.packaged || !language) {
    throw new Error(`Usage: coding-measure.ts --packaged <directory> [--language ${projects.join("|")}] [--trial]`)
  }
  const directory = await mkdtemp(join(tmpdir(), "duccs-coding-measure-"))
  const host = {
    platform: platform(), os: release(), arch: arch(), cpu: cpus()[0]?.model,
    cores: cpus().length, memory: totalmem(),
  }
  const runs: Awaited<ReturnType<typeof coldTrial>>[] = []
  const total = values.trial ? 1 : 10
  // A competing browser or compiler would change the workload being measured.
  for (let index = 0; index < total; index++) {
    const run = await coldTrial(values.packaged, language)
    if (runs.length) {
      assert.equal(run.release, runs[0]!.release)
      assert.equal(run.coreRelease, runs[0]!.coreRelease)
      assert.equal(run.browser, runs[0]!.browser)
      assert.equal(run.target, runs[0]!.target)
    }
    runs.push(run)
    await Bun.write(join(directory, index + ".json"), JSON.stringify({ host, language, ...run }, null, 2))
    console.error("Completed", index + 1, "of", total, "isolated packaged trials")
  }
  const latency = distribution(runs.flatMap(run => run.times))
  const { release: web, coreRelease, target, browser } = runs[0]!
  const budgetMs = 100
  const outcome = values.trial ? "trial" : latency.p95 > budgetMs ? "over budget" : "within budget"
  const report = {
    host, browser, target, release: web, coreRelease, language, directory,
    keydownToPaintMs: latency, budgetMs, outcome,
  }
  await Bun.write(join(directory, "report.json"), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
  if (outcome === "over budget") process.exitCode = 1
}

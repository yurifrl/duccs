import { arch, cpus, platform, release, totalmem } from "node:os"
import { join } from "node:path"
import { distribution } from "@duck/contracts/measurements"
import { checkProvider } from "./check"

async function measure(language: string, directory: string) {
  const values = new Map<string, number[]>()
  let previous: unknown
  // Each run has exclusive use of this machine's test browser to avoid benchmark contention.
  for (let sample = 0; sample < 10; sample++) {
    const report = await checkProvider(language)
    const { release, build, target, browserVersion, v8 } = report
    const identity = { release, build, target, browserVersion, v8 }
    if (previous && JSON.stringify(identity) !== JSON.stringify(previous)) throw new Error("Build identity changed")
    previous = identity
    await Bun.write(join(directory, language + "-" + sample + ".json"), JSON.stringify(report, null, 2))
    const record = (name: string, ...data: number[]) => {
      if (!values.has(name)) values.set(name, [])
      values.get(name)!.push(...data)
    }
    record("transferBytes", Number(report.transferBytes))
    for (const [name, value] of Object.entries(report.timingsMs as Record<string, number | number[]>)) {
      if (Array.isArray(value)) record(name, ...value)
      else record(name, value)
    }
  }
  const summary = Object.fromEntries(Array.from(values, ([name, samples]) => [name, distribution(samples)]))
  return { identity: previous, summary }
}

if (import.meta.main) {
  const [, , directory, ...languages] = Bun.argv
  if (!directory || !languages.length) throw new Error("Usage: metrics.ts <output-dir> <language>...")
  const host = { platform: platform(), os: release(), arch: arch(), cpu: cpus()[0].model, cores: cpus().length, memory: totalmem() }
  // Concurrent language trials would also share the same CPU and filesystem.
  for (const language of languages) {
    const measurements = await measure(language, directory)
    await Bun.write(join(directory, language + ".json"), JSON.stringify({ host, language, ...measurements }, null, 2))
  }
}

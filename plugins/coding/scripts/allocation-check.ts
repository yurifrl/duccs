import { Profile } from "pprof-format"
import { withoutMarkers } from "./fixtures"
import { readReport } from "../src/browser/reports"
import { createBrowserProvider, type BrowserInput } from "../src/browser/provider"
import type { ProfileResult } from "../src/browser/allocations"
import { executeJob } from "../src/browser/assets"

const tools = createBrowserProvider(new URL("./coding/", location.href))
const evidence: Record<string, unknown> = { browser: navigator.userAgent }
const expected = [0, 64, 192, 128, 160, 160]

function read(bytes: Uint8Array, sampleRate: number) {
  const profile = Profile.decode(bytes)
  const strings = profile.stringTable.strings
  if (strings.some(text => /^https?:\/\//.test(text))) throw new Error("Allocation profile exposed a host URL")
  const metric = profile.sampleType.findIndex(type => strings[Number(type.type)] === "inuse_space")
  if (metric < 0) throw new Error("The profiler did not supply inuse_space")
  if (profile.sample.length === 0 && sampleRate > 1) return null
  const sites = profile.sample.map(sample => {
    const frames = sample.locationId.flatMap(locationId => {
      const location = profile.location.find(l => l.id === locationId)
      return location?.line.map(line => {
        const symbol = profile.function.find(f => f.id === line.functionId)
        return strings[Number(symbol?.name)]
      }) ?? []
    })
    return { bytes: Number(sample.value[metric]), site: frames.find(name => /site[ABC]/.test(name)) }
  })
  return { total: sites.reduce((sum, sample) => sum + sample.bytes, 0), sites }
}

async function check(input: BrowserInput, debug: boolean) {
  const mode = debug ? "dwarf" : "plain"
  const build = await tools.build(input, debug)
  if (!build.success || !build.artifact) throw new Error(build.stderr || "Allocation fixture did not build")
  const run = (sampleRate: number) => executeJob<ProfileResult & { snapshots: Uint8Array[] }>(
    new URL("./fixture/", location.href), "allocations",
    { bytes: build.artifact!.bytes, sampleRate }, AbortSignal.timeout(15_000))
  const [all, sampled] = await Promise.all([run(1), run(2048)])
  const live = all.snapshots.map(value => read(value, 1))
  const sparse = sampled.snapshots.map(value => read(value, 2048))
  evidence[mode] = { live, sampled: sparse, allocators: all.allocators }
  if (all.output.exitCode !== 0 || sampled.output.exitCode !== 0 || live.length !== expected.length ||
      live.some((value, index) => value?.total !== expected[index])) throw new Error("Wrong live allocation totals")
  for (const [index, names] of ["", "A", "AB", "B", "BC", "BC"].entries()) {
    const sites = live[index]?.sites.map(s => s.site?.match(/site([ABC])/)?.[1]).sort().join("")
    if (sites !== names) throw new Error("Missing allocation site at checkpoint " + index)
  }
  const plain = await tools.build(withoutMarkers(input), debug)
  const profile = await tools.profile(plain, 1)
  if (!debug) await fetch("/sample.pprof", { method: "POST", body: new Uint8Array(profile.bytes) })
  const exit = read(profile.bytes, 1)
  evidence[mode + "Exit"] = exit
  if (exit?.total !== expected.at(-1)) throw new Error("Exit snapshot disagrees without checkpoint imports")
}

async function probeAllocators(input: BrowserInput) {
  const build = await tools.build(input, false)
  if (!build.success || !build.artifact) throw new Error(build.stderr || "Allocator probe failed")
  const run = await executeJob<ProfileResult & { snapshots: Uint8Array[] }>(
    new URL("./fixture/", location.href), "allocations",
    { bytes: build.artifact.bytes, sampleRate: 1 }, AbortSignal.timeout(15_000))
  const observed = run.snapshots.map(bytes => read(bytes, 1)?.total)
  evidence.allocatorProbe = { names: run.allocators, observed, expected: [33, 62, 110, 62, 94, 0] }
  const measured = [33, 62, 158, 110, 142, 48]
  if (run.output.exitCode !== 0 || observed.join() !== measured.join())
    throw new Error("Allocator support changed. Recheck the POSIX and aligned allocator paths")
  const unmodified = withoutMarkers(input)
  const simple = (content: string) => ({ ...unmodified, files: [{ path: unmodified.entry, content }] })
  const [posix, aligned, missing, single] = await Promise.all([
    tools.build(unmodified, false),
    tools.build(simple(unmodified.files[0].content.replace("if (posix_memalign(&c, 16, 48))", "if (!(c = aligned_alloc(16, 48)))")), false),
    tools.build(simple("int main(void) { return 0; }"), false),
    tools.build(simple("#include <stdlib.h>\nvoid *volatile ptr; int main(void) { ptr = malloc(1); return ptr == NULL; }"), false),
  ])
  const results = await Promise.allSettled([posix, aligned, missing, single].map(program => tools.profile(program, 1)))
  evidence.coverage = results.map(result => result.status === "rejected" ? String(result.reason) : {
    allocators: result.value.allocators, live: read(result.value.bytes, 1), capturedAt: result.value.capturedAt,
  })
  if (results[0].status !== "rejected" || !String(results[0].reason).includes("posix_memalign"))
    throw new Error("POSIX profiling should be unavailable")
  if (results[1].status !== "fulfilled" || read(results[1].value.bytes, 1)?.total !== 0)
    throw new Error("Aligned allocation did not return to zero")
  if (results[2].status !== "rejected" || !String(results[2].reason).includes("recognized allocator"))
    throw new Error("Missing allocation symbols were accepted")
  if (results[3].status !== "fulfilled" || results[3].value.output.exitCode !== 0)
    throw new Error("One-byte allocation did not run")
  const byte = await readReport(results[3].value.bytes)
  evidence.firstByte = { expected: 1, reported: byte.metrics[0]?.total ?? null, empty: byte.empty }
  if (byte.metrics[0]?.total !== 1) throw new Error("Unobserved one-byte allocation")
}

async function imports() {
  const expected = {
    "wasm.pb": [160], "dhat.json": [192, 160, 224, 3], "massif.out": [192, 16], "memcheck.xml": [32, 128], "invalid.xml": [],
  }
  const checks = Object.entries(expected).map(async ([path, totals]) => {
    const bytes = new Uint8Array(await (await fetch("/reports/" + path)).arrayBuffer())
    const report = await readReport(bytes)
    if (totals.some((value, index) => value !== report.metrics[index]?.total)) throw new Error("Unexpected report " + path)
    if (path === "invalid.xml" && report.errors[0]?.kind !== "InvalidRead") throw new Error("Missing invalid read")
    return [path, { id: report.id, unit: report.metrics[0]?.unit, values: report.metrics.map(m => m.total), errors: report.errors }]
  })
  evidence.reports = Object.fromEntries(await Promise.all(checks))
}

try {
  const input = await (await fetch("/input")).json() as BrowserInput
  const fixture = (index: number): BrowserInput => ({
    ...input, language: "c", entry: input.files[index].path, files: [input.files[index]],
  })
  await Promise.all([check(fixture(0), false), check(fixture(0), true), probeAllocators(fixture(1)), imports()])
  evidence.passed = true
} catch (error) {
  evidence.error = error instanceof Error ? error.message : String(error)
} finally {
  await tools.dispose()
  document.querySelector("pre")!.textContent = JSON.stringify(evidence, null, 2)
  await fetch("/result", { method: "POST", body: JSON.stringify(evidence) })
}

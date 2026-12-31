import { expect, test } from "bun:test"
import { gzipSync } from "node:zlib"
import { Profile, ValueType } from "pprof-format"
import { reportLimits, type ReportInput } from "./browser/reports"
import { decodeReport } from "./browser/reports/reader"
import { metric } from "./browser/reports/values"

const fixture = (path: string) => Bun.file(new URL("../fixtures/reports/" + path, import.meta.url))
const decode = (bytes: Uint8Array, format: ReportInput["format"] = "auto") => decodeReport({ bytes, format })
const from = (text: string) => decode(new TextEncoder().encode(text))

test("DHAT uses t-gmax and exit, independently of the sites' own maxima", async () => {
  const report = await decode(await fixture("dhat.json").bytes())
  expect(report.format).toBe("dhat")
  expect(report.metrics.map(m => m.total)).toEqual([192, 160, 224, 3])
  const [peak, exit] = report.metrics
  expect(peak.stacks.map(s => s.value)).toEqual([128, 64])
  expect(exit.stacks.map(s => s.value)).toEqual([128, 32])
  expect(exit.stacks[1].frames[0]).toContain("siteC (allocations.c:10)")
})

test("Massif retains snapshot times, overhead, heap and leaf stacks", async () => {
  const report = await decode(await fixture("massif.out").bytes())
  expect(report.metrics[0].snapshot).toEqual({ index: 3, time: 208, unit: "B", peak: true })
  expect(report.metrics[0].total).toBe(192)
  expect(report.metrics[0].stacks.map(s => s.value)).toEqual([128, 64])
  expect(report.metrics[1].total).toBe(16)
  expect(report.metrics.slice(0, 3).map(m => m.name)).toEqual(["Live heap", "Heap overhead", "Stacks"])
  expect(report.metrics.filter(m => m.name === "Live heap")
    .sort((a, b) => a.snapshot!.index - b.snapshot!.index).map(m => [m.snapshot?.time, m.total]))
    .toEqual([[0, 0], [72, 64], [208, 192], [208, 192], [280, 128], [320, 160]])
})

test("Memcheck distinguishes recorded leak classes from a separate invalid access", async () => {
  const [leaks, fault] = await Promise.all(["memcheck.xml", "invalid.xml"].map(async name => decode(await fixture(name).bytes())))
  expect(leaks.metrics.map(m => [m.name, m.total])).toEqual([["Leak_DefinitelyLost", 32], ["Leak_StillReachable", 128]])
  expect(leaks.metrics[0].stacks[0].frames[1]).toContain("siteC")
  expect(fault.metrics).toHaveLength(0)
  expect(fault.errors).toEqual([{ kind: "InvalidRead", message: "Invalid read of size 1", frames: ["main (/source/invalid.c:5)"] }])
})

test("Chrome pprof keeps its sample period and known weights, including a gzip import", async () => {
  const data = await fixture("wasm.pb").bytes()
  const [report, compressed] = await Promise.all([decode(data), decode(gzipSync(data), "pprof")])
  expect(report.metrics).toEqual(compressed.metrics)
  expect(report.id).not.toBe(compressed.id)
  expect(report.id).toBe((await decode(data, "pprof")).id)
  expect(report.period).toEqual({ name: "space", unit: "bytes", value: 1 })
  const [space] = report.metrics
  expect(space.name).toBe("inuse_space")
  expect(space.unit).toBe("bytes")
  expect(space.total).toBe(160)
  expect(space.stacks.map(s => s.value)).toEqual([128, 32])
  expect(space.stacks[0].frames.join(" ")).toContain("siteB (wasm://")
  expect(space.stacks[1].frames.join(" ")).toContain("siteC (wasm://")
})

test("pprof preserves different units and empty sampling does not assert zero bytes", async () => {
  const profile = Profile.decode(await fixture("wasm.pb").bytes())
  profile.sampleType.push(ValueType.create({ type: profile.stringTable.dedup("objects"), unit: profile.stringTable.dedup("count") }))
  for (const sample of profile.sample) sample.value.push(1)
  const report = await decode(profile.encode())
  expect(report.metrics.map(m => [m.unit, m.total])).toEqual([["bytes", 160], ["count", 2]])
  profile.sample.length = 0
  profile.period = 2048
  const empty = await decode(profile.encode())
  expect(empty.empty).toBe(true)
  expect(empty.metrics).toHaveLength(0)
  expect(empty.period?.value).toBe(2048)
})

test("ties are ordered by location, equivalent call paths are grouped", () => {
  expect(metric("live", "bytes", [
    { frames: ["z (main.c:10)"], value: 5 }, { frames: ["z (main.c:2)"], value: 9 },
    { frames: ["z (main.c:10)"], value: 4 },
  ]).stacks).toEqual([{ frames: ["z (main.c:2)"], value: 9 }, { frames: ["z (main.c:10)"], value: 9 }])
})

test("reject oversized, truncated, inconsistent and externally resolved imports", async () => {
  const [xml, dhat, massif, profile] = await Promise.all([
    fixture("memcheck.xml").text(), fixture("dhat.json").text(), fixture("massif.out").text(), fixture("wasm.pb").bytes(),
  ])
  const oversized = new Uint8Array(reportLimits.bytes + 1)
  const frames = Array.from({ length: reportLimits.frames + 1 }, () => 1)
  const results = await Promise.allSettled([
    decode(oversized), decode(profile.slice(0, -1)), decode(profile, "memcheck"), decode(new Uint8Array([31, 139, 0])),
    from(xml.replace("</stack>", "</stack><stack>" + "<frame><ip>0x0</ip></frame>".repeat(frames.length) + "</stack>")),
    from(xml.slice(0, -30)), from(xml.replace("<leakedbytes>32", "<leakedbytes>-1")),
    from(xml.replace("<valgrindoutput>", '<!DOCTYPE valgrindoutput SYSTEM "https://invalid.example/"><valgrindoutput>')),
    from(xml.replace("<valgrindoutput>", '<!DOCTYPE x [<!ENTITY test "bad">]><valgrindoutput>')),
    from(xml.replace("<valgrindoutput>", '<valgrindoutput><xi:include href="file:///tmp/invalid"/>')),
    from(dhat.replace("[1,2]", JSON.stringify(frames))), from(dhat.slice(0, -6)), from(dhat.replace('"tb":64', '"tb":1e25')),
    from(massif.slice(0, -75)), from(massif.replace("n2: 192", "n2: 191")),
  ])
  for (const result of results) expect(result.status).toBe("rejected")
})

import { createBrowserProvider, type BrowserInput, type DebugSession } from "../src/browser/provider"
import { uri } from "../src/browser/project"
import { observations } from "./observations"
import { changedDependency, semanticCases, profiles, type Profile } from "./fixtures"

const evidence: Record<string, unknown> = { browser: navigator.userAgent, isolated: crossOriginIsolated }
const tools = createBrowserProvider(new URL("./coding/", location.href))
const timings: Record<string, number | number[]> = {}
const clock = () => Math.round(performance.now() * 10) / 10

async function timed<T>(name: string, run: () => Promise<T>) {
  const start = clock()
  const result = await run()
  timings[name] = Math.round((clock() - start) * 10) / 10
  return result
}
const targets = async () => (await (await fetch("/workers")).json()) as string[]
async function waitForTargets(matches: (urls: string[]) => boolean, limit: number) {
  const start = performance.now()
  let workers = await targets()
  while (!matches(workers) && performance.now() - start < limit) {
    await new Promise(resolve => setTimeout(resolve, 15))
    workers = await targets()
  }
  return workers
}

const report = (key: string, value: unknown) => {
  evidence[key] = value
  document.querySelector("pre")!.textContent = JSON.stringify(evidence, null, 2)
}
function expect(pass: unknown, description: string): asserts pass {
  if (!pass) throw new Error(description)
}

interface Location { uri: string; range: { start: { line: number; character: number }; end: { character: number } } }
interface Completion { label: string; detail?: string }

async function semantics(input: BrowserInput, changed: boolean) {
  const now = performance.now()
  const test = semanticCases[input.language]!
  const { position } = test
  const [hover, completion, locations, references] = await Promise.all([
    tools.language(input, "hover", position),
    tools.language(input, "completion", position) as Promise<{ items: Completion[] } | Completion[]>,
    tools.language(input, "definition", position) as Promise<Location | Location[]>,
    tools.language(input, "references", position) as Promise<Location[]>,
  ])
  const definition = Array.isArray(locations) ? locations : [locations]
  const members = Array.isArray(completion) ? completion : completion.items
  const relevant = members.filter(item => item.label.includes("len") || item.label.includes(test.extra))
  report(input.id + "Semantics", { hover, relevant, definition, references, ms: Math.round(performance.now() - now) })
  const type = test.types[Number(changed)]
  const column = test.columns[Number(changed)]
  expect(JSON.stringify(hover).includes(type), "Unexpected hover type")
  expect(relevant.some(item => item.label.includes("len") && item.detail?.includes(type)), "Unexpected completion")
  expect(relevant.some(item => item.label.includes(test.extra)) === changed, "Incorrect fields for header")
  expect(definition.some(d => d.uri === uri(input.files[1].path) && d.range.start.character === column
    && d.range.end.character === column + 3 && d.range.start.line === 0), "Wrong header definition")
  for (const [line, character] of test.reads) {
    expect(references.some(r => r.uri === uri(input.entry) && r.range.start.line === line
      && r.range.start.character === character), "Missing source reference")
  }
}

async function rejected(request: Promise<unknown>, reason: RegExp) {
  try { await request }
  catch (error) {
    const message = String(error)
    expect(reason.test(message), "Unexpected failure: " + message)
    return message
  }
  throw new Error("Unexpected success for " + reason)
}

async function stopDetails(debug: DebugSession, profile: Profile) {
  const state = debug.state
  expect(state.kind === "stopped", "Process exited early")
  const locals = await debug.inspect()
  report("locals", locals)
  const local = (name: string) => locals.find(v => v.name === name)
  const row = local("row")
  const bytes = local("bytes")
  expect(row?.variablesReference && bytes && (bytes.memoryReference || bytes.variablesReference), "Missing row or byte reference")
  async function byteAddress() {
    if (profile !== profiles.zig) return bytes!.memoryReference!
    const fields = await debug.children(bytes!.variablesReference)
    report("zigSlice", fields)
    const ptr = fields.find(field => field.name === "ptr")
    expect(ptr?.variablesReference, "Missing Zig slice pointer")
    const [first] = await debug.children(ptr.variablesReference)
    expect(first?.memoryReference, "Missing Zig slice element")
    return first.memoryReference
  }
  const address = byteAddress()
  const [members, data] = await Promise.all([
    debug.children(row.variablesReference), address.then(value => debug.readMemory(value, 0, 4)),
  ])
  report("members", members)
  report("bytes", Array.from(data, value => value?.toString(16) ?? "??").join(" "))
  expect(local("earlier")?.value === "37" && local("local")?.value === "42", "Invalid locals")
  expect(members.some(v => v.name === "len" && v.value === "37"), "Wrong row.len")
  if (profile.compiler === "clangd") expect(members.some(v => v.name === "more" && v.value === "0"), "Wrong row.more")
  if (profile === profiles.rust) expect(local("depth")?.value === "0", "Wrong recursion depth")
  expect(evidence.bytes === "44 55 43 43", "Unexpected memory bytes")
  expect(state.frames[0].name.includes("measure") && profile.frames.every((line, index) => state.frames[index]?.line === line),
    "Unexpected stack")
  const reference = await address
  if (profile === profiles.zig) await rejected(debug.readMemory(reference, 0, 5), /Invalid memory range/)
  report("invalidReads", await Promise.all([
    rejected(debug.inspect(Number.MAX_SAFE_INTEGER), /Unknown frame/),
    rejected(debug.children(-1), /Unknown or expired/),
    rejected(debug.readMemory("unissued", 0, 1), /Unknown or expired/),
    rejected(debug.readMemory(reference, 0, 257), /Invalid memory range/),
    rejected(debug.readMemory(reference, 0x100000000, 1), /Invalid memory range/),
  ]))
  const sequence = [state.frames[0].line]
  const pending = rejected(debug.readMemory(reference, 0, 4), /stop has expired/)
  for (const action of ["stepIn", "next", "stepOut"] as const) {
    const next = await debug.step(action)
    expect(next.kind === "stopped", "Exited before step completed")
    sequence.push(next.frames[0].line)
    if (action === "stepIn") report("expiredReads", await Promise.all([
      pending, rejected(debug.children(row.variablesReference), /Unknown or expired/),
      rejected(debug.readMemory(reference, 0, 4), /Unknown or expired/),
    ]))
  }
  report("steps", sequence)
  expect(sequence.join() === [profile.line, 3, 4, profile.line].join(), "Unexpected step sequence")
  let exit = await debug.step("continue")
  if (profile === profiles.zig && exit.kind === "stopped") {
    report("zigExitStop", exit)
    expect(exit.description?.includes("wasi proc exit"), "Unrecognized Zig termination")
    exit = await debug.step("continue")
  }
  report("exit", exit)
  expect(exit.kind === "exited" && exit.exitCode === 0 && exit.stdout === "43\n", "Wrong debug output")
}

async function check(input: BrowserInput) {
  report("language", input.language)
  const profile = profiles[input.language]
  const [main, header] = input.files
  let edited = input
  const test = semanticCases[input.language]
  if (test) {
    edited = {
      ...input, id: "edited",
      files: [main, { ...header, content: changedDependency(header.content, test) }],
    }
    if (input.language === "cpp") expect(main.content.slice(190, 193) === "len", "C++ fixture offset changed")
    await timed("semantic", () => semantics(input, false))
    await timed("header", () => semantics(edited, true))
    const warm: number[] = []
    // Measure one interaction at a time against the resident server.
    for (let i = 0; i < 20; i++) {
      const start = performance.now()
      const result = await tools.language(edited, "completion", test.position) as { items: Completion[] }
      expect(result.items.some(item => item.label.includes("len") && item.detail?.includes(test.types[1])), "Stale warm result")
      warm.push(Math.round((performance.now() - start) * 10) / 10)
    }
    timings.warm = warm
    if (input.language === "zig") {
      edited = { ...input, id: "restored" }
      await semantics(edited, false)
    }
  } else {
    report("semantics", "Unavailable until a matching language server passes")
  }
  const typo = { ...edited, id: "error", files: [
    { ...main, content: main.content.replace("row.len + 5", "row.typo + 5") }, ...edited.files.slice(1),
  ] }
  if (profile.compiler === "clangd") {
    const diagnostics = await tools.language(typo, "diagnostics", { line: 7, character: 23 }) as Location[]
    report("diagnostics", diagnostics)
    expect(diagnostics.some(d => d.range.start.line === 7 && d.range.start.character === 23 && d.range.end.character === 27),
      "Wrong diagnostic")
  }
  const invalid = await timed("compilerCheck", () => tools.check(typo))
  report("compilerError", { stderr: invalid.stderr?.slice(0, 2048), diagnostics: invalid.diagnostics })
  expect(!invalid.success && invalid.stderr && invalid.stderr.includes("typo"), "Missing compiler error")
  if (input.language === "rust") expect(invalid.stderr.includes("E0609") &&
    invalid.diagnostics?.some(d => d.lineNumber === 10 && d.columnNumber === 21), "Wrong Rust span")
  if (input.language === "zig") expect(invalid.stderr.includes("main.zig:8:23"), "Wrong Zig span")
  // Keep the Build, Run and Debug clocks independent. Debug includes its own compilation.
  const plain = await timed("build", () => tools.build(edited, false))
  expect(plain.success, plain.stderr || "Compilation failed")
  const output = await timed("run", () => tools.run(plain))
  report("run", output)
  expect(output.exitCode === 0 && output.stdout === "43\n" && !output.stderr, "Wrong plain output")
  const launch = performance.now()
  const dwarf = await timed("debugBuild", () => tools.build(edited, true))
  expect(dwarf.success, dwarf.stderr || "DWARF compilation failed")
  report("build", { plain: plain.digest, dwarf: dwarf.digest, producerDigest: dwarf.producerDigest })
  const debug = await timed("firstStop", () => tools.debug(dwarf, { path: main.path, line: profile.line }))
  timings.debug = Math.round((performance.now() - launch) * 10) / 10
  const live = await targets()
  report("workersWhileStopped", live)
  expect(live.some(url => url.endsWith("/lldb.worker.js")) && live.some(url => url.endsWith("/target.worker.js")),
    "Debug workers were not visible to Chrome")
  report("breakpoint", { resolved: debug.resolved, state: debug.state })
  report("replacementDenied", await rejected(tools.debug(dwarf, { name: "increment" }), /Close the current/))
  await stopDetails(debug, profile)
  await debug.dispose()
  const named = await tools.debug(dwarf, { name: "increment" })
  report("functionBreakpoint", { resolved: named.resolved, state: named.state })
  expect(named.state.kind === "stopped" && named.state.frames[0].line === profile.namedLine, "Wrong named breakpoint")
  await named.dispose()
  if (input.language === "cpp") {
    const absent = createBrowserProvider(new URL("./missing/", location.href))
    const invalidSource = { ...dwarf, input: { ...edited, files: [main, header] } }
    try {
      report("missingDebugger", await rejected(absent.debug(dwarf, { name: "increment" }), /not installed/))
      report("runAfterMissingDebugger", await tools.run(plain))
      report("unverifiedSource", await rejected(tools.debug(invalidSource, { name: "increment" }), /source SHA-256 mismatch/))
      report("missingModule", await rejected(tools.debug(plain, { name: "increment" }), /DWARF/))
      report("foreignBreakpoint", await rejected(tools.debug(dwarf, { path: "other/main.cpp", line: 10 }), /outside/))
    } finally { await absent.dispose() }
  }
  const lines = main.content.split("\n")
  lines.splice(profile.line, 0, profile.fault)
  const fault = { ...edited, id: "fault", files: [{ ...main, content: lines.join("\n") }, ...edited.files.slice(1)] }
  const faultBuild = await tools.build(fault, true)
  const faultSession = await tools.debug(faultBuild, { path: main.path, line: profile.line })
  const trap = await faultSession.step("continue")
  report("trap", trap)
  expect(trap.kind === "stopped" && trap.reason === "exception" && trap.frames.some(frame =>
    frame.line === profile.line + 1 && frame.name.includes("measure")), "Wrong source at trap")
  await faultSession.dispose()
  if (new URL(location.href).searchParams.has("compatibility")) {
    const probe = observations[input.language]
    if (probe) report("compatibility", await probe(input, tools))
  }
  const controller = new AbortController()
  const cancelled = tools.build(edited, false, controller.signal)
  const cancellation = cancelled.then(() => false, error => error?.name === "AbortError")
  const building = (urls: string[]) => urls.some(value => value.endsWith("/build.worker.js"))
  const running = await waitForTargets(building, 1000)
  expect(building(running), "Build worker unavailable for cancellation check")
  await timed("cancel", async () => {
    controller.abort()
    expect(await cancellation, "Build did not cancel")
    const workers = await waitForTargets(urls => !building(urls), 1000)
    report("workersAfterCancel", workers)
    expect(!building(workers), "Build worker did not exit after cancellation")
  })
  await timed("close", async () => {
    await tools.dispose()
    const workers = await waitForTargets(urls => !urls.length, 2000)
    report("workersAfterClose", workers)
    expect(!workers.length, "Orphaned worker")
  })
  report("timingsMs", timings)
  return edited
}

/** The screenshot summarizes the captured responses. The full JSON is retained in the test log. */
function renderEvidence(input: BrowserInput) {
  const text = (tag: string, content: string, style: string, parent = document.body) => {
    const el = document.createElement(tag)
    el.style.cssText = style
    el.textContent = content
    parent.append(el)
    return el
  }
  document.body.replaceChildren()
  document.body.style.cssText = "margin: 0 auto; max-width: 1140px; padding: 48px; color:#172029; background:#fafaf8; font: 17px system-ui"
  const mono = "font-family: ui-monospace, Menlo, monospace"
  const heading = "font-size: 14px; font-weight: 600; color:#52626f; text-transform:uppercase; letter-spacing:1.5px"
  text("div", "DUCCS     /     Browser provider check", heading)
  const title = text("h1", profiles[input.language].title + "   ·   wasm32-wasi", "margin: 12px 0 28px; font-size: 32px")
  text("span", evidence.editedSemantics ? "Passed" : "Runtime passed", "float:right;color:#13684f;font-size:19px;margin-top:8px", title)
  const grid = text("div", "", "display:grid;grid-template-columns:1.3fr 1fr;gap:40px;border-top:2px solid #34434e;padding-top:24px")
  const left = text("div", "", "", grid)
  const right = text("div", "", "", grid)
  text("div", input.entry, heading, left)
  const source = text("pre", "", mono + ";line-height:1.62;font-size:15px;margin:14px 0", left)
  const point = evidence.breakpoint as { state: { frames: { line: number; name: string }[] } }
  const frames = point.state.frames
  input.files[0].content.trimEnd().split("\n").forEach((line, i) => {
    const stop = frames[0].line === i + 1
    const color = stop ? "background:#dcefe5;color:#07543e;font-weight:600" : ""
    text("div", String(i + 1).padStart(2) + "   " + line, "padding-left:10px;" + color, source)
  })
  const rows = (label: string, pairs: string[][]) => {
    text("div", label, heading, right)
    for (const [name, value] of pairs) {
      const line = text("div", name, "color:#48555f;line-height:34px;border-bottom:1px solid #d8dde1;font-size:16px", right)
      text("span", value, mono + ";float:right;color:#122532;font-size:15px", line)
    }
    text("div", "", "height:22px", right)
  }
  const type = (kind: string) => (evidence[kind] as { relevant: Completion[] }).relevant.find(v => v.label.includes("len"))?.detail ?? ""
  const locals = evidence.locals as { name: string; value: string }[]
  const output = evidence.run as { stdout: string; exitCode: number }
  if (evidence.editedSemantics) rows(semanticCases[input.language]!.title, [
    ["row.len", type("originalSemantics") + " → " + type("editedSemantics")],
    ["Fields", (evidence.editedSemantics as { relevant: Completion[] }).relevant.map(v => v.label.trim()).join(", ")],
  ])
  else rows("Language service", [["Navigation", "Not verified"]])
  rows("LLDB   ·   WAMR", [
    ["Stopped", frames.slice(0, 2).map(f => f.name + " " + f.line).join("  /  ")],
    ...locals.filter(v => ["earlier", "local"].includes(v.name)).map(v => [v.name, v.value]),
    ["bytes", String(evidence.bytes)],
    ["Step in, over, out", (evidence.steps as number[]).join(" → ")],
  ])
  rows("WASI run", [["stdout", JSON.stringify(output.stdout)], ["Exit code", String(output.exitCode)]])
  text("footer", "DWARF  ·  SHA-256   " + (evidence.build as {dwarf: string}).dwarf,
    mono + ";border-top:1px solid #bfc9d1;padding-top:17px;color:#445363;font-size:14px")
}

try {
  const edited = await check(await (await fetch("/input")).json() as BrowserInput)
  report("passed", true)
  renderEvidence(edited)
} catch (error) {
  report("error", error instanceof Error ? error.message : String(error))
} finally {
  await tools.dispose()
  await fetch("/result", { method: "POST", body: JSON.stringify(evidence) })
}

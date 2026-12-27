import assert from "node:assert/strict"
import { mkdir, mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { extname, join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { type CodingLanguage, CodingLanguageSchema } from "@duck/contracts"
import { repoRoot } from "../src/compose"
import { beforeLanguage, checkWatches, openCodingFixture, request, type CodingFixture } from "./coding-fixture"
import { action, ask, button, checkbox, editor, evaluate, loaded, openFile, readLocals, selectMember, visible } from "./coding-scenario"

interface Input {
  entry: string
  files: Record<string, string>
  expected?: {
    line: number
    frames: number[]
    namedLine: number
    fault: string
    position: { line: number; character: number }
    edit?: {
      path: string; content: string; types: [string, string]; extra: string; restore: boolean
      reads: [number, number][]; column: number
    }
  }
}
type Trial = CodingLanguage | "heap"
const plugin = join(repoRoot(), "plugins/coding")
const screenshot = (dir: string, label: string) => ["screenshot", join(dir, label + ".png")]

function inView(selector: string, container: string) {
  return ["wait", "--fn", `(() => {
    const item = document.querySelector(${JSON.stringify(selector)})
    const panel = item?.closest(${JSON.stringify(container)})?.getBoundingClientRect()
    const rect = item?.getBoundingClientRect()
    return rect && panel && rect.height && rect.top >= panel.top && rect.bottom <= panel.bottom
  })()`]
}

/** Exercise the same live stop or report at both sizes from the approved editor mocks. */
function compareViews(dir: string, label: string, inspect?: string) {
  const resize = (width: string, height: string) => [
    ["set", "viewport", width, height],
    evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))"),
  ]
  const fit = inspect ? [inView(inspect, ".coding-panel")] : []
  return [
    ...resize("1440", "900"), ...fit, screenshot(dir, label),
    ...resize("720", "820"), ...fit, screenshot(dir, label + "-half"),
    ...resize("1440", "900"),
  ]
}

async function fixtureSource(name: Trial) {
  const proc = Bun.spawn([process.execPath, join(plugin, "scripts/check.ts"), "--fixture", name], { stdout: "pipe" })
  const [code, source] = await Promise.all([proc.exited, new Response(proc.stdout).text()])
  assert.equal(code, 0)
  return JSON.parse(source) as Input
}

const meta = process.platform === "darwin" ? "Meta" : "Control"
const undo = ["press", meta + "+z"]

async function changeHeader(fixture: CodingFixture, input: Input, dir: string) {
  const { browser, project } = fixture
  const { edit, position } = input.expected!
  if (!edit) return
  const path = join(project, edit.path)
  const original = input.files[edit.path]
  assert.ok(original)
  const main = join(project, input.entry)
  const focus = (name: string) => ["click", `button[title=${JSON.stringify(name)}]:not(.entry-menu)`]
  const symbol = () => [...selectMember(position.line + 1), ...action("Inspect symbol")]
  await browser(...symbol(), visible(edit.types[0]))
  await openFile(fixture, path)
  await browser(
    loaded(original.trim()), ["click", editor], ["press", meta + "+a"], ["keyboard", "inserttext", edit.content],
    loaded(edit.content.trim()), focus(main), loaded("row.len + 5"), ...symbol(), visible(edit.types[1]), screenshot(dir, "field"),
  )
  const select = selectMember(position.line + 1)
  const completions = await browser(
    ...select, ["press", "ArrowLeft"], ["press", "Control+Space"], ["wait", ".cm-completionLabel"],
    screenshot(dir, "members"), evaluate("[...document.querySelectorAll('.cm-completionLabel')].map(el => el.textContent)"),
    ["press", "Escape"],
  )
  const members = completions.at(-2)?.result
  assert.ok(Array.isArray(members))
  for (const name of ["len", edit.extra]) assert.ok(members.includes(name), "Missing completion " + name)
  await browser(
    ...select, ["press", "Shift+F12"],
    ...edit.reads.map(([line, ch]) => visible(input.entry + ":" + (line + 1) + ":" + (ch + 1))),
    screenshot(dir, "references"), ...select, ["press", "F12"], loaded(edit.content.trim()),
    visible(edit.path + ":1:" + (edit.column + 1)), screenshot(dir, "definition"),
    focus(main), loaded("row.len + 5"),
  )
  if (edit.restore) {
    // The new Zig field is required by the initializer. Restore its declaration before building.
    await browser(focus(path), loaded(edit.content.trim()), ["click", editor], undo, loaded(original.trim()),
      focus(main), loaded("row.len + 5"), ...symbol(), visible(edit.types[0]))
  }
  assert.equal(await Bun.file(path).text(), original, "The header changed on disk")
}

/** Compare a real build's output, correct the missing newline and rerun only the failed case. */
async function checkCases({ browser }: CodingFixture, dir: string) {
  const expected = (text: string) => ["find", "role", "textbox", "fill", text, "--name", "Expected stdout", "--exact"]
  await browser(
    button("Show Tests"), visible("Run tests"), button("Edit Case 1"), expected("43"), button("Done editing Case 1"),
    button("+ Case"), expected("43\n"), button("Done editing Case 2"),
    ["click", editor], ["press", "Control+Alt+Enter"], visible("1 of 2 passed"), screenshot(dir, "tests-failed"),
    button("Edit Case 1"), expected("43\n"), button("Done editing Case 1"),
    button("Run Case 1"), visible("2 of 2 passed"), ...compareViews(dir, "tests"),
  )
}

async function debug(fixture: CodingFixture, input: Input, language: CodingLanguage, dir: string) {
  const { browser } = fixture
  const { entry, expected } = input
  assert.ok(expected)
  const { line, frames, edit, position } = expected
  await changeHeader(fixture, input, dir)
  const use = position.line + 1
  const selected = await browser(...selectMember(use))
  assert.equal(selected.at(-1)?.result, "len")
  const issue = entry + ":" + use + ":" + (position.character + 1)
  await browser(
    ["keyboard", "inserttext", "typo"], loaded("row.typo + 5"),
    ...action("Build"), visible("Compilation failed"), visible(issue), screenshot(dir, "problem"),
  )
  await ask(fixture, "Where did the compiler report the error?", "Compiler location " + issue,
    selectMember(use, "typo"), "Build diagnostics and output")
  await browser(
    screenshot(dir, "diagnostic-answer"), ["click", editor], undo, loaded("row.len + 5"),
  )
  const run = await browser(
    ["click", ".coding-run"], visible("Exit code 0"), screenshot(dir, "run"),
    evaluate(`document.querySelector('[aria-label="Standard output"]')?.textContent`),
  )
  const stdout = run.at(-1)?.result
  assert.equal(stdout, "43\n")
  const offset = '[aria-label="Run memory offset"]'
  const page = await browser(
    button("Inspect memory"), visible("Completed run"), ["fill", offset, "0x100000000"],
    visible("Select a range inside the run."), ["fill", offset, "0"], button("Read"), visible("Run snapshot"),
    button("Next"), visible("+0004"), button("Previous"), visible("+0000"), screenshot(dir, "completed"),
    evaluate("document.querySelector('.coding-bytes .status')?.textContent"),
  )
  assert.match(String(page.at(-1)?.result), /^(?:[0-9a-f]{2} ){3}[0-9a-f]{2}$/)
  const stop = await browser(
    ["click", editor + " .cm-line:nth-child(" + line + ")"], ["press", "F9"],
    ["wait", ".cm-breakpoint button"], ["press", "F5"], ["wait", 'button[aria-label="Expand row"]'],
    button("Expand row"), ["wait", ".coding-locals .coding-locals"], ...compareViews(dir, "stop"), readLocals,
    evaluate("[...document.querySelectorAll('.coding-columns .coding-list button code')].map(node => node.textContent)"),
  )
  const stack = stop.at(-1)?.result
  assert.ok(Array.isArray(stack))
  assert.deepEqual(stack.slice(0, frames.length), frames.map(n => entry + ":" + n))
  const locals = stop.at(-2)?.result
  assert.ok(Array.isArray(locals))
  for (const value of ["earlier=37", "local=42", "len=37", ...(language === "rust" ? ["depth=0"] : [])])
    assert.ok(locals.includes(value), "Missing " + value)
  if (edit && !edit.restore) assert.ok(locals.includes(edit.extra + "=0"))
  const memory = language === "zig"
    ? [button("Expand bytes"), ["wait", 'button[aria-label="Expand ptr"]'], button("Expand ptr"),
      ["wait", 'button[aria-label="View memory for *ptr"]'], button("View memory for *ptr")]
    : [button("View memory for bytes")]
  const inspected = await browser(...memory, visible("44 55 43 43"), visible("DUCC"),
    evaluate("document.querySelector('.dock-stage')?.scrollTop"))
  assert.equal(inspected.at(-1)?.result, 0, "Nested memory navigation scrolled the workspace")
  await browser(...compareViews(dir, "memory"))
  const answer = language === "cpp" ? "The edited declaration, paused frame and four bytes all match."
    : entry + ":" + line + " · local = 42 · DUCC"
  await ask(fixture, "Check the local and read the four bytes at this stop.", answer, selectMember(use))
  await browser(["click", '[role="tab"][aria-label="Debug"]'], visible("Step in"), screenshot(dir, "answer"))
  // Each step consumes the previous stop. A caller frame can show the same file and line as the callee.
  const current = (n: number) => ["wait", "--fn",
    `document.querySelector(".coding-row:has(+ .coding-columns) button:first-child:enabled") && document.querySelector('.coding-columns .coding-list button:first-child code')?.textContent === ${JSON.stringify(entry + ":" + n)}`]
  await browser(
    evaluate(`(() => {
      const pane = document.querySelector(".cm-paused").closest(".cm-scroller")
      pane.scrollTop = pane.scrollHeight
    })()`),
    ["press", "F11"], current(3), inView(".cm-paused", ".cm-scroller"),
    ["press", "F10"], current(4), ["press", "Shift+F11"], current(line),
    ["press", "F5"], visible("Exited 0"),
  )
  await browser(
    ["fill", 'input[placeholder="Function name"]', "increment"], button("Set breakpoint"),
    button("Debug"), current(expected.namedLine), screenshot(dir, "named"), ["press", "Shift+F5"], visible("Debugger stopped"),
  )
  await checkCases(fixture, dir)
  const trap = await checkFault(fixture, input, dir)
  const saved = await checkEditing(fixture, input, dir)
  return { issue, stdout, answer, saved, completed: page.at(-1)?.result, locals, stack, steps: [line, 3, 4, line], named: expected.namedLine, trap }
}

/** All disk writes target one new file in the fixture's disposable linked directory. */
async function checkEditing({ browser, project, client, roomId }: CodingFixture, { entry, files }: Input, dir: string) {
  const name = "roundtrip" + extname(entry)
  const path = join(project, name)
  const source = files[entry]
  assert.ok(source)
  const status = (value: string) =>
    ["wait", "--fn", `document.querySelector('.file-saved-state')?.textContent === ${JSON.stringify(value)}`]
  const saved = status("On disk")
  const fileName = 'input[aria-label="File name"]'
  const relative = 'input[aria-label="Relative path"]'
  const draftRow = `.file-library [role="treeitem"][aria-label=${JSON.stringify(name)}]`
  await browser(
    button("New file"), ["wait", fileName], ["fill", fileName, name], button("Create"),
    status("In library"), ["wait", "--fn", `document.querySelector('${editor}')?.innerText.trim() === ""`],
    ["click", editor], ["keyboard", "inserttext", source], loaded("row.len + 5"), status("In library"),
    ["wait", "--fn", `(() => {
      const tabs = document.querySelector(".file-tabs")
      const active = tabs.querySelector(".active").getBoundingClientRect()
      return active.left >= tabs.querySelector("nav").getBoundingClientRect().right - 1 &&
        active.right <= tabs.getBoundingClientRect().right + 1
    })()`], screenshot(dir, "draft"),
  )
  const { files: library } = await request(client, "library.list", {})
  const file = library.find((item) => item.name === name && item.roomIds.includes(roomId))
  assert.ok(file, "Expected the draft in the channel library")
  assert.equal((await request(client, "library.read", { roomId, id: file.id })).text, source)
  assert.equal(await Bun.file(path).exists(), false, "Autosave created a file on disk")

  await browser(
    button("Close " + name), ["wait", draftRow], ["click", draftRow], status("In library"), loaded("row.len + 5"),
    ["click", editor], ["press", meta + "+s"], ["wait", relative], button("Cancel"), status("In library"),
  )
  assert.equal(await Bun.file(path).exists(), false, "Cancelling Save As created a file on disk")
  await browser(
    button("Save as…"), ["wait", relative], ["select", 'select[aria-label="Workspace"]', project],
    ["fill", relative, name], screenshot(dir, "save-as"), button("Save to disk"),
    ["wait", `button[aria-label=${JSON.stringify("Close " + path)}]`], saved,
  )
  assert.equal(await Bun.file(path).text(), source)
  assert.ok(!(await request(client, "library.list", {})).files.some((item) => item.id === file.id))

  const changed = "// External change\n" + source
  const draft = "// Local draft\n" + source
  const incoming = "// Second external change\n" + source
  await Bun.write(path, changed)
  await browser(
    loaded("// External change"), ["click", editor], ["press", meta + "+a"],
    ["keyboard", "inserttext", draft], loaded("// Local draft"),
  )
  await Bun.write(path, incoming)
  const conflict = await browser(
    visible("Disk changed. Your draft is preserved."), button("Compare"),
    visible("// Second external change"), loaded("// Local draft"), screenshot(dir, "conflict"),
    evaluate("document.querySelector('.file-actions > button:last-child')?.disabled"),
  )
  assert.equal(conflict.at(-1)?.result, true)
  assert.equal(await Bun.file(path).text(), incoming)
  await browser(button("Keep draft"), button("Save"), saved, loaded("// Local draft"))
  assert.equal(await Bun.file(path).text(), draft)
  return name
}

async function checkFault({ browser }: CodingFixture, { entry, expected }: Input, dir: string) {
  assert.ok(expected)
  const { line, fault } = expected
  // The debugger may have scrolled or virtualized earlier lines. Address the
  // fixture by document line and verify the cursor before inserting the trap.
  const atCall = ["wait", "--fn", `document.querySelector(".file-cursor")?.textContent.startsWith("Ln ${line},")`]
  const source = entry + ":" + (line + 1)
  const selected = ".coding-columns .coding-list button[aria-pressed=true] code"
  const pause = await browser(
    ["click", editor], ["press", meta + "+a"], ["press", "ArrowLeft"],
    ...Array.from({ length: line - 1 }, () => ["press", "ArrowDown"]),
    ["press", "End"], atCall, ["keyboard", "inserttext", "\n" + fault], loaded(fault.trim()),
    ["press", "ArrowUp"], atCall, ["press", "F9"], ...action("Show Debug"),
    // Dockview can mount a hidden panel one frame before its button becomes accessible.
    ["wait", "--fn", `[...document.querySelectorAll(".coding-row button:enabled")].some(button =>
      button.innerText === "Start debug" && button.checkVisibility() &&
      button.parentElement.querySelector("code")?.textContent === ${JSON.stringify(entry + ":" + line)})`],
    button("Start debug"),
    ["wait", 'button[aria-label="Expand row"]'], button("Continue"),
    ["wait", "--fn", `document.querySelector(${JSON.stringify(selected)})?.textContent === ${JSON.stringify(source)}`],
    screenshot(dir, "fault"), evaluate(`document.querySelector(${JSON.stringify(selected)})?.parentNode.textContent`),
    button("Stop"), visible("Debugger stopped"),
  )
  const frame = pause.at(-3)?.result
  assert.match(String(frame), /measure/)
  return frame
}

async function heap(fixture: CodingFixture, input: Input, dir: string) {
  const { browser } = fixture
  const report = (name: string) => [
    ["upload", 'input[aria-label="Import report"]', join(plugin, "fixtures/reports", name)],
    visible(name), visible("Report imported"),
  ]
  const metric = (index: number) => ["select", 'select[aria-label="Heap metric"]', String(index)]
  const result = await browser(
    ...action("Heap profiles"), visible("Profile allocations"), button("Profile allocations"), visible("Profile recorded"),
    visible("160 bytes"), ...compareViews(dir, "recorded", ".coding-sites"),
    evaluate("document.querySelector('.coding-heap').closest('.coding-panel').textContent"),
    evaluate("[...document.querySelectorAll('.coding-list .coding-row')].map(row => row.textContent)"),
  )
  assert.doesNotMatch(String(result.at(-2)?.result), /every 1 bytes|Sample period/)
  const sites = result.at(-1)?.result
  assert.ok(Array.isArray(sites))
  assert.doesNotMatch(sites.join(" "), /https?:\/\//)
  assert.match(sites[0], /128 bytes.*siteB/)
  assert.match(sites[1], /32 bytes.*siteC/)

  // An import replaces the same panel. Check each metric before loading the next file.
  await browser(
    ...report("wasm.pb"), visible("160 bytes"), visible("siteC"), ...compareViews(dir, "pprof", ".coding-sites"),
    ...report("dhat.json"), visible("192 bytes"), metric(1), visible("160 bytes"), screenshot(dir, "dhat"),
    metric(2), visible("224 bytes"), metric(3), visible("3 blocks"),
    ...report("memcheck.xml"), visible("Leak_DefinitelyLost"), visible("32 bytes"),
    metric(1), visible("Leak_StillReachable"), visible("128 bytes"), screenshot(dir, "memcheck"),
    ...report("invalid.xml"), visible("InvalidRead"), screenshot(dir, "invalid"),
  )
  const plot = await browser(
    ...report("massif.out"), visible("192 bytes"), ...compareViews(dir, "massif", ".coding-chart"),
    evaluate("document.querySelector('.coding-heap').textContent"),
    evaluate("document.querySelector('.coding-chart').closest('.coding-panel').textContent"),
    evaluate("[...document.querySelectorAll('.coding-chart button')].map(b => b.getAttribute('aria-label'))"),
  )
  const details = String(plot.at(-2)?.result)
  assert.doesNotMatch(String(plot.at(-3)?.result), /allocations\.c/)
  assert.doesNotMatch(details, /Build [a-f0-9]{8}/)
  assert.match(details, /collector version and time unknown/)
  const timeline = plot.at(-1)?.result
  assert.ok(Array.isArray(timeline))
  assert.deepEqual(timeline.map(label => label.split(" · ").at(-1)),
    ["0 bytes", "64 bytes", "192 bytes", "192 bytes", "128 bytes", "160 bytes"])
  assert.match(timeline[3], /recorded peak/)
  await browser(button(timeline.at(-1)), visible("Snapshot 5"), visible("160 bytes"),
    button("Record…"), visible("Profile allocations"), button("Record…"))
  const site = input.files[input.entry]!.split("\n").findIndex(line => line.includes("siteB(")) + 1
  assert.ok(site)
  const answer = "Live heap #3 · 192 bytes · siteB 128, siteA 64. Live heap #5 · 160 bytes · siteB 128, siteC 32. Total allocations are unavailable."
  await ask(fixture, "Compare the recorded peak and last snapshot. Is total allocation available?", answer, [
    ["click", editor + " .cm-line:nth-child(" + site + ")"], ["press", "Home"], ["press", "Shift+End"],
  ], "Current heap report")
  await browser(["click", '[role="tab"][aria-label="Heap"]'], visible("Snapshot 5"), screenshot(dir, "answer"))
  return { sites, timeline, answer }
}

export async function openProviderFixture(name: Trial, packaged?: string) {
  const input = await fixtureSource(name)
  const fixture = await openCodingFixture({ files: input.files, packaged })
  return { fixture, input }
}

export async function attachProject(fixture: CodingFixture, { entry, files }: Input) {
  await openFile(fixture, join(fixture.project, entry))
  await fixture.browser(
    button("Use as project"), visible("Attach project"), ...Object.keys(files).filter(path => path !== entry).map(checkbox),
    button("Attach project"), visible("No compiler errors"),
  )
}

async function trial(name: Trial, evidence: string, packaged?: string) {
  const dir = join(evidence, name)
  const { fixture, input } = await openProviderFixture(name, packaged)
  const { browser, client, roomId, release } = fixture
  try {
    const [environment] = await Promise.all([beforeLanguage(fixture), mkdir(dir, { recursive: true })])
    await attachProject(fixture, input)
    const result = name === "heap" ? await heap(fixture, input, dir) : await debug(fixture, input, name, dir)
    await checkWatches(client, roomId)
    const proof = { name, release, coreRelease: fixture.coreRelease, dir, environment, result }
    await Bun.write(join(dir, "report.json"), JSON.stringify(proof, null, 2))
    console.log(JSON.stringify(proof))
  } catch (error) {
    await browser(screenshot(dir, "failed")).catch(() => {})
    throw new Error(name + " failed, see " + dir, { cause: error })
  } finally { await fixture.close() }
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { packaged: { type: "string" }, language: { type: "string" }, evidence: { type: "string" } },
  })
  const evidence = values.evidence ? resolve(values.evidence) : await mkdtemp(join(tmpdir(), "duccs-provider-check-"))
  const cases: Trial[] = [...CodingLanguageSchema.options, "heap"]
  const remaining = cases.filter(name => !values.language || values.language === name)
  assert.ok(remaining.length, "Choose a language or heap")
  const failures: unknown[] = []
  // Bound parallel Chrome profiles and compiler memory, even with an idle CPU.
  await Promise.all(Array.from({ length: 2 }, async () => {
    while (remaining.length) await trial(remaining.shift()!, evidence, values.packaged).catch(error => failures.push(error))
  }))
  if (failures.length) throw new AggregateError(failures, "Failed coding provider trials")
}

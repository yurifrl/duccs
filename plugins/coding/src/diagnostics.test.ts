import { expect, test } from "bun:test"
import { buildDiagnostics, completions, diagnosticId, diagnostics, locations, offsets, position } from "./diagnostics"
import { type BrowserInput, uri } from "./browser/project"

const content = "😀\tvalue\nvalue\n"
const entry = "lib/source file.cpp"
const input: BrowserInput = { id: "revision", entry, language: "cpp", files: [{ path: entry, content }] }
const range = { start: { line: 0, character: 3 }, end: { line: 0, character: 8 } }

test("UTF-16 offsets and language locations round trip with a tab, emoji and repeated name", () => {
  for (let i = 0; i <= content.length; i++) {
    const point = position(content, i)
    expect(offsets(content, { start: point, end: point })).toEqual({ from: i, to: i })
  }
  const target = { path: entry, ...range }
  expect(locations(input, { targetUri: uri(entry), targetSelectionRange: range })).toEqual([target])
  expect(locations(input, [{ uri: uri(entry), range }])).toEqual([target])
  expect(() => locations(input, { uri: uri("other.cpp"), range })).toThrow("outside")
  expect(() => offsets(content, { ...range, end: { line: 0, character: 9 } })).toThrow("changed")
  expect(() => offsets(content, { start: range.end, end: range.start })).toThrow("Invalid")
  expect(diagnostics(input, [{ message: "wrong", code: 12, severity: 1, range }])).toEqual([
    { message: "wrong", code: "12", severity: "error", location: target },
  ])
})

test("rustc executable diagnostics link the temporary source path only to the captured entry", () => {
  const file = { path: "src/main.rs", content: "    let local = row.typo + 5;" }
  const rust: BrowserInput = { ...input, entry: file.path, language: "rust", files: [file] }
  const stderr = "error[E0609]: no field `typo`\n  --> /work/main.rs:1:21\n   |\nwarning: outside\n --> /work/lib.rs:1:21\n"
  const [local, other] = buildDiagnostics(rust, { stderr, success: false })
  expect(local.code).toBe("E0609")
  expect(local.location?.path).toBe(file.path)
  expect(offsets(file.content, local.location!)).toEqual({ from: 20, to: 24 })
  expect(other.location).toBeUndefined()
})

test("only compiler paths in the input are linked and a diagnostic keeps its identity as lines move", async () => {
  const stderr = "/workspace/" + entry + ":2:1: error: redeclared value\n/usr/inc.h:3:4: note: declared here"
  const [local, outside] = buildDiagnostics(input, { stderr, success: false })
  expect(local.location?.path).toBe(entry)
  expect(offsets(content, local.location!)).toEqual({ from: 9, to: 14 })
  expect(outside.location).toBeUndefined()
  const shifted = { ...local, location: { ...local.location!, start: { line: 2, character: 0 } } }
  expect(await diagnosticId(local, content)).toBe(await diagnosticId(shifted, "\n" + content))
  expect(completions({ items: [{ label: "value", insertText: "value(${1})" }] })[0].apply).toBe("value")
})

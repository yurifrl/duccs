import { Text } from "@codemirror/state"
import { type CodingDiagnostic, CodingLocationSchema, sha256Text } from "@duck/contracts"
import { z } from "zod"

import type { Compilation } from "./browser/compilers"
import { type BrowserInput, uri } from "./browser/project"
import type { Position } from "./language"

const documentOf = (content: string) => Text.of(content.split("\n"))
export function position(content: string, offset: number): Position {
  const line = documentOf(content).lineAt(offset)
  return { line: line.number - 1, character: offset - line.from }
}

export type Location = z.infer<typeof CodingLocationSchema>
export function offsets(content: string, range: Pick<Location, "start" | "end">) {
  const doc = documentOf(content)
  function offset(pos: Position) {
    const line = doc.line(pos.line + 1)
    if (pos.character < 0 || pos.character > line.length) throw new Error("Source position changed.")
    return line.from + pos.character
  }
  const from = offset(range.start), to = offset(range.end)
  if (to < from) throw new Error("Invalid source range.")
  return { from, to }
}

const range = CodingLocationSchema.pick({ start: true, end: true })
const location = z.union([
  z.object({ uri: z.string(), range }),
  z.object({ targetUri: z.string(), targetSelectionRange: range })
    .transform((item) => ({ uri: item.targetUri, range: item.targetSelectionRange })),
])

export function locations(input: BrowserInput, result: unknown): Location[] {
  const records = result === null ? [] : Array.isArray(result) ? result : [result]
  return records.map((value) => {
    const record = location.parse(value)
    const source = input.files.find((file) => uri(file.path) === record.uri)
    if (!source) throw new Error("Location is outside this project.")
    offsets(source.content, record.range)
    return { path: source.path, ...record.range }
  })
}

const snippet = z.union([z.string(), z.object({ value: z.string() }).transform((v) => v.value)])
export function description(result: unknown) {
  if (!result) return "No symbol at this position."
  const { contents } = z.object({ contents: z.union([snippet, z.array(snippet)]) }).parse(result)
  return Array.isArray(contents) ? contents.join("\n") : contents
}

const completion = z.object({ label: z.string(), detail: z.string().optional(), insertText: z.string().optional() })
export function completions(result: unknown) {
  if (!result) return []
  const records = z.union([z.array(completion), z.object({ items: z.array(completion) }).transform((v) => v.items)])
  return records.parse(result).map(({ label, detail, insertText }) => ({
    label: label.trim(), detail, apply: insertText && !insertText.includes("$") ? insertText : label.trim(),
  }))
}

const diagnostic = z.object({
  range, message: z.string(), severity: z.number().optional(), code: z.union([z.string(), z.number()]).optional(),
})

export function diagnostics(input: BrowserInput, raw: unknown): CodingDiagnostic[] {
  const entry = input.files.find((file) => file.path === input.entry)!
  return z.array(diagnostic).parse(raw).map((problem) => {
    offsets(entry.content, problem.range)
    return {
      location: { path: input.entry, ...problem.range }, message: problem.message,
      severity: problem.severity === 1 ? "error" : problem.severity === 2 ? "warning" : "note",
      ...(problem.code !== undefined && { code: String(problem.code) }),
    }
  })
}

/** Only map locations in the compiler's source table. Runtime paths and system headers stay unlinked. */
export function buildDiagnostics(input: BrowserInput, build: Compilation): CodingDiagnostic[] {
  const output: CodingDiagnostic[] = []
  function add(path: string, line: number, column: number, message: string, kind: string, code?: string) {
    const name = path.replace(/^\/workspace\//, "").replace(/^\.\//, "")
    const file = input.files.find((item) => item.path === name ||
      (input.language === "rust" && name === "main.rs" && item.path === input.entry))
    const row = file?.content.split("\n")[line - 1]
    const severity = kind.includes("warning") ? "warning" : kind.includes("note") ? "note" : "error"
    const problem: CodingDiagnostic = { message, severity, ...(code && { code }) }
    if (file && row !== undefined && column > 0 && column <= row.length + 1) {
      const start = { line: line - 1, character: column - 1 }
      const length = row.slice(column - 1).match(/^\w+/)?.[0].length ?? 1
      problem.location = { path: file.path, start, end: { ...start, character: Math.min(row.length, start.character + length) } }
    }
    output.push(problem)
  }
  for (const item of build.diagnostics ?? []) {
    const { message, lineNumber, columnNumber } = item
    const file = "filePath" in item && typeof item.filePath === "string" ? item.filePath :
      "fileName" in item && typeof item.fileName === "string" ? item.fileName : input.entry
    const severity = "severity" in item ? String(item.severity) : build.success ? "warning" : "error"
    const code = "code" in item && item.code != null ? String(item.code) : undefined
    add(file, lineNumber ?? 0, columnNumber ?? 0, message, severity, code)
  }
  // rustc emits JSON for check, but its executable build prints the primary span on the next line.
  if (!output.length && input.language === "rust") {
    const span = /^(error|warning|note)(?:\[(\w+)\])?: (.+)\r?\n[ \t]*--> (.+):(\d+):(\d+)\s*$/gm
    for (const [, kind, code, message, source, line, column] of (build.stderr ?? "").matchAll(span)) {
      add(source === "/work/main.rs" ? input.entry : source, Number(line), Number(column), message, kind, code)
    }
  }
  if (!output.length) {
    for (const match of (build.stderr ?? "").matchAll(/^(.+?):(\d+):(\d+):\s*(error|warning|note)(?:\[(\w+)\])?:\s*(.*)$/gm)) {
      add(match[1]!, Number(match[2]), Number(match[3]), match[6]!, match[4]!, match[5])
    }
  }
  if (!output.length && !build.success) output.push({ message: build.stderr || "Compilation failed.", severity: "error" })
  return output
}

export async function diagnosticId(issue: CodingDiagnostic, content: string) {
  const before = content.split("\n").slice(0, (issue.location?.start.line ?? 0) + 1).reverse()
  const symbol = before.map((line) => line.match(/\b(\w+)\s*\([^;]*\)\s*[^;]*\{/)?.[1]).find(Boolean)
  const message = issue.message.replace(/:\d+(?::\d+)?\b/g, "").replace(/\s+/g, " ").trim()
  return sha256Text(JSON.stringify([issue.location?.path, symbol, issue.code, message]))
}

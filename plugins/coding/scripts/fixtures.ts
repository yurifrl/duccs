import type { BrowserInput } from "../src/browser/provider"

export const fixtures: Record<string, string[]> = {
  cpp: ["main.cpp", "record.hpp"], c: ["main.c", "record.h"],
  rust: ["src/main.rs"], zig: ["main.zig", "values.zig"], allocations: ["allocations.c", "profile-allocators.c"],
}

const clangCase = {
  title: "clangd   ·   Header edit", position: { line: 7, character: 23 },
  types: ["unsigned int", "unsigned short"], extra: "more", reads: [[6, 25], [7, 23]],
  change: ["unsigned len;", "unsigned short len; unsigned more;"],
}
export const semanticCases = {
  c: { ...clangCase, columns: [33, 39] }, cpp: { ...clangCase, columns: [25, 31] },
  zig: {
    title: "ZLS   ·   Sibling edit", position: { line: 7, character: 22 },
    types: ["u32", "u16"], extra: "fresh", reads: [[6, 24], [7, 22], [13, 25]], columns: [28, 28],
    change: ["len: u32", "len: u16, fresh: u32"],
  },
  rust: undefined,
}

const clang = {
  line: 10, frames: [10, 15], namedLine: 4, fault: "  if (local == 42) __builtin_trap();", compiler: "clangd",
}
export const profiles = {
  c: { ...clang, title: "C17" }, cpp: { ...clang, title: "C++20" },
  rust: {
    title: "Rust 2021", line: 12, frames: [12, 8, 8, 17], namedLine: 4, compiler: "rustc",
    fault: '    if local == 42 { panic!("fixture"); }',
  },
  zig: {
    title: "Zig", line: 10, frames: [10, 15], namedLine: 3, compiler: "Zig",
    fault: "    if (local == 42) @trap();",
  },
}
export type Profile = typeof profiles[BrowserInput["language"]]

export function changedDependency(content: string, { change }: { change: string[] }) {
  return content.replace(change[0], change[1])
}

export function editorCase(name: string, files: BrowserInput["files"]) {
  if (!Object.hasOwn(profiles, name)) return
  const language = name as BrowserInput["language"]
  const { line, frames, namedLine, fault } = profiles[language]
  const semantic = semanticCases[language]
  const position = semantic?.position ?? { line: 9, character: 20 }
  const header = files[1]
  const edit = semantic && {
    path: header.path, content: changedDependency(header.content, semantic),
    reads: semantic.reads, column: semantic.columns[1],
    types: semantic.types, extra: semantic.extra, restore: language === "zig",
  }
  return { line, frames, namedLine, fault, position, edit }
}

export function withoutMarkers(input: BrowserInput) {
  const source = input.files[0]
  const content = source.content.replace(/__attribute__\(\(import_module.*\nextern void observe.*\n/, "")
    .replace(/  observe\(\d\);\n/g, "")
  return { ...input, id: "no-observer", files: [{ path: source.path, content }] }
}

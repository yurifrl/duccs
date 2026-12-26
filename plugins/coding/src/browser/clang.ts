import { guestLimits } from "./assets"
import type { BuildJob } from "./compilers"
import { createClangCompiler, type SupportedClangLanguage } from "@wasm-idle/llvm-core/clang"
import { type BrowserInput, project } from "./project"

export const clangTarget = "wasm32-wasi"
export const standards = { cppVersion: "C++20", cVersion: "C17" }
const languages: Partial<Record<BrowserInput["language"], SupportedClangLanguage>> = { c: "C", cpp: "CPP" }

export function clangLanguage(language: BrowserInput["language"]) {
  const kind = languages[language]
  if (!kind) throw new Error(`No Clang profile for ${language}`)
  return kind
}

export async function compileClang({ input, debug }: BuildJob) {
  const { entry, dependencies } = project(input)
  const language = clangLanguage(input.language)
  const compiler = await createClangCompiler({ runtimeBaseUrl: new URL("tools/clang/", location.href) })
  return compiler.compile({
    language, ...standards, target: clangTarget, code: entry.content,
    fileName: entry.path, activePath: entry.path, workspaceFiles: dependencies,
    maxWasmMemoryBytes: guestLimits.maxWasmMemoryBytes, debugMode: debug ? "lldb" : "none",
  })
}

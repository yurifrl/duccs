import type { BrowserClangArtifact, BrowserClangCompilerResult, DwarfDebugDescriptor } from "@wasm-idle/llvm-core/clang"
import type { BrowserInput } from "./project"

export interface DebugDescriptor extends Omit<DwarfDebugDescriptor, "compiler"> {
  compiler: { name: string }
}

export interface Module extends Omit<BrowserClangArtifact, "debug"> {
  debug?: DebugDescriptor
  sourcePaths?: Record<string, string>
}

export interface Compilation extends Omit<BrowserClangCompilerResult, "artifact"> {
  artifact?: Module
  producerDigest?: string
}

export interface BuildJob {
  input: BrowserInput
  debug: boolean
  checkOnly?: boolean
}

export type Compiler = (job: BuildJob) => Promise<Compilation>

interface Receipt {
  path: string
  bytes: number
  sha256: string
  uncompressedBytes?: number
  uncompressedSha256?: string
}

export const tools = () => new URL("tools/", location.href)

export async function receipts() {
  const response = await fetch(new URL("index.json", tools()), { redirect: "error" })
  if (!response.ok) throw new Error("Browser toolchains have not been built")
  const { files } = await response.json() as { files: Receipt[] }
  return (prefix: string) => Object.fromEntries(files.filter(file => file.path.startsWith(prefix))
    .map(({ path, ...receipt }) => [path.slice(prefix.length), receipt]))
}

import {
  executeBrowserClangArtifact, type BrowserClangArtifact, type BrowserWasiHost,
} from "@wasm-idle/llvm-core/clang"
import { guestLimits } from "./assets"
import { streams, validateImports } from "./wasi"

export interface ProgramInput {
  args: string[]
  stdin: string
}

interface RunJob {
  artifact: BrowserClangArtifact
  invocation?: ProgramInput & { programName: string }
}

export interface ProgramResult {
  exitCode: number | null
  stdout: string
  stderr: string
  trap?: { id: number; name: string; line: number }[]
  capturedAt: number
  memory?: ArrayBuffer
  error?: string
  truncated?: boolean
}

/** Plain builds have no verified source mapping. Keep only actual guest frames, never host URLs. */
function trapFrames(error: WebAssembly.RuntimeError) {
  const matches = (error.stack ?? "").matchAll(/wasm-function\[(\d+)\]:(0x[\da-f]+)/gi)
  return Array.from(matches, ([, index, offset], id) =>
    ({ id, name: "wasm-function[" + index + "] " + offset, line: 0 }))
}

export async function runGuest({ artifact, invocation }: RunJob): Promise<ProgramResult> {
  if (artifact.debug || artifact.debugMetadata || artifact.format !== "wasi-core-wasm") {
    throw new Error("Run requires a plain WASI module")
  }
  let instance: { current: WebAssembly.Instance | null } | undefined
  let streamsOf: BrowserWasiHost | undefined
  let output: Omit<ProgramResult, "memory" | "capturedAt">
  let input = invocation?.stdin || null
  try {
    output = await executeBrowserClangArtifact(artifact, {
      ...guestLimits,
      programName: invocation?.programName,
      args: invocation?.args,
      // WASI buffers each supplied chunk. Consume this case's UTF-8 text once, then EOF.
      stdin: input === null ? undefined : () => {
        const chunk = input
        input = null
        return chunk
      },
      extraImports: ({ host, module, instance: guest }) => {
        validateImports(module)
        streams(host)
        streamsOf = host
        instance = guest
        return {}
      },
    })
  } catch (error) {
    if (!(error instanceof Error) || !instance?.current || !streamsOf) throw error
    const streams = { stdout: streamsOf.stdout.getText(), stderr: streamsOf.stderr.getText() }
    if (error instanceof WebAssembly.RuntimeError) {
      output = { ...streams, exitCode: null, trap: trapFrames(error) }
      if (invocation) output.error = error.message
      else output.stderr += error.message
    } else if (invocation && "code" in error && error.code === "output-limit") {
      output = { ...streams, exitCode: null, error: error.message, truncated: true }
    } else throw error
  }
  // Tests must not publish a guest memory capture or retain one per result.
  if (invocation) return { ...output, capturedAt: Date.now() }
  // Growth invalidates the old buffer. Read once after the guest has stopped. The worker's
  // structured clone creates a detached-from-the-guest snapshot for this run only.
  const memory = instance?.current?.exports.memory
  return { ...output, capturedAt: Date.now(), memory: memory instanceof WebAssembly.Memory ? memory.buffer : undefined }
}

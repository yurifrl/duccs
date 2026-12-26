import {
  executeBrowserClangArtifact, type BrowserClangArtifact, type BrowserWasiHost,
} from "@wasm-idle/llvm-core/clang"
import { guestLimits } from "./assets"
import { streams, validateImports } from "./wasi"

export interface ProgramResult {
  exitCode: number | null
  stdout: string
  stderr: string
  trap?: { id: number; name: string; line: number }[]
  capturedAt: number
  memory?: ArrayBuffer
}

/** Plain builds have no verified source mapping. Keep only actual guest frames, never host URLs. */
function trapFrames(error: WebAssembly.RuntimeError) {
  const matches = (error.stack ?? "").matchAll(/wasm-function\[(\d+)\]:(0x[\da-f]+)/gi)
  return Array.from(matches, ([, index, offset], id) =>
    ({ id, name: "wasm-function[" + index + "] " + offset, line: 0 }))
}

export async function runGuest(artifact: BrowserClangArtifact): Promise<ProgramResult> {
  if (artifact.debug || artifact.debugMetadata || artifact.format !== "wasi-core-wasm") {
    throw new Error("Run requires a plain WASI module")
  }
  let instance: { current: WebAssembly.Instance | null } | undefined
  let streamsOf: BrowserWasiHost | undefined
  let output: Pick<ProgramResult, "exitCode" | "stdout" | "stderr" | "trap">
  try {
    output = await executeBrowserClangArtifact(artifact, {
      ...guestLimits,
      extraImports: ({ host, module, instance: guest }) => {
        validateImports(module)
        streams(host)
        streamsOf = host
        instance = guest
        return {}
      },
    })
  } catch (error) {
    if (!(error instanceof WebAssembly.RuntimeError) || !instance?.current || !streamsOf) throw error
    output = {
      exitCode: null, stdout: streamsOf.stdout.getText(),
      stderr: streamsOf.stderr.getText() + error.message, trap: trapFrames(error),
    }
  }
  // Growth invalidates the old buffer. Read once after the guest has stopped. The worker's
  // structured clone creates a detached-from-the-guest snapshot for this run only.
  const memory = instance?.current?.exports.memory
  return { ...output, capturedAt: Date.now(), memory: memory instanceof WebAssembly.Memory ? memory.buffer : undefined }
}

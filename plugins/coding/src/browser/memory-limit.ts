import { sha256Hex } from "@wasm-idle/llvm-core/debug"
import { guestLimits } from "./assets"
import type { Compilation } from "./compilers"

const page = 65_536

function leb(value: number) {
  const out = []
  do {
    const byte = value % 128
    value = Math.floor(value / 128)
    out.push(value > 0 ? byte | 128 : byte)
  } while (value > 0)
  return out
}

/**
 * The standalone Rust linker emits a defined memory without a maximum. Add the
 * limit before sealing the build. Code, data and DWARF sections remain byte-for-byte
 * identical. Imported/shared/64-bit memory requires a different execution profile.
 */
export function boundedModule(source: Uint8Array | ArrayBuffer) {
  const bytes = Uint8Array.from(source instanceof Uint8Array ? source : new Uint8Array(source))
  if (!WebAssembly.validate(bytes)) throw new Error("Invalid Wasm module")
  let pos = 8
  const read = () => {
    let value = 0
    for (let i = 0; i < 5 && pos < bytes.length; i++) {
      const next = bytes[pos++]
      value += (next & 127) * (128 ** i)
      if (!(next & 128)) return value
    }
    throw new Error("Invalid Wasm section")
  }
  while (pos < bytes.length) {
    const start = pos
    const id = bytes[pos++]
    const size = read()
    const end = pos + size
    if (id !== 5) { pos = end; continue }
    const count = read()
    const flags = read()
    if (count !== 1 || flags > 1) throw new Error("Expected a single wasm32 memory")
    const initial = read()
    const maximum = flags ? read() : guestLimits.maxWasmMemoryBytes / page
    if (initial > maximum || maximum * page > guestLimits.maxWasmMemoryBytes || pos !== end)
      throw new Error("Guest memory exceeds the configured limit")
    if (flags) return bytes
    const memory = [1, 1, ...leb(initial), ...leb(maximum)]
    const section = [5, ...leb(memory.length), ...memory]
    const bounded = new Uint8Array(bytes.length + section.length - (end - start))
    bounded.set(bytes.subarray(0, start))
    bounded.set(section, start)
    bounded.set(bytes.subarray(end), start + section.length)
    if (!WebAssembly.validate(bounded)) throw new Error("Invalid bounded module")
    return bounded
  }
  throw new Error("Guest requires a defined wasm32 memory")
}

export async function seal(result: Compilation): Promise<Compilation> {
  const { artifact } = result
  if (!result.success || !artifact) return result
  const original = await sha256Hex(artifact.bytes)
  if (artifact.debug && artifact.debug.moduleSha256 !== original) throw new Error("Compiler DWARF digest mismatch")
  const bytes = boundedModule(artifact.bytes)
  const moduleSha256 = await sha256Hex(bytes)
  const debug = artifact.debug && { ...artifact.debug, moduleSha256 }
  return { ...result, producerDigest: original, artifact: { ...artifact, bytes, debug, wasm: undefined } }
}

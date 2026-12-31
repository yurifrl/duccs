import { expect, test } from "bun:test"
import { boundedModule } from "./memory-limit"

const header = [0, 97, 115, 109, 1, 0, 0, 0]
const marker = [0, 4, 1, 120, 7, 8]

test("sealing an unbounded guest adds the native limit once and preserves custom sections", () => {
  const bytes = new Uint8Array([...header, 5, 3, 1, 0, 1, ...marker])
  const result = boundedModule(bytes)
  expect([...result]).toEqual([...header, 5, 5, 1, 1, 1, 128, 32, ...marker])
  expect(boundedModule(result)).toEqual(result)
  expect([...new Uint8Array(WebAssembly.Module.customSections(new WebAssembly.Module(result), "x")[0])]).toEqual([7, 8])
})

test("reject a missing memory, a guest above 256 MiB and malformed sections", () => {
  for (const section of [[], [5, 5, 1, 1, 1, 129, 32], [5, 4, 1, 0, 129, 32], [5, 255]]) {
    expect(() => boundedModule(new Uint8Array([...header, ...section]))).toThrow()
  }
})

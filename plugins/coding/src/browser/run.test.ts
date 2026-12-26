import { expect, test } from "bun:test"
import { createBrowserWasiHost } from "@wasm-idle/llvm-core/clang"
import { guestLimits } from "./assets"
import { streams, validateImports } from "./wasi"

function importing(module: string, name: string) {
  const string = (s: string) => [s.length, ...new TextEncoder().encode(s)]
  const item = [1, ...string(module), ...string(name), 0, 0]
  return new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, item.length, ...item,
  ]))
}

test("reject guest network imports, foreign host calls and the fixture observer", () => {
  expect(() => validateImports(importing("wasi_snapshot_preview1", "fd_write"))).not.toThrow()
  for (const [module, name] of [["wasi_snapshot_preview1", "sock_accept"], ["env", "load"], ["fixture", "observe"]]) {
    expect(() => validateImports(importing(module, name))).toThrow("Unsupported import")
  }
})

test("the fixed stdout and stderr share a byte budget and are not seekable", () => {
  const host = createBrowserWasiHost(guestLimits)
  streams(host)
  const [, stdout, stderr] = host.fds
  expect(stdout.fd_seek(0n, 0).ret).not.toBe(0)
  expect(stderr.fd_pwrite(new Uint8Array([1]), 0n).nwritten).toBe(0)
  const bytes = new Uint8Array(guestLimits.maxOutputBytes - 1).fill(65)
  expect(stdout.fd_write(bytes).nwritten).toBe(bytes.length)
  expect(stderr.fd_write(new Uint8Array([66])).nwritten).toBe(1)
  expect(host.stdout.getText().length).toBe(1024 * 1024 - 1)
  expect(host.stderr.getText()).toBe("B")
  expect(() => stdout.fd_write(new Uint8Array([10]))).toThrow("output exceeded")
})

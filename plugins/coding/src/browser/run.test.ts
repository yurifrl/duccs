import { expect, test } from "bun:test"
import { createBrowserWasiHost } from "@wasm-idle/llvm-core/clang"
import { guestLimits } from "./assets"
import { runGuest } from "./run"
import { streams, validateImports } from "./wasi"

// Tiny standalone fixtures only. All names, sections and instructions fit a one-byte LEB.
const wasmHeader = [0, 97, 115, 109, 1, 0, 0, 0]
const field = (bytes: number[]) => [bytes.length, ...bytes]
const ascii = (name: string) => field([...new TextEncoder().encode(name)])

function importing(module: string, name: string) {
  return new WebAssembly.Module(new Uint8Array([
    ...wasmHeader, 1, 4, 1, 96, 0, 0, 2, ...field([1, ...ascii(module), ...ascii(name), 0, 0]),
  ]))
}

// Write four bytes of argv[1] to stdout and read up to four stdin bytes into stderr.
function echoGuest() {
  const syscall = (name: string, type: number) => [...ascii("wasi_snapshot_preview1"), ...ascii(name), 0, type]
  const call = (index: number, ...args: number[]) => [...args.flatMap(arg => [0x41, arg]), 0x10, index, 0x1a]
  const store = (address: number, value: number) => [0x41, address, 0x41, value, 0x36, 2, 0]
  const start = [
    0, // no locals
    ...call(0, 0, 12), // argv = [0, 4], argument bytes starting at 12
    ...store(8, 4), // iovec at 4 now holds the argv[1] pointer and length
    ...call(1, 1, 4, 1, 44),
    ...store(4, 48), // read stdin into address 48, replacing the length at 8
    ...call(2, 0, 4, 1, 8),
    ...call(1, 2, 4, 1, 44),
    0x0b,
  ]
  const bytes = Uint8Array.from([
    ...wasmHeader,
    1, ...field([3, 96, 2, 127, 127, 1, 127, 96, 4, 127, 127, 127, 127, 1, 127, 96, 0, 0]),
    2, ...field([3, ...syscall("args_get", 0), ...syscall("fd_write", 1), ...syscall("fd_read", 1)]),
    3, ...field([1, 2]), // one function
    5, ...field([1, 1, 1, 1]), // one page of memory
    7, ...field([2, ...ascii("memory"), 2, 0, ...ascii("_start"), 0, 3]),
    10, ...field([1, ...field(start)]),
  ])
  return { bytes, target: "wasm32-wasi", format: "wasi-core-wasm" } as const
}

test("fresh WASI instances receive only their own literal arguments and stdin, with no memory retained", async () => {
  const artifact = echoGuest()
  const run = (arg: string, stdin: string) => runGuest({ artifact, invocation: { programName: "main.c", args: [arg], stdin } })
  const [one, two] = await Promise.all([run("a;é", "末"), run(" b *", "")])
  expect(one).toMatchObject({ stdout: "a;é", stderr: "末", exitCode: 0 })
  expect(two).toMatchObject({ stdout: " b *", stderr: "", exitCode: 0 })
  expect(one).not.toHaveProperty("memory")
})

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

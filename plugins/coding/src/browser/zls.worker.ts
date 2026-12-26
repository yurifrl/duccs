import { ConsoleStdout, Directory, File, type Inode, PreopenDirectory, WASI, WASIProcExit } from "@bjorn3/browser_wasi_shim"
import { fetchPinnedRuntimeAsset, verifyRuntimeAssetIntegrity } from "@wasm-idle/core"
import { BufferedExecutionInput, getJspi, suspendingWasiImports } from "@wasm-idle/core/jspi"
import { decompressGzip } from "@wasm-idle/core/runtime-asset-loader"
import untar from "@wasm-idle/core/runtime-tar"
import { createBrowserWasiHost } from "@wasm-idle/llvm-core/clang"
import { Emitter, Event, ReadableStreamMessageReader, WriteableStreamMessageWriter } from "vscode-jsonrpc/browser"
import { guestLimits } from "./assets"
import { receipts, tools } from "./compilers"
import type { Source } from "./project"
import { streams, validateImports } from "./wasi"

const utf8 = new TextEncoder()

function tree() {
  const entries = new Map<string, Inode>()
  function add(path: string, bytes: Uint8Array) {
    let directory = entries
    const parts = path.split("/")
    const name = parts.pop()!
    for (const part of parts) {
      if (!directory.has(part)) directory.set(part, new Directory([]))
      const child = directory.get(part)
      if (!(child instanceof Directory)) throw new Error("Invalid ZLS directory")
      directory = child.contents
    }
    directory.set(name, new File(bytes, { readonly: true }))
  }
  return { entries, add }
}

/** ZLS reads the same verified standard library as the selected Zig compiler. */
async function load() {
  const installed = (await receipts())("")
  const root = tools()
  const asset = (name: string) => fetchPinnedRuntimeAsset({
    url: new URL(name, root).href, receipt: installed[name], maxAssetBytes: 256 * 1024 ** 2,
  })
  const library = async () => {
    const expected = installed["wasm-zig/std.tar.gz"]
    const bytes = await decompressGzip(await asset("wasm-zig/std.tar.gz"), "std.tar.gz", expected.uncompressedBytes)
    await verifyRuntimeAssetIntegrity({ asset: "std.tar.gz", bytes, expected, stage: "uncompressed" })
    const lib = tree()
    untar(bytes, {
      pathEncoding: "utf-8",
      addDirectory() {},
      addFile(path, data) {
        if (path.startsWith("lib/") && /\.(zig|zon)$/.test(path)) lib.add(path.slice(4), data.slice())
      },
    })
    if (!lib.entries.has("std")) throw new Error("Missing Zig standard library")
    return new PreopenDirectory("/lib", lib.entries)
  }
  return Promise.all([asset("zls/zls.wasm").then(data => WebAssembly.compile(new Uint8Array(data))), library()])
}

/** JSON-RPC supplies byte framing. JSPI suspends just fd_read on the server's stdin. */
async function serve(files: Source[]) {
  const jspi = getJspi()
  if (!jspi) throw new Error("ZLS requires WebAssembly JSPI")
  const io = { onClose: Event.None, onEnd: Event.None, onError: Event.None }
  const replies = new Emitter<Uint8Array>()
  const reader = new ReadableStreamMessageReader({ ...io, onData: replies.event })
  reader.onError(error => globalThis.reportError(error))
  reader.listen(message => globalThis.postMessage(message))
  const input = new ReadableStream<Uint8Array>({ start(controller) {
    const writer = new WriteableStreamMessageWriter({
      ...io,
      write: async data => controller.enqueue(typeof data === "string" ? utf8.encode(data) : data),
      end: () => controller.close(),
    })
    globalThis.onmessage = ({ data }) => { void writer.write(data).catch(error => globalThis.reportError(error)) }
  } }).getReader()
  const stdin = new BufferedExecutionInput(async () => (await input.read()).value ?? null)
  const host = createBrowserWasiHost(guestLimits)
  host.fds[1] = new ConsoleStdout(data => replies.fire(data.slice()))
  streams(host)
  const project = tree()
  for (const file of files) project.add(file.path, utf8.encode(file.content))
  const [module, library] = await load()
  validateImports(module)
  const wasi = new WASI(["zls"], ["HOME=/"], [
    ...host.fds.slice(0, 3), new PreopenDirectory("/workspace", project.entries), library, new PreopenDirectory("/cache", new Map()),
  ])
  const instance = await WebAssembly.instantiate(module, {
    wasi_snapshot_preview1: suspendingWasiImports(jspi, wasi, wasi.fds[0], stdin),
  })
  wasi.initialize(instance as Parameters<WASI["initialize"]>[0])
  try {
    await jspi.promising(instance.exports._start as () => unknown)()
  } catch (error) {
    if (error instanceof WASIProcExit) throw new Error(host.stderr.getText() || error.message)
    throw error
  }
  throw new Error("ZLS stopped")
}

globalThis.onmessage = ({ data }: MessageEvent<Source[]>) => { void serve(data).catch(error => globalThis.reportError(error)) }

import { wasi } from "@bjorn3/browser_wasi_shim"
import type { BrowserWasiHost } from "@wasm-idle/llvm-core/clang"

/** Character streams are not seekable. Zig probes pwrite before switching to write. */
export function streams(host: BrowserWasiHost) {
  for (const fd of host.fds.slice(0, 3)) {
    fd.fd_seek = fd.fd_tell = () => ({ ret: wasi.ERRNO_SPIPE, offset: 0n })
    fd.fd_pwrite = () => ({ ret: wasi.ERRNO_SPIPE, nwritten: 0 })
    fd.fd_pread = () => ({ ret: wasi.ERRNO_SPIPE, data: new Uint8Array() })
  }
}

export function validateImports(module: WebAssembly.Module, extra?: WebAssembly.Imports) {
  for (const item of WebAssembly.Module.imports(module)) {
    const allowed = item.module === "wasi_snapshot_preview1" && !item.name.startsWith("sock_")
    if (item.kind !== "function" || (!allowed && !(extra && Object.hasOwn(extra, item.module) &&
        Object.hasOwn(extra[item.module], item.name))))
      throw new Error("Unsupported import " + item.module + "." + item.name)
  }
}

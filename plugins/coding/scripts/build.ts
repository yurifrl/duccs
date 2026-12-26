import { cp, mkdir, mkdtemp, readdir, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import { forEachAsset } from "@duck/contracts/release"
import { packages, sha256, sync, verifiedBytes, verify } from "./toolchains"

const debug = dirname(Bun.resolveSync("@wasm-idle/llvm-core/debug", import.meta.dir))
const clangd = dirname(Bun.resolveSync("@wasm-idle/lsp/clangd", import.meta.dir))
const browser = join(import.meta.dir, "../src/browser")
const workers = {
  "clangd.worker": join(clangd, "worker.js"),
  "lldb.worker": join(debug, "worker/lldb-worker.js"),
  "target.worker": join(debug, "worker/target-worker.js"),
  "build.worker": join(browser, "build.worker.ts"),
  "run.worker": join(browser, "run.worker.ts"),
  "allocations.worker": join(browser, "allocations.worker.ts"),
  "report.worker": join(browser, "report.worker.ts"),
  "zls.worker": join(browser, "zls.worker.ts"),
}

export async function browserBundle(entry: string, output: string) {
  const { outputs, logs, success } = await Bun.build({
    entrypoints: [entry], format: "esm", target: "browser", minify: true,
  })
  if (!success || outputs.length !== 1) throw new AggregateError(logs, `Failed browser bundle ${entry}`)
  await Bun.write(output, outputs[0])
}

/**
 * The pinned upstream worker exposes "prepare" but retains the compiled bytes.
 * A build-time entry in the same module transfers that artifact to our bounded
 * runner. No source gets served, and upstream compilation is untouched.
 */
const zigEntry = `
const dispatch = self.onmessage
self.onmessage = async event => {
  await dispatch(event)
  if (event.data.prepare && compiledArtifact) {
    const { bytes, debug } = compiledArtifact
    postMessage({ artifact: { bytes, debug: debug?.descriptor } })
  }
}
`

async function bundleZig(outDir: string) {
  const temp = await mkdtemp(join(import.meta.dir, "../node_modules/.cache/zig-"))
  const entry = "zig-source/worker/zig.ts"
  try {
    await forEachAsset([
      () => forEachAsset(packages["zig-worker"].files, async file => {
        const bytes = await verifiedBytes(file, { offline: true })
        const source = bytes.toString() + (file.output === entry ? zigEntry : "")
        await Bun.write(join(temp, file.output), source)
      }),
      async () => {
        await Bun.write(join(temp, "tsconfig.json"), JSON.stringify({
          compilerOptions: { paths: { "$lib/playground/*": ["./zig-source/*"] } },
        }))
      },
    ], start => start())
    await browserBundle(join(temp, entry), join(outDir, "zig.worker.js"))
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

const workerNames = [...Object.keys(workers).map(name => name + ".js"), "zig.worker.js"].sort()

async function workerIndex(outDir: string) {
  // Workers have their own module graph and cannot see the page's import map.
  const scanner = new Bun.Transpiler({ loader: "js" })
  const entries = await Promise.all(workerNames.map(async name => {
    const data = await Bun.file(join(outDir, name)).bytes()
    if (!data.length) throw new Error(`Empty worker ${name}`)
    const unresolved = scanner.scanImports(data)[0]
    if (unresolved) throw new Error(`Unresolved import in ${name}: ${unresolved.path}`)
    return { path: name, bytes: data.length, sha256: sha256(data) }
  }))
  return JSON.stringify({ format: 1, workers: entries })
}

/** Verification is independent of the download cache, the network and all compilers. */
export async function verifyProviders(outDir: string): Promise<void> {
  const files = await readdir(outDir, { withFileTypes: true })
  const allowed = new Set([...workerNames, "workers.json", "tools"])
  if (files.length !== allowed.size || files.some(file => !allowed.has(file.name) ||
      !(file.name === "tools" ? file.isDirectory() : file.isFile())))
    throw new Error("Incomplete or unexpected browser provider files")
  const [index, installed] = await Promise.all([
    workerIndex(outDir), Bun.file(join(outDir, "workers.json")).text(), verify(join(outDir, "tools")),
  ])
  if (installed !== index) throw new Error("Browser worker checksum mismatch")
}

export async function buildProviders(outDir: string, offline = false) {
  await mkdir(outDir, { recursive: true })
  const target = join(outDir, "tools")
  await forEachAsset([
    async () => {
      const root = await sync({ offline })
      await forEachAsset([
        () => cp(root, target, { recursive: true, force: false, errorOnExist: true }),
        () => bundleZig(outDir),
      ], start => start())
    },
    ...Object.entries(workers).map(([name, entry]) => () => browserBundle(entry, join(outDir, name + ".js"))),
  ], start => start())
  await Bun.write(join(outDir, "workers.json"), await workerIndex(outDir))
  await verifyProviders(outDir)
}

if (import.meta.main) {
  const dir = Bun.argv[2]
  if (!dir || dir.startsWith("-")) throw new Error("Usage: build.ts <empty-stage> [--offline]")
  await buildProviders(dir, Bun.argv.includes("--offline"))
}

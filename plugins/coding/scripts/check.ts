import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { forEachAsset } from "@duck/contracts/release"
import { browserBundle, buildProviders, verifyProviders } from "./build"
import { measureMemory } from "./memory"
import { editorCase, fixtures, withoutMarkers } from "./fixtures"
import { sha256 } from "./toolchains"

interface Asset { path: string; bytes: number }

async function inventory(root: string) {
  const [tools, workers] = await Promise.all([
    Bun.file(join(root, "tools/index.json")).text(), Bun.file(join(root, "workers.json")).text(),
  ])
  const files: Asset[] = [...JSON.parse(tools).files, ...JSON.parse(workers).workers]
  // Include both indexes, all shared workers and all notices in the base count.
  const sizes = { base: Buffer.byteLength(tools) + Buffer.byteLength(workers), zig: 0, rust: 0 }
  for (const { path, bytes } of files) {
    if (/^(wasm-zig\/|zls\/|zls\.worker\.js|zig\.worker\.js)/.test(path)) sizes.zig += bytes
    else if (path.startsWith("wasm-rust/")) sizes.rust += bytes
    else sizes.base += bytes
  }
  return { tools: sha256(tools), workers: sha256(workers), installedBytes: sizes }
}

async function sourceFiles(language: string) {
  if (!Object.hasOwn(fixtures, language)) throw new Error(`Unknown language ${language}`)
  const files = await Promise.all(fixtures[language].map(async path => ({
    path, content: await Bun.file(join(import.meta.dir, "../fixtures", language === "allocations" ? "" : language, path)).text(),
  })))
  return files
}

export async function checkProvider(language: string, installed?: string) {
  const files = await sourceFiles(language)
  await using scratch = await mkdtempDisposable(join(tmpdir(), "duccs-coding-"))
  const root = scratch.path
  const web = join(root, "web")
  const coding = installed ?? join(web, "coding")
  const session = "duccs-provider-" + crypto.randomUUID().slice(0, 8)
  const run = async (...args: string[]) => {
    const proc = Bun.spawn(["agent-browser", "--session", session, ...args], { stdout: "pipe", stderr: "pipe" })
    const [code, stdout, stderr] = await Promise.all([
      proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text(),
    ])
    if (code) throw new Error(stderr || stdout || "Chrome failed to start")
    return stdout
  }
  const result = Promise.withResolvers<Record<string, unknown>>()
  const requests = new Set<string>()
  const cdp = Promise.withResolvers<URL>()
  let transferBytes = 0
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const headers = {
        "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-eval' blob:; worker-src 'self' blob:; connect-src 'self'",
        "cache-control": "no-store",
      }
      const name = url.pathname.slice(1)
      if (!name) return new Response('<!doctype html><meta charset=utf-8><title>Duccs provider check</title><pre>Starting</pre><script type=module src=/experiment.js></script>',
        { headers: { ...headers, "content-type": "text/html" } })
      if (language === "allocations" && /^reports\/(?:dhat\.json|massif\.out|memcheck\.xml|invalid\.xml|wasm\.pb)$/.test(name))
        return new Response(Bun.file(join(import.meta.dir, "../fixtures", name)))
      if (name === "sample.pprof" && language === "allocations" && request.method === "POST" &&
          request.headers.get("origin") === url.origin) {
        const sample = new Uint8Array(await request.arrayBuffer())
        const output = process.env.DUCK_CODING_PPROF
        if (output && sample.length > 0 && sample.length < 64 * 1024) await Bun.write(output, sample)
        return new Response()
      }
      if (name === "workers") {
        const response = await fetch(await cdp.promise, { redirect: "error" })
        const targets = await response.json() as { type: string; url: string }[]
        return Response.json(targets.filter(target => target.type.endsWith("worker") &&
          !target.url.startsWith("chrome-extension://")).map(target => target.url))
      }
      if (name === "input") return Response.json({ id: "original", language, entry: files[0].path, files })
      if (name === "result" && request.method === "POST" && request.headers.get("origin") === url.origin) {
        result.resolve(await request.json() as Record<string, unknown>)
        return new Response()
      }
      if (!/^[a-zA-Z0-9._+/-]+$/.test(name) || name.split("/").some(s => s === ".." || s === ".")) return new Response(null, { status: 400 })
      const provider = name.startsWith("coding/")
      const file = Bun.file(provider ? join(coding, name.slice("coding/".length)) : join(web, name))
      if (!await file.exists()) return new Response(null, { status: 404 })
      if (provider) {
        headers["cache-control"] = "public, max-age=31536000, immutable"
        transferBytes += file.size
      }
      requests.add(name)
      return new Response(file, { headers })
    },
  })
  let launched = false
  let measure: Awaited<ReturnType<typeof measureMemory>> | undefined
  try {
    const experiment = language === "allocations" ? "allocation-check.ts" : "experiment.ts"
    await forEachAsset([
      () => installed ? verifyProviders(coding) : buildProviders(coding, process.env.DUCK_TOOLCHAINS_OFFLINE === "1"),
      () => browserBundle(join(import.meta.dir, experiment), join(web, "experiment.js")),
      ...(language === "allocations" ?
        [() => browserBundle(join(import.meta.dir, "allocation.worker.ts"), join(web, "fixture/allocations.worker.js"))] : []),
    ], start => start())
    launched = true
    await run("--profile", join(root, "chrome"), "--args",
      "--proxy-server=http://127.0.0.1:1,--disable-background-networking,--disable-component-update",
      "open", "about:blank")
    const endpoint = new URL((await run("get", "cdp-url")).trim())
    if (endpoint.hostname !== "127.0.0.1" && endpoint.hostname !== "localhost") throw new Error("Expected isolated local Chrome")
    cdp.resolve(new URL("http://" + endpoint.host + "/json/list"))
    const version = await (await fetch("http://" + endpoint.host + "/json/version", { redirect: "error" })).json() as {
      Browser: string; "V8-Version": string
    }
    const baseline = transferBytes
    if (process.env.DUCK_CODING_MEMORY === "1") measure = await measureMemory(endpoint, server.url.origin)
    const entry = new URL(server.url)
    if (process.env.DUCK_CODING_COMPATIBILITY === "1") entry.search = "compatibility"
    await run("batch", "open " + entry.href, "set viewport 1280 800", "snapshot -i")
    const timeout = setTimeout(() => result.reject(new Error("Browser check timed out")), 180_000)
    try {
      const report = await result.promise
      const memory = await measure?.()
      measure = undefined
      const release = await inventory(coding)
      Object.assign(report, {
        release, memory, browserVersion: version.Browser, v8: version["V8-Version"],
        target: language === "rust" ? "wasm32-wasip1" : "wasm32-wasi",
        requests: [...requests].sort(), transferBytes, beforeLanguageBytes: baseline,
      })
      console.log(JSON.stringify(report, null, 2))
      const screenshot = process.env.DUCK_CODING_SCREENSHOT
      if (screenshot) await run("screenshot", screenshot)
      if (report.error) throw new Error(String(report.error))
      return report
    } finally { clearTimeout(timeout) }
  } catch (error) {
    if (launched) console.error(await run("batch", "errors", "console").catch(() => "Browser unavailable"))
    throw error
  } finally {
    try {
      await measure?.().catch(() => {})
      if (launched) await run("close")
    } finally {
      await server.stop(true)
    }
  }
}

if (import.meta.main) {
  if (Bun.argv[2] === "--fixture") {
    const name = Bun.argv[3]
    const files = await sourceFiles(name === "heap" ? "allocations" : name)
    const entry = files[0].path
    const sources = name === "heap" ? withoutMarkers({ language: "c", id: "profile", files, entry }).files : files
    console.log(JSON.stringify({ entry, files: Object.fromEntries(sources.map(f => [f.path, f.content])),
      expected: editorCase(name, sources) }))
  } else {
    const [language = "cpp", flag, installed, extra] = Bun.argv.slice(2)
    if (flag && (flag !== "--assets" || !installed || extra)) {
      throw new Error("Usage: check.ts <language> [--assets <verified-directory>]")
    }
    await checkProvider(language, installed)
  }
}

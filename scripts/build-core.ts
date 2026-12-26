#!/usr/bin/env bun
import { cp, mkdir, writeFile } from "node:fs/promises"
import { join, relative, resolve } from "node:path"
import { forEachAsset, runtimePath, type Release } from "../packages/contracts/src/release"
import { DEFAULT_MODULE_FILES, findPluginModule } from "../packages/core/src/plugins/discover"
import { bundledPlugins, bundleEntry, type BundledPlugin } from "./release-plugins"
import { pluginsRoot, verifyWeb, webRoot } from "./build-web"
import { copyRelease, publish, rollback, verifiedRelease } from "./release"

const repo = resolve(import.meta.dir, "..")
const desktop = join(repo, "apps/desktop")
const out = resolve(process.env.DUCK_CORE_OUT ?? join(desktop, "src-tauri/core"))

/** Compiled programs have no checkout. The shell supplies the virtual directory
 * whose third parent is the bundle, the same layout compose.ts uses in source. */
async function compile(stage: string) {
  const program = join(stage, `duck-core-${targetTriple()}`)
  const job = Bun.spawn([
    process.execPath, "build", join(repo, "packages/app/src/index.ts"),
    "--compile", "--target=bun", "--define", "import.meta.dir=process.env.DUCK_CORE_ROOT",
    "--outfile", program,
  ], { cwd: repo, stdout: "inherit", stderr: "inherit" })
  if (await job.exited) throw new Error("The core did not compile")
}

/** Tauri's resource map consumes this generation alone and gives it the
 * stable "core" location used by the Rust launcher. */
async function packageDesktop(release: Release) {
  const folder = relative(join(desktop, "src-tauri"), release.dir)
  const config = { bundle: { resources: { [folder]: "core/" } } }
  const cli = Bun.spawn([process.execPath, "run", "build", "--config", JSON.stringify(config)], {
    cwd: desktop, stdout: "inherit", stderr: "inherit",
  })
  if (await cli.exited) throw new Error("Desktop packaging failed")
}

async function buildCore(packageApp: boolean) {
  const web = await verifiedRelease(webRoot)
  const plugins = bundledPlugins(pluginsRoot)
  await verifyWeb(web.dir, plugins)
  const { version } = await Bun.file(join(repo, "package.json")).json()
  return publish(out, async stage => {
    await forEachAsset([
      () => compile(stage),
      () => copyRelease(join(stage, "apps/web/dist"), web),
      () => writeFile(join(stage, "package.json"), JSON.stringify({ version })),
      ...plugins.map(plugin => () => pack(stage, plugin)),
    ], job => job())
  }, packageApp ? packageDesktop : undefined)
}

if (import.meta.main) {
  const release = Bun.argv.includes("--rollback") ? await rollback(out) :
    await buildCore(Bun.argv.includes("--desktop"))
  console.log(`Core release: ${release.dir}`)
}

/** All server entrypoints are bundled JS. Package files are explicit runtime
 * data, with no source tree, package manager metadata or local dependencies. */
export async function pack(stage: string, plugin: BundledPlugin) {
  const { manifest, dir } = plugin
  const entry = findPluginModule(dir, DEFAULT_MODULE_FILES)
  if (!entry) throw new Error(`Missing server entry for ${manifest.id}`)
  const target = join(stage, "plugins", manifest.id)
  const metadata = await Bun.file(join(dir, "package.json")).json()
  const files: string[] = metadata.files ?? []
  const workers: string[] = metadata.ducc?.workers ?? []
  for (const path of [...files, ...workers]) {
    if (!runtimePath(path)) throw new Error(`Invalid runtime path ${path}`)
  }
  await mkdir(target, { recursive: true })
  await forEachAsset([
    () => writeFile(join(target, "plugin.json"), JSON.stringify(manifest)),
    () => bundleEntry(entry, join(target, "src/index.js"), "bun"),
    ...workers.map(file => () => bundleEntry(join(dir, file), join(target, file.replace(/\.ts$/, ".js")), "bun")),
    ...files.map(file => () => cp(join(dir, file), join(target, file), { recursive: true })),
  ], job => job())
}

/** The target triple a Tauri build names this machine's core with. */
function targetTriple(): string {
  const compiler = Bun.which("rustc")
  const rustc = compiler && Bun.spawnSync([compiler, "-vV"], { stdout: "pipe", stderr: "pipe" })
  const host = rustc && rustc.exitCode === 0 ? /^host:\s*(\S+)/m.exec(rustc.stdout.toString())?.[1] : undefined
  if (host) return host
  const known: Record<string, string> = {
    "darwin arm64": "aarch64-apple-darwin",
    "darwin x64": "x86_64-apple-darwin",
    "linux x64": "x86_64-unknown-linux-gnu",
    "linux arm64": "aarch64-unknown-linux-gnu",
    "win32 x64": "x86_64-pc-windows-msvc",
    "win32 arm64": "aarch64-pc-windows-msvc",
  }
  const fallback = known[`${process.platform} ${process.arch}`]
  if (!fallback) throw new Error("No Rust host compiler or known platform target triple")
  return fallback
}

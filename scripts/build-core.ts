#!/usr/bin/env bun
import { cp, mkdir, writeFile } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Target, UPDATE_PUBLIC_KEY, feedUrl, hostTarget, targetOf } from "../packages/contracts/src/distribution"
import { forEachAsset, runtimePath, type Release } from "../packages/contracts/src/release"
import { VERSION_FILE, channelOf, readVersion } from "../packages/contracts/src/version"
import { DEFAULT_MODULE_FILES, findPluginModule } from "../packages/core/src/plugins/discover"
import { bundledPlugins, bundleEntry, type BundledPlugin } from "./release-plugins"
import { pluginsRoot, verifyWeb, webRoot } from "./build-web"
import { copyRelease, publish, rollback, verifiedRelease } from "./release"

const repo = resolve(import.meta.dir, "..")
const desktop = join(repo, "apps/desktop")
const out = resolve(process.env.DUCK_CORE_OUT ?? join(desktop, "src-tauri/core"))

/** Where Tauri leaves the installers of a build made for a named target. */
export function bundleDir(target: Target): string {
  return join(desktop, "src-tauri/target", target.rust, "release/bundle")
}

async function run(command: string[], cwd: string, failure: string) {
  const job = Bun.spawn(command, { cwd, stdout: "inherit", stderr: "inherit" })
  if (await job.exited) throw new Error(failure)
}

/** Compiled programs have no checkout. The shell supplies the virtual directory
 * whose third parent is the bundle, the same layout compose.ts uses in source. */
async function compile(stage: string, target: Target) {
  const program = join(stage, `duck-core-${target.rust}${target.platform === "win32" ? ".exe" : ""}`)
  await run([
    process.execPath, "build", join(repo, "packages/app/src/index.ts"),
    "--compile", `--target=${target.bun}`, "--define", "import.meta.dir=process.env.DUCK_CORE_ROOT",
    "--outfile", program,
  ], repo, "The core did not compile")
  if (target.platform === "darwin") await sign(program)
}

/** Apple notarizes an app only when every program inside it is signed with the hardened
 * runtime, and Tauri signs none of what it copies as a resource. That runtime forbids the
 * memory a JavaScript engine compiles into unless the signature permits it. The inventory
 * records the bytes that ship, so the program is signed here, before it is counted. Without
 * an identity the signature Bun gave it stays, which this machine alone accepts. */
async function sign(program: string) {
  const identity = process.env.APPLE_SIGNING_IDENTITY
  if (!identity) return
  await run([
    "codesign", "--force", "--timestamp", "--options", "runtime",
    "--entitlements", join(import.meta.dir, "bun.entitlements.plist"), "--sign", identity, program,
  ], repo, "The core was not signed")
}

/** Tauri's resource map consumes this generation alone and gives it the stable "core"
 * location used by the Rust launcher. The same file tells the shell what it cannot read
 * from the core it carries: the build's version, the feed a build of its channel is
 * replaced from, and the key an update must be signed with. The signature has to name the
 * version it was made for, so a feed cannot offer an old build under a newer number. An
 * archive the updater can install is made only where the private half of that key is. */
function packageDesktop(target: Target, named: boolean, bundles?: string) {
  return async (release: Release) => {
    const version = readVersion(release.dir)
    const config = join(dirname(release.dir), "tauri.conf.json")
    await writeFile(config, JSON.stringify({
      version,
      bundle: {
        resources: { [relative(join(desktop, "src-tauri"), release.dir)]: "core/" },
        createUpdaterArtifacts: !!process.env.TAURI_SIGNING_PRIVATE_KEY,
      },
      plugins: {
        updater: {
          pubkey: UPDATE_PUBLIC_KEY,
          endpoints: [feedUrl(channelOf(version))],
          requireSignedVersion: true,
        },
      },
    }))
    await run([
      process.execPath, "run", "build", "--config", config,
      ...(named ? ["--target", target.rust] : []),
      ...(bundles ? ["--bundles", bundles] : []),
    ], desktop, "Desktop packaging failed")
  }
}

async function buildCore(target: Target, packageApp?: (release: Release) => Promise<void>) {
  const web = await verifiedRelease(webRoot)
  const plugins = bundledPlugins(pluginsRoot)
  await verifyWeb(web.dir, plugins)
  return publish(out, async stage => {
    await forEachAsset([
      () => compile(stage, target),
      () => copyRelease(join(stage, "apps/web/dist"), web),
      () => cp(join(repo, VERSION_FILE), join(stage, VERSION_FILE)),
      ...plugins.map(plugin => () => pack(stage, plugin)),
    ], job => job())
  }, packageApp)
}

if (import.meta.main) {
  // A build is for this machine unless a target is named. Naming one, even this machine's,
  // puts Tauri's output under that target's folder, which is where a release collects it.
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      rollback: { type: "boolean" },
      desktop: { type: "boolean" },
      target: { type: "string" },
      bundles: { type: "string" },
    },
  })
  const target = values.target ? targetOf(values.target) : hostTarget()
  const release = values.rollback ? await rollback(out) : await buildCore(
    target, values.desktop ? packageDesktop(target, !!values.target, values.bundles) : undefined,
  )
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

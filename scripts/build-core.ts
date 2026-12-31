#!/usr/bin/env bun
import { cp, mkdir, mkdtemp, rmdir, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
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

/** The program a bundle starts with: what it is called for a platform, and the source it runs. */
export interface Program {
  file(target: Target): string
  entry: string
}

/** The core the desktop shell carries. The shell finds it by this prefix (CORE_PREFIX in lib.rs). */
const CORE: Program = {
  file: target => `duck-core-${target.rust}${target.platform === "win32" ? ".exe" : ""}`,
  entry: join(repo, "packages/app/src/index.ts"),
}

/** Where a Linux package keeps the core, which the shell finds from its own program in
 * `/usr/bin` (CORE_SHARE in lib.rs). Everywhere else the core is one of Tauri's resources.
 * On Linux those land under `/usr/lib`, where the tool that builds an AppImage rewrites every
 * program it finds; a program Bun compiled does not start after that on arm64, and on x64 it
 * is no longer the program that was built. The tool leaves `/usr/share` alone. */
export const LINUX_CORE = "/usr/share/ducc/core"

/** Where Tauri leaves the installers of a build made for a named target. */
export function bundleDir(target: Target): string {
  return join(desktop, "src-tauri/target", target.rust, "release/bundle")
}

async function run(command: string[], cwd: string, failure: string) {
  const job = Bun.spawn(command, { cwd, stdout: "inherit", stderr: "inherit" })
  if (await job.exited) throw new Error(failure)
}

/** A compiled program has no checkout to read. Bun replaces every `import.meta.dir` in it
 * with the value of DUCK_CORE_ROOT, and the program gives that a value before any of its
 * modules load: a virtual directory three folders below the one it sits in, which is how
 * deep compose.ts sits in a checkout. So it finds its plugins and web release beside itself,
 * wherever it was installed, and whoever starts it may still name another place. */
async function compile(stage: string, target: Target, program: Program) {
  const entry = join(dirname(stage), "entry.ts")
  await writeFile(entry, [
    'import { realpathSync } from "node:fs"',
    'import { dirname, join } from "node:path"',
    'process.env.DUCK_CORE_ROOT ||= join(dirname(realpathSync(process.execPath)), "share", "duck", "root")',
    `await import(${JSON.stringify(program.entry)})`,
  ].join("\n"))
  const file = join(stage, program.file(target))
  await run([
    process.execPath, "build", entry,
    "--compile", `--target=${target.bun}`, "--define", "import.meta.dir=process.env.DUCK_CORE_ROOT",
    ...absent(target), "--outfile", file,
  ], repo, `${program.file(target)} did not compile`)
  if (target.platform === "darwin") await sign(file)
}

/** What the bundler is told not to look for. A package with native code names one package for
 * each system it runs on, and a program carries the one for its target. The Linux targets are
 * built against glibc, so a package's musl build is never loaded by them, and it is not
 * installed where they are built. */
function absent(target: Target): string[] {
  return target.platform === "linux" ? ["--external", "*-musl"] : []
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
  ], repo, `${program} was not signed`)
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
    await using core = await reachable(release.dir)
    const carried = relative(join(desktop, "src-tauri"), core.dir)
    const files = { files: { [LINUX_CORE]: carried } }
    await writeFile(config, JSON.stringify({
      version,
      bundle: {
        ...(target.platform === "linux"
          ? { linux: { deb: files, appimage: files } }
          : { resources: { [carried]: "core/" } }),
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
      // A workflow run started again with debug logging also shows what the tools Tauri
      // runs printed. Without this a failed bundle says only which tool failed.
      ...(process.env.RUNNER_DEBUG ? ["--verbose"] : []),
    ], desktop, "Desktop packaging failed")
  }
}

/** The tool that builds the Windows installer opens no path longer than 260 characters. A
 * generation sits in a folder named by 64 of them and holds a web release named by 64 more, so
 * on Windows the packager is shown the same folder through a short name. */
async function reachable(dir: string) {
  if (process.platform !== "win32") return { dir, async [Symbol.asyncDispose]() {} }
  const parent = await mkdtemp(join(tmpdir(), "ducc-"))
  const short = join(parent, "core")
  await symlink(dir, short, "junction")
  return {
    dir: short,
    // Remove the name alone, never what it names.
    async [Symbol.asyncDispose]() {
      await rmdir(short)
      await rmdir(parent)
    },
  }
}

/** One generation of a bundle: a program, the web release it serves, the plugins it loads
 * and the version it carries. `beforeSelect` sees the verified generation before it becomes
 * the current one, which is where the desktop app is packaged around it. */
export async function buildBundle(
  root: string, target: Target, program: Program, beforeSelect?: (release: Release) => Promise<void>,
) {
  const web = await verifiedRelease(webRoot)
  const plugins = bundledPlugins(pluginsRoot)
  await verifyWeb(web.dir, plugins)
  return publish(root, async stage => {
    await forEachAsset([
      () => compile(stage, target, program),
      () => copyRelease(join(stage, "apps/web/dist"), web),
      () => cp(join(repo, VERSION_FILE), join(stage, VERSION_FILE)),
      ...plugins.map(plugin => () => pack(stage, plugin)),
    ], job => job())
  }, beforeSelect)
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
  const release = values.rollback ? await rollback(out) : await buildBundle(
    out, target, CORE, values.desktop ? packageDesktop(target, !!values.target, values.bundles) : undefined,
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

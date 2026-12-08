#!/usr/bin/env bun
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

/**
 * Builds the core into one executable the desktop shell can carry (§11, Stage
 * 10). `bun build --compile` writes `duck-core-<target triple>` — Tauri's
 * sidecar name — and this script puts beside it the two things the core reads
 * at run time: the web build and the bundled plugins.
 *
 * **Where the core looks.** `repoRoot()` in `packages/app/src/compose.ts` is
 * three folders above `import.meta.dir`, and `import.meta.dir` inside a
 * compiled binary is Bun's own `/$bunfs/root`, not the executable's folder. The
 * compile below therefore replaces `import.meta.dir` with `process.env.DUCK_CORE_ROOT`,
 * so the binary has no path baked in: the shell sets that variable to a folder
 * three levels below the one holding `plugins` and `apps/web/dist` (it owns that
 * value; `BUILD_ROOT` in `shell.rs`), and `repoRoot()` resolves to the bundle.
 *
 * **Why a plugin is one file.** A compiled binary resolves packages for a
 * module it imports from disk only when that package's `package.json` has no
 * `exports` map (Bun 1.4.4: the map is ignored and the package is reported
 * missing, whatever the conditions say — `@duck/contracts` and `zod` both
 * carry one). A plugin packed into one module has no package left to resolve,
 * so each plugin's entry is bundled into the copy and its views and manifest
 * stay exactly as they are. A plugin whose entry does not bundle — the checkout
 * is mid-change, or the plugin is broken — is copied as sources and the
 * bundler's reason is printed here; the core then reports it in its own load
 * report, as it does when run from sources.
 */

const repo = resolve(import.meta.dir, "..")
/** The folder the shell's bundle carries; `tauri.conf.json` names it `core`. */
const out = resolve(process.env.DUCK_CORE_OUT ?? join(repo, "apps", "desktop", "src-tauri", "core"))
const web = join(repo, "apps", "web", "dist")
const plugins = join(repo, "plugins")

const triple = targetTriple()
const program = join(out, `duck-core-${triple}`)

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

step(`compiling the core into ${program}`)
const compile = Bun.spawnSync(
  [
    process.execPath,
    "build",
    join(repo, "packages", "app", "src", "index.ts"),
    "--compile",
    "--target=bun",
    "--define",
    "import.meta.dir=process.env.DUCK_CORE_ROOT",
    "--outfile",
    program,
  ],
  { cwd: repo, stdout: "inherit", stderr: "inherit" },
)
if (compile.exitCode !== 0) {
  process.stderr.write("the core did not compile\n")
  process.exit(compile.exitCode ?? 1)
}

if (!existsSync(join(web, "index.html"))) {
  process.stderr.write("the web app is not built: run `bun run build:web` first\n")
  process.exit(1)
}
step("copying the web build")
cpSync(web, join(out, "apps", "web", "dist"), { recursive: true })

// The core reads its own version from the root `package.json` at run time, and the bundle is that
// root: `DUCK_CORE_ROOT` three levels below it, so copying the file keeps the version off the wire.
step("copying the root manifest")
cpSync(join(repo, "package.json"), join(out, "package.json"))

step("copying the bundled plugins")
mkdirSync(join(out, "plugins"), { recursive: true })
let packed = 0
for (const id of pluginIds()) {
  const from = join(plugins, id)
  const to = join(out, "plugins", id)
  copy(from, to, (path) => !path.includes(`${join(from, "node_modules")}`))
  if (pack(id, from, to)) packed += 1
}

step(`the bundle is ${out}`)

const size = statSync(program).size
step(`built ${program} (${(size / 1024 / 1024).toFixed(0)} MB), ${packed}/${pluginIds().length} plugins packed`)

/** The plugin folders, in the order the host scans them. */
function pluginIds(): string[] {
  return readdirSync(plugins, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

/**
 * Packs a plugin's entry into the copy, so the core needs no package resolution
 * for it. Returns whether the copy now holds a packed entry.
 */
function pack(id: string, from: string, to: string): boolean {
  const entry = join(from, "src", "index.ts")
  const target = join(to, "src", "index.ts")
  if (!existsSync(entry)) {
    step(`${id}: no src/index.ts, copied as it is`)
    return false
  }
  mkdirSync(join(to, "src"), { recursive: true })
  const built = Bun.spawnSync(
    [
      process.execPath,
      "build",
      entry,
      "--target=bun",
      "--format=esm",
      "--outfile",
      target,
    ],
    { cwd: repo, stdout: "pipe", stderr: "pipe" },
  )
  if (built.exitCode !== 0) {
    step(`${id}: copied as sources, its entry does not bundle: ${reasonOf(built.stderr.toString())}`)
    return false
  }
  return true
}

/** The bundler's own words for a refusal: its `error:` line, not the caret row. */
function reasonOf(stderr: string): string {
  const lines = stderr.split("\n").map((line) => line.trim()).filter(Boolean)
  const error = lines.find((line) => line.startsWith("error:"))
  return error ?? lines[0] ?? "the bundler refused it"
}

/** The target triple a Tauri build names this machine's core with. */
function targetTriple(): string {
  const rustc = Bun.spawnSync(["rustc", "-vV"], { stdout: "pipe", stderr: "pipe" })
  const host = rustc.exitCode === 0 ? /^host:\s*(\S+)/m.exec(rustc.stdout.toString())?.[1] : undefined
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
  if (!fallback) {
    process.stderr.write("no rustc to ask, and this platform has no known target triple\n")
    process.exit(1)
  }
  return fallback
}

/** One line of progress, on standard error so output stays pipeable. */
function step(text: string): void {
  process.stderr.write(`build-core: ${text}\n`)
}

/** Copies a folder whole; `keep` decides which paths inside it come along. */
function copy(from: string, to: string, keep?: (path: string) => boolean): void {
  cpSync(from, to, {
    recursive: true,
    dereference: true,
    filter: (path) => path === from || keep === undefined || keep(path),
  })
}

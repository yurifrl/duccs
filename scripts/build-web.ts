import { cp } from "node:fs/promises"
import { join, resolve } from "node:path"
import { forEachAsset } from "../packages/contracts/src/release"
import { buildProviders, verifyProviders } from "../plugins/coding/scripts/build"
import { verifyShared, writeShared } from "../apps/web/scripts/build-shared"
import { SHARED_MODULES } from "../apps/web/src/shared"
import { bundledPlugins, bundleEntry, type BundledPlugin } from "./release-plugins"
import { publish, rollback, verifiedRelease } from "./release"

const repo = resolve(import.meta.dir, "..")
const app = join(repo, "apps/web")
export const webRoot = resolve(process.env.DUCK_WEB_OUT ?? join(app, "dist"))
export const pluginsRoot = join(repo, "plugins")
const external = Object.keys(SHARED_MODULES)

async function vite(stage: string) {
  const result = Bun.spawn([process.execPath, "run", "vite", "build", "--outDir", stage], {
    cwd: app, stdout: "inherit", stderr: "inherit",
  })
  if (await result.exited) throw new Error("Vite build failed")
}

async function cachedProviders(out: string) {
  let cached: string
  try {
    const release = await verifiedRelease(webRoot)
    cached = join(release.dir, "coding")
    await verifyProviders(cached)
  } catch {
    console.warn("Browser tools have not been built. Run bun run build:web to enable them.")
    return
  }
  await cp(cached, out, { recursive: true })
}

/** Validation runs after all writers finish, and again before compiling a desktop binary. */
export async function verifyWeb(stage: string, plugins: BundledPlugin[], tools = true) {
  verifyShared(stage)
  const scanner = new Bun.Transpiler({ loader: "js" })
  await forEachAsset(plugins, async ({ view }) => {
    if (!view) return
    const code = await Bun.file(join(stage, view)).text()
    if (!code.length) throw new Error(`Empty plugin view: ${view}`)
    for (const { path } of scanner.scanImports(code)) {
      if (!external.includes(path)) throw new Error(`Unresolved import in ${view}: ${path}`)
    }
  })
  if (tools) await verifyProviders(join(stage, "coding"))
}

export async function buildWeb({ development, offline }: { development: boolean; offline: boolean }) {
  const plugins = bundledPlugins(pluginsRoot)
  return publish(webRoot, async stage => {
    const out = join(stage, "coding")
    writeShared(stage)
    await forEachAsset([
      () => vite(stage),
      () => development ? cachedProviders(out) : buildProviders(out, offline),
      ...plugins.flatMap(({ dir, view }) => view ? [
        () => bundleEntry(join(dir, "src/view.tsx"), join(stage, view), "browser", external),
      ] : []),
    ], build => build())
    await verifyWeb(stage, plugins, !development)
  })
}

if (import.meta.main) {
  const release = Bun.argv.includes("--rollback") ? await rollback(webRoot) : await buildWeb({
    development: Bun.argv.includes("--development"),
    offline: Bun.argv.includes("--offline"),
  })
  console.log(`Web release: ${release.dir}`)
}

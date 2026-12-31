import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { bundledDucks } from "../plugins/market/src/definitions/reader"
import { RELEASES, runtimePath } from "../packages/contracts/src/release"
import { readVersion } from "../packages/contracts/src/version"
import { buildWeb, pluginsRoot, webRoot } from "./build-web"
import { verifiedRelease } from "./release"
import { bundledPlugins } from "./release-plugins"

const root = resolve(import.meta.dir, "..")
const executable = join(root, "dist", "ducc-production")

/** Generate static imports from the same manifests the local loader uses.
 * An installed plugin or a module without a server entry cannot join the binary. */
function entry(id: string) {
  const plugins = bundledPlugins(pluginsRoot).flatMap(({ dir, manifest }) => {
    const file = manifest.production
    if (file === undefined) return []
    if (!runtimePath(file)) throw new Error("Invalid production module for " + manifest.id)
    return [{ file: join(dir, file), manifest }]
  })
  if (!plugins.length) throw new Error("No production plugins found")
  const module = join(root, "packages/app/src/production.ts")
  return [
    `import { runProduction } from ${JSON.stringify(module)}`,
    ...plugins.map(({ file }, i) => `import register${i} from ${JSON.stringify(file)}`),
    "await runProduction({",
    `  appVersion: ${JSON.stringify(readVersion(root))},`,
    `  bundledDucks: ${JSON.stringify(bundledDucks(pluginsRoot))},`,
    `  release: { id: ${JSON.stringify(id)}, files: Bun.embeddedFiles },`,
    "  bundled: [",
    ...plugins.map(({ manifest }, i) => `    { manifest: ${JSON.stringify(manifest)}, register: register${i} },`),
    "  ],",
    "})",
  ].join("\n")
}

const release = Bun.argv.includes("--use-existing-web")
  ? await verifiedRelease(webRoot)
  : await buildWeb({ development: false, offline: Bun.argv.includes("--offline") })
await mkdir(dirname(executable), { recursive: true })
const work = await mkdtemp(executable + ".build-")
try {
  const input = join(work, "entry.ts")
  const output = join(work, "ducc-production")
  await writeFile(input, entry(release.id))
  const build = Bun.spawn([
    process.execPath, "build", "--compile", "--no-compile-autoload-dotenv",
    "--no-compile-autoload-bunfig", `--asset=${RELEASES}/${release.id}`,
    "--outfile", output, input,
  ], { cwd: webRoot, stdout: "inherit", stderr: "inherit" })
  if (await build.exited) throw new Error("Could not build DUCCS production")
  await rename(output, executable)
  console.log(`Production server: ${executable} (web ${release.id})`)
} finally {
  await rm(work, { recursive: true, force: true })
}

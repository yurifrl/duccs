import { join } from "node:path"
import { runtimePath } from "../packages/contracts/src/release"
import { PLUGIN_FILE_PATH } from "../packages/contracts/src/wire"
import { listPluginFolders, readPluginManifest } from "../packages/core/src/plugins/discover"

/** Follow the same discovery order, manifest schema and browser route as the host. */
export function bundledPlugins(root: string) {
  const ids = new Set<string>()
  const plugins = listPluginFolders(root).map(dir => {
    const manifest = readPluginManifest(dir)
    const { id, view } = manifest
    const key = id.toLowerCase()
    if (!runtimePath(id) || id.includes("/") || ids.has(key)) throw new Error(`Invalid plugin id: ${id}`)
    ids.add(key)
    if (view && !runtimePath(view)) throw new Error(`Invalid browser view for ${id}`)
    return { dir, manifest, view: view && join(PLUGIN_FILE_PATH.slice(1), id, view) }
  })
  if (!plugins.length) throw new Error(`No bundled plugins at ${root}`)
  return plugins
}

export type BundledPlugin = ReturnType<typeof bundledPlugins>[number]

/** A browser view and a server entry are both required, self-contained modules.
 * Each package's runtime-only assets are independent from the source tree. */
export async function bundleEntry(
  entry: string,
  output: string,
  target: "bun" | "browser",
  external: string[] = [],
) {
  const result = await Bun.build({
    entrypoints: [entry], target, format: "esm", external, minify: true,
    jsx: { development: false },
    ...(target === "browser" ? { define: { "process.env.NODE_ENV": '"production"' } } : {}),
  })
  if (!result.success || result.outputs.length !== 1) {
    throw new AggregateError(result.logs, `Failed to bundle ${entry}`)
  }
  await Bun.write(output, result.outputs[0])
}

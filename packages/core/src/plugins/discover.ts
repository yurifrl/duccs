import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { type PluginManifest, PluginManifestSchema } from "@duck/contracts"

/**
 * What the host sees on disk (§2): the folders under a plugin root, the
 * manifest one folder carries, and the module file it loads. Reading a folder
 * never decides anything — the host does that with what comes back.
 */

/** A plugin's module, relative to its folder, in the order tried. */
export const DEFAULT_MODULE_FILES = ["src/index.ts", "index.ts", "index.js", "src/index.js"]

const MANIFEST_FILE = "plugin.json"

/** The plugin folders under one root, in a stable order. */
export function listPluginFolders(root: string | undefined): string[] {
  if (!root || !existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, entry.name))
    .sort()
}

/**
 * The manifest a folder carries. Throws the reason it has none or is invalid,
 * so the caller turns it into a line in the load report.
 */
export function readPluginManifest(dir: string): PluginManifest {
  const file = join(dir, MANIFEST_FILE)
  if (!existsSync(file)) throw new Error(`no ${MANIFEST_FILE} in the folder`)
  return PluginManifestSchema.parse(JSON.parse(readFileSync(file, "utf8")))
}

/** The first module file the folder actually has, in the order the host tries. */
export function findPluginModule(dir: string, moduleFiles: readonly string[]): string | undefined {
  return moduleFiles.map((file) => join(dir, file)).find((file) => existsSync(file))
}

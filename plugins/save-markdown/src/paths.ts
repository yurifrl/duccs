import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

/**
 * The `.rubber-duck/` folders this target reads (§1, §10). The layout function
 * lives in the core and no plugin imports the core, so the paths this plugin
 * touches are restated here and nowhere else: the day `CoreServices` carries
 * `paths` and the settings, this file goes away.
 */
export interface SavePaths {
  /** `.rubber-duck/`, which holds the settings the save folder is set in. */
  dataDir: string
  /** `<dataDir>/settings.json`, written by the app's settings sheet (§11). */
  settingsFile: string
  /** `<dataDir>/pub/`, where a published page version lands (§6). */
  pub: string
}

/** The folders a save target reaches under the project root the core hands it (§1). */
export function savePaths(projectRoot: string): SavePaths {
  const dataDir = join(resolve(projectRoot), ".rubber-duck")
  return {
    dataDir,
    settingsFile: join(dataDir, "settings.json"),
    pub: join(dataDir, "pub"),
  }
}

/**
 * The folder a save target writes into, from `saveFolders` in the settings
 * document (§10, §11). A relative folder resolves against the project root, so
 * a setting means the same thing wherever the core was started. Absent is an
 * answer, not an error to swallow: a target with nowhere to write refuses
 * instead of inventing a folder.
 */
export function saveFolder(paths: SavePaths, targetId: string): string {
  const folder = readSettings(paths.settingsFile).saveFolders?.[targetId]
  if (folder === undefined || folder === "") {
    throw new Error(`no folder is set for the ${targetId} save target`)
  }
  return resolve(dirname(paths.dataDir), folder)
}

/** The settings as the file holds them, and only the fields this target reads (§11). */
function readSettings(file: string): { saveFolders?: Record<string, string> } {
  if (!existsSync(file)) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return {}
  }
  if (typeof parsed !== "object" || parsed === null || !("saveFolders" in parsed)) return {}
  const folders = parsed.saveFolders
  if (typeof folders !== "object" || folders === null) return {}
  const saveFolders: Record<string, string> = {}
  for (const [id, value] of Object.entries(folders)) {
    if (typeof value === "string") saveFolders[id] = value
  }
  return { saveFolders }
}

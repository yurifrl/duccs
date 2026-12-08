import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"

import { type ProjectPaths, type Settings, SettingsSchema } from "./settings"

/**
 * The settings file and the folders it names (§11). The file in the config folder is the one
 * home of the settings: the app's start, the core's `settings.*` commands and every plugin read
 * it through here, so a change made in the interface and one made by hand are the same change.
 *
 * It is not on the root export: that one is bundled for the browser, and this module reads the
 * disk.
 */

/** The settings a fresh install starts with, so the app runs before a file is written. */
export function emptySettings(): Settings {
  return SettingsSchema.parse({
    providers: [],
    capabilityDefaults: {},
    mcp: { servers: {} },
    saveFolders: {},
  })
}

/** The settings as the file holds them, over the defaults, so a partial file is still a file. */
export function readSettingsFile(file: string): Settings {
  if (!existsSync(file)) return emptySettings()
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return emptySettings()
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return emptySettings()
  const merged = SettingsSchema.safeParse({ ...emptySettings(), ...parsed })
  return merged.success ? merged.data : emptySettings()
}

/** Writes the settings whole. A provider's key is never part of them, so none is written (§11). */
export function writeSettingsFile(file: string, settings: Settings): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(SettingsSchema.parse(settings), null, 2)}\n`)
}

/** A folder as the settings name it: `~/` is the home folder, and a relative one starts there. */
export function expandFolder(folder: string): string {
  const expanded = folder === "~" || folder.startsWith("~/") ? resolve(homedir(), folder.slice(2)) : folder
  return isAbsolute(expanded) ? expanded : resolve(homedir(), expanded)
}

/** The definition folder every install has: `ducks/` in the config folder (§9). */
export function ownDefinitionFolder(paths: Pick<ProjectPaths, "configDir">): string {
  return join(paths.configDir, "ducks")
}

/**
 * Every folder of definition files a person keeps (§9), their own first and then the ones the
 * settings add, each once. Read from the file on every call, so a folder added in the settings
 * page is listed without a restart.
 */
export function definitionFolders(paths: Pick<ProjectPaths, "configDir" | "settingsFile">): string[] {
  const added = readSettingsFile(paths.settingsFile).definitionFolders.map(expandFolder)
  return [...new Set([ownDefinitionFolder(paths), ...added])]
}

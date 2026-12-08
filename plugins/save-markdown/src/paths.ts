import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, resolve } from "node:path"

import type { ProjectPaths } from "@duck/contracts"

/**
 * The folder a save target writes into, from `saveFolders` in the settings
 * document (§10, §11). A relative entry, or one that starts with `~/`, resolves
 * against the home folder, so a setting means one thing everywhere: there is no
 * project folder for it to be relative to any more. Absent is an answer, not an
 * error to swallow: a target with nowhere to write refuses instead of inventing
 * a folder.
 */
export function saveFolder(paths: Pick<ProjectPaths, "settingsFile">, targetId: string): string {
  const folder = readSettings(paths.settingsFile).saveFolders?.[targetId]
  if (folder === undefined || folder === "") {
    throw new Error(`no folder is set for the ${targetId} save target`)
  }
  const expanded = folder.startsWith("~/") ? resolve(homedir(), folder.slice(2)) : folder
  return isAbsolute(expanded) ? expanded : resolve(homedir(), expanded)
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

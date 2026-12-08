import type { ProjectPaths } from "@duck/contracts"
import { expandFolder, readSettingsFile } from "@duck/contracts/settings-file"

/**
 * The folder a save target writes into, from `saveFolders` in the settings
 * document (§10, §11). A relative entry, or one that starts with `~/`, resolves
 * against the home folder, so a setting means one thing everywhere: there is no
 * project folder for it to be relative to any more. Absent is an answer, not an
 * error to swallow: a target with nowhere to write refuses instead of inventing
 * a folder.
 */
export function saveFolder(paths: Pick<ProjectPaths, "settingsFile">, targetId: string): string {
  const folder = readSettingsFile(paths.settingsFile).saveFolders[targetId]
  if (folder === undefined || folder === "") {
    throw new Error(`no folder is set for the ${targetId} save target`)
  }
  return expandFolder(folder)
}

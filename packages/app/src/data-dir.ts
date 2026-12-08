import { homedir } from "node:os"
import { join } from "node:path"

/**
 * The one place the app keeps its data (§1, §12). `DUCK_DATA_DIR` names it when a
 * caller does, so a test and a second install point somewhere else; otherwise it is
 * the folder this platform keeps an app's data in. Nothing else in the app decides
 * this, and the core is handed the result.
 */
export function resolveDataDir(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  const named = env.DUCK_DATA_DIR
  if (named !== undefined && named !== "") return named
  if (platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "Duck Legion")
  }
  if (platform === "win32") {
    const appData = env.APPDATA
    return join(
      appData !== undefined && appData !== "" ? appData : join(homedir(), "AppData", "Roaming"),
      "Duck Legion",
    )
  }
  const xdg = env.XDG_DATA_HOME
  return join(
    xdg !== undefined && xdg !== "" ? xdg : join(homedir(), ".local", "share"),
    "duck-legion",
  )
}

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
    return join(homedir(), "Library", "Application Support", "DUCC")
  }
  if (platform === "win32") {
    const appData = env.APPDATA
    return join(
      appData !== undefined && appData !== "" ? appData : join(homedir(), "AppData", "Roaming"),
      "DUCC",
    )
  }
  const xdg = env.XDG_DATA_HOME
  return join(
    xdg !== undefined && xdg !== "" ? xdg : join(homedir(), ".local", "share"),
    "ducc",
  )
}

/**
 * The folder a person may edit by hand (§11): the settings file and the definition folders.
 * `DUCK_CONFIG_DIR` names it when a caller does; a caller that names only a data folder keeps
 * its config in `config/` inside it, so a test or a second install stays in one place. Otherwise it is
 * `~/.config/ducc`, or the same under `XDG_CONFIG_HOME`.
 */
export function resolveConfigDir(
  env: Record<string, string | undefined> = process.env,
  directory = "ducc",
): string {
  const named = env.DUCK_CONFIG_DIR
  if (named !== undefined && named !== "") return named
  const data = env.DUCK_DATA_DIR
  if (data !== undefined && data !== "") return join(data, "config")
  const xdg = env.XDG_CONFIG_HOME
  return join(xdg !== undefined && xdg !== "" ? xdg : join(homedir(), ".config"), directory)
}

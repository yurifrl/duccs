import { join, resolve } from "node:path"

/**
 * The three folders of `.rubber-duck/` the market writes in (§1, §9). The layout
 * function lives in the core and no plugin imports the core, so the constant is
 * restated here for the folders this plugin touches and nowhere else: the day
 * `CoreServices` carries `paths`, this file goes away.
 */
export interface DataPaths {
  /** `.rubber-duck/`, which holds everything the app stores. */
  dataDir: string
  /** Installed skills, one folder per skill (§7, §9). */
  skills: string
  /** Installed plugins, the folder the host also scans at startup (§2). */
  plugins: string
  /** The market's cache: fetched sources, the catalog copy and previews (§9). */
  market: string
}

/** The folders a plugin reaches under the project root the core hands it (§1). */
export function dataPaths(projectRoot: string): DataPaths {
  const dataDir = join(resolve(projectRoot), ".rubber-duck")
  return {
    dataDir,
    skills: join(dataDir, "skills"),
    plugins: join(dataDir, "plugins"),
    market: join(dataDir, "market"),
  }
}

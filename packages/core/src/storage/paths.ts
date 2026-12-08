import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"

import { type ProjectPaths, ProjectPathsSchema } from "@duck/contracts"

/**
 * The data folder's layout (§1, §12): one place per user holds everything the app
 * stores, wherever the composition root decided that place is.
 */
export function resolvePaths(dataDir: string): ProjectPaths {
  const folder = resolve(dataDir)
  return ProjectPathsSchema.parse({
    dataDir: folder,
    database: join(folder, "duck.db"),
    lock: join(folder, "duck.lock"),
    skills: join(folder, "skills"),
    plugins: join(folder, "plugins"),
    ducks: join(folder, "ducks"),
    rooms: join(folder, "rooms"),
    market: join(folder, "market"),
    pub: join(folder, "pub"),
    settingsFile: join(folder, "settings.json"),
  })
}

/** Creates the data folder's subfolders. Safe to call on every start. */
export function ensurePaths(paths: ProjectPaths): void {
  for (const dir of [
    paths.dataDir,
    paths.skills,
    paths.plugins,
    paths.ducks,
    paths.rooms,
    paths.market,
    paths.pub,
  ]) {
    mkdirSync(dir, { recursive: true })
  }
}

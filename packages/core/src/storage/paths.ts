import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"

import { type ProjectPaths, ProjectPathsSchema } from "@duck/contracts"
import { ownDefinitionFolder } from "@duck/contracts/settings-file"

/**
 * The data folder's layout (§1, §12): one place per user holds everything the app
 * stores, wherever the composition root decided that place is. The config folder is the part a
 * person may edit by hand — the settings and the definition folders — and is `config/` inside the
 * data folder unless the composition root names another (§11).
 */
export function resolvePaths(dataDir: string, configDir?: string): ProjectPaths {
  const folder = resolve(dataDir)
  const config = resolve(configDir ?? join(folder, "config"))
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
    pictures: join(folder, "pictures"),
    configDir: config,
    settingsFile: join(config, "settings.json"),
  })
}

/** Creates the data folder's subfolders. Safe to call on every start. */
export function ensurePaths(paths: ProjectPaths): void {
  for (const dir of [
    paths.dataDir,
    paths.configDir,
    ownDefinitionFolder(paths),
    paths.skills,
    paths.plugins,
    paths.ducks,
    paths.rooms,
    paths.market,
    paths.pub,
    paths.pictures,
  ]) {
    mkdirSync(dir, { recursive: true })
  }
}

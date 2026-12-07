import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

import { type ProjectPaths, ProjectPathsSchema } from "@duck/contracts"

/**
 * The `.rubber-duck/` layout (§1, §12). One project folder holds everything the
 * app stores; the database sits directly in it, outside every duck mount.
 */
export function resolvePaths(root: string): ProjectPaths {
  const projectRoot = resolve(root)
  const dataDir = join(projectRoot, ".rubber-duck")
  return ProjectPathsSchema.parse({
    root: projectRoot,
    dataDir,
    database: join(dataDir, "duck.db"),
    lock: join(dataDir, "duck.lock"),
    skills: join(dataDir, "skills"),
    plugins: join(dataDir, "plugins"),
    ducks: join(dataDir, "ducks"),
    rooms: join(dataDir, "rooms"),
    market: join(dataDir, "market"),
    pub: join(dataDir, "pub"),
    settingsFile: join(dataDir, "settings.json"),
  })
}

/**
 * Creates the project's folders and the ignore file that keeps the whole data
 * folder out of the user's git history. Safe to call on every start.
 */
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
  const ignore = join(paths.dataDir, ".gitignore")
  if (!existsSync(ignore)) writeFileSync(ignore, "*\n")
}

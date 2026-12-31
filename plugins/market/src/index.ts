import { join } from "node:path"

import { type CoreServices, type PluginRegistrations, requireLocalPaths } from "@duck/contracts"
import { definitionFolders } from "@duck/contracts/settings-file"

import { registerMarketCommands } from "./commands"
import { readShippedCatalog } from "./catalog"
import { createFolderSource } from "./definitions/folder-source"
import type { InstallHost } from "./install"
import { preinstall } from "./preinstall"
import { createCatalogSource } from "./source"

/** The definition files this build ships: the ducks the app starts with (§9). */
const SHIPPED_DEFINITIONS = join(import.meta.dir, "..", "definitions")

/**
 * The market plugin (§9). It registers three marketplace sources, and the core lists them as one:
 *
 * - `shipped`: the definition files in this plugin's own folder;
 * - `folders`: the person's own definition folders — the one in the config folder, and any the
 *   settings name;
 * - `bundled`: the catalog of skills and ducks this build ships as git trees, and the address a
 *   person pastes.
 *
 * A definition file that says `addOnFirstStart` is added for the person once, from either folder
 * source, which is how the app opens with ducks in it.
 *
 * What an install needs is a seam the core fills; a host that fills none gets a refusal naming
 * what is missing rather than a document written behind its back.
 */
export default async function register(services: CoreServices): Promise<PluginRegistrations> {
  const paths = requireLocalPaths(services)
  const host: InstallHost = {
    paths,
    state: services.state,
    ducks: services.ducks,
    skills: services.skills,
    plugins: services.plugins,
    pages: services.pages,
  }

  const shipped = createFolderSource({ id: "shipped", folders: () => [SHIPPED_DEFINITIONS], host })
  const folders = createFolderSource({
    id: "folders",
    folders: () => definitionFolders(paths),
    host,
  })
  const catalog = createCatalogSource({
    host,
    entries: readShippedCatalog(),
    marketDir: paths.market,
  })
  // Starter ducks must be ready before the first command, even in a one-shot runtime.
  const definitions = [folders, shipped]
  await preinstall(definitions, services)
  registerMarketCommands(services.commands, catalog, host)
  return { marketSources: [...definitions, catalog] }
}

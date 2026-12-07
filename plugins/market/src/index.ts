import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { CoreServices, PluginRegistrations } from "@duck/contracts"

import { createCatalogSource } from "./source"
import type { InstallHost } from "./install"

/**
 * The market plugin (§9): one source over the catalog this build ships, its
 * refresh, and the install every row and every pasted address leads to. What a
 * duck install needs is a seam the core fills; a host that fills none gets a
 * refusal naming what is missing rather than a document written behind its back.
 */
export default function register(services: CoreServices): PluginRegistrations {
  const bundled = join(import.meta.dir, "..", "catalog.json")
  const raw = JSON.parse(readFileSync(bundled, "utf8"))

  const host: InstallHost = {
    paths: services.paths,
    state: services.state,
    ducks: services.ducks,
    skills: services.skills,
    plugins: services.plugins,
    pages: services.pages,
  }

  const source = createCatalogSource({
    host,
    entries: raw.entries,
    marketDir: services.paths.market,
  })
  return { marketSources: [source] }
}
import { tabTypeOf, type CoreServices, type PluginRegistrations } from "@duck/contracts"

import { openuiRenderer } from "./core"

/**
 * The OpenUI canvas (§6): one renderer a duck writes a program for, and the tab
 * type that mounts its view. The renderer half needs nothing from the host, so
 * the services go unused.
 */
export default function register(_services: CoreServices): PluginRegistrations {
  return {
    renderers: [openuiRenderer],
    tabTypes: [{ id: tabTypeOf("openui"), title: "OpenUI canvas", renderer: "openui" }],
  }
}

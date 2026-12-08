import { tabTypeOf, type PluginRegistrations } from "@duck/contracts"

import { jsonRenderCore } from "./core"

/**
 * The plugin (§2): the `json-render` core half, and the tab type a duck names in
 * `tabs.types` to get a canvas drawn by it. The view half is the module the
 * manifest's `view` names; the client maps that module to this tab type, so the
 * two spell the renderer once, through `tabTypeOf`.
 */
export default function register(): PluginRegistrations {
  return {
    renderers: [jsonRenderCore],
    tabTypes: [
      { id: tabTypeOf("json-render"), title: "json-render canvas", renderer: "json-render" },
    ],
  }
}

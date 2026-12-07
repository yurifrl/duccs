import type { PluginRegistrations } from "@duck/contracts"

import { htmlRenderer } from "./core"

/**
 * The `html` renderer plugin (§6): the core half that validates a page body and
 * reads its ids, the view half the client loads in a sandboxed frame, and the
 * tab type an HTML canvas is drawn in.
 *
 * The core writes a surface tab as `canvas.<renderer>`, so the type the client
 * sees for a page the duck publishes is `canvas.html`; `html` is registered
 * beside it because §6 names that tab type and a duck's own tab may carry it.
 */
export default function register(): PluginRegistrations {
  return {
    renderers: [htmlRenderer],
    tabTypes: [
      { id: "html", title: "Page", renderer: "html" },
      { id: "canvas.html", title: "Page", renderer: "html" },
    ],
  }
}

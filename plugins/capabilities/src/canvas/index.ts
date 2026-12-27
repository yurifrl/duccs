import {
  type Capability,
  type Registry,
  type Renderer,
} from "@duck/contracts"

import { CanvasConfigSchema, canvasTitles } from "./config"
import { canvasCreate } from "./create"
import { canvasPatch } from "./patch"
import { canvasPrompt } from "./prompt"
import { canvasRead } from "./read"

/**
 * The `canvas` capability (§3, §5, §6): the three calls that build and revise the
 * duck's canvas tab, written in the language of whichever renderer its config names.
 *
 * The renderer is reached through the host's own registry rather than by importing
 * a renderer plugin, so this plugin names no sibling and the duck's config decides
 * what a source, a patch and a prompt are (§2, §3).
 */
export function createCanvasCapability(renderers: Registry<Renderer>): Capability {
  return {
    id: "canvas",
    description: "Build and revise named canvas pages in this chat.",
    configSchema: CanvasConfigSchema,
    publicSettings: ["renderer", "titles"],
    pageTitles: canvasTitles,
    tools: [canvasCreate, canvasPatch, canvasRead],
    promptSection: (config) => canvasPrompt(config, renderers),
    tabTypes: canvasTitles.map(({ type }) => type),
    // A replay reuses the versions its calls recorded instead of writing new ones:
    // a canvas version is room state, not something a replay may mint (§8).
    replay: "recorded",
  }
}

import { CATALOG_DRAWABLE_NAMES, type Renderer } from "@duck/contracts"

import { PatchInputSchema, applyPatch } from "./patch"
import { JSON_RENDER_PROMPT } from "./prompt"
import { SpecSchema, sourceErrors } from "./spec"

/**
 * The core half of the `json-render` renderer (§6): the source a canvas stores,
 * the check a duck's source passes, the check a patch passes, the prompt its
 * language is taught with, and the ids an action or a comment may name.
 *
 * It holds no state and reads no store: the capability hands it bytes and reads
 * back a verdict, so one canvas version is one hash of one value.
 */

/** Every element the source declares, so an action can name one (§6). */
export function elementIds(source: unknown): string[] {
  const parsed = SpecSchema.safeParse(source)
  return parsed.success ? Object.keys(parsed.data.elements) : []
}

export const jsonRenderCore: Renderer = {
  id: "render-json-render",
  renderer: "json-render",
  components: [...CATALOG_DRAWABLE_NAMES],
  source: SpecSchema,
  patchInput: PatchInputSchema,
  prompt: () => JSON_RENDER_PROMPT,
  validate: sourceErrors,
  patch: applyPatch,
  elementIds,
}

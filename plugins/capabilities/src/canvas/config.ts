import { CANVAS_RENDERERS, CanvasCapabilityConfigSchema, tabTypeOf } from "@duck/contracts"
import { z } from "zod"

export const CanvasConfigSchema = CanvasCapabilityConfigSchema.extend({
  titles: z.object(
    Object.fromEntries(CANVAS_RENDERERS.map((renderer) => [renderer, z.string().trim().optional()])),
  ).optional(),
})

export function canvasTitlePath(renderer: string) {
  return ["titles", renderer]
}

export const canvasTitles = CANVAS_RENDERERS.map((renderer) => ({
  type: tabTypeOf(renderer),
  path: canvasTitlePath(renderer),
}))

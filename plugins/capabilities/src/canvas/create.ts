import { CanvasCreateArgsSchema, CanvasWriteResultSchema, type Tool } from "@duck/contracts"

import { newPageTitle } from "../page-title"
import { canvasTitlePath } from "./config"
import { refused } from "./refused"
import { asRendererInput, rendererOf } from "./renderer"
import { createCanvas } from "./write"

export const canvasCreate: Tool = {
  name: "canvas_create",
  description: "Create a named canvas page. Use canvas_patch with its surfaceId to edit.",
  parameters: CanvasCreateArgsSchema,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { title, source: sent } = CanvasCreateArgsSchema.parse(args)
    const found = rendererOf(ctx)
    if ("refusal" in found) return { output: found.refusal }
    const { renderer } = found
    const source = asRendererInput(sent, (candidate) => renderer.validate(candidate).length === 0)

    const errors = found.renderer.validate(source)
    if (errors.length > 0) return refused(errors)

    const name = newPageTitle(ctx, "canvas", title, canvasTitlePath(renderer.renderer))
    if (!name) return { output: "Give the new canvas page a title." }
    const written = await createCanvas(ctx, renderer.renderer, name, source)

    const result = CanvasWriteResultSchema.parse({
      ok: true,
      surfaceId: written.surfaceId,
      version: written.version,
      elementIds: found.renderer.elementIds(source),
    })
    if (!result.ok) return refused(result.errors)
    return {
      output:
        `wrote the canvas "${name.title}" as ${result.surfaceId} v${result.version}; ` +
        `its elements are ${result.elementIds.join(", ")}`,
      part: written.part,
    }
  },
}

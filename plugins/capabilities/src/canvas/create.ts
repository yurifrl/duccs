import { CanvasCreateArgsSchema, CanvasWriteResultSchema, type Tool } from "@duck/contracts"

import { refused } from "./refused"
import { asRendererInput, rendererOf } from "./renderer"
import { canvasOf, createCanvas, draftCanvas } from "./write"

/**
 * `canvas_create` (§5, §6): builds the duck's canvas tab, or replaces it when the
 * duck already has one — a canvas is revised, never posted twice. The renderer's
 * own schema decides what a source is, so a bad one writes no version and comes
 * back as readable lines the duck fixes and resends.
 */
export const canvasCreate: Tool = {
  name: "canvas_create",
  description:
    "Write the canvas tab this duck owns, validated by the renderer it draws with. " +
    "Call it once to build the canvas, then edit it with canvas_patch instead of creating a second one.",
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

    const current = await canvasOf(ctx, found.renderer.renderer)
    const written =
      current === undefined
        ? await createCanvas(ctx, found.renderer.renderer, title, source)
        : await draftCanvas(ctx, current, source, title)

    const result = CanvasWriteResultSchema.parse({
      ok: true,
      surfaceId: written.surfaceId,
      version: written.version,
      elementIds: found.renderer.elementIds(source),
    })
    if (!result.ok) return refused(result.errors)
    return {
      output:
        `wrote the canvas "${title}" as ${result.surfaceId} v${result.version}; ` +
        `its elements are ${result.elementIds.join(", ")}`,
      part: written.part,
    }
  },
}

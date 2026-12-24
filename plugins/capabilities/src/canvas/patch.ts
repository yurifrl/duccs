import { CanvasPatchArgsSchema, CanvasWriteResultSchema, type Tool } from "@duck/contracts"

import { refused } from "./refused"
import { asRendererInput, rendererOf } from "./renderer"
import { draftCanvas } from "./write"

/**
 * `canvas_patch` (§5, §6): one edit in the renderer's own language, applied to the
 * canvas the duck reads and published as the next version. Nothing but the patch
 * crosses — the source comes from the surface, so a duck never sends a whole body
 * to change one element.
 */
export const canvasPatch: Tool = {
  name: "canvas_patch",
  description:
    "Edit the canvas this duck owns in place: send the renderer's own patch and get the next " +
    "version. Keep element ids stable so comments and clicks stay attached.",
  parameters: CanvasPatchArgsSchema,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { surfaceId, patch } = CanvasPatchArgsSchema.parse(args)
    const found = rendererOf(ctx)
    if ("refusal" in found) return { output: found.refusal }

    const held = await ctx.services.surfaces.read(surfaceId)
    if (held === undefined || held.surface.roomId !== ctx.roomId) return { output: `there is no surface "${surfaceId}" to patch` }
    if (held.surface.ownerDuckId !== ctx.duckId) {
      return { output: `"${surfaceId}" is not this duck's canvas, so it is not this duck's to edit` }
    }
    if (held.surface.placement !== "tab" || held.surface.renderer !== found.renderer.renderer) {
      return {
        output: `"${surfaceId}" is not a ${found.renderer.renderer} canvas tab`,
      }
    }

    const { renderer } = found
    const patched = renderer.patch(
      held.source,
      asRendererInput(patch, (candidate) => renderer.patch(held.source, candidate).errors.length === 0),
    )
    if (patched.errors.length > 0) return refused(patched.errors)
    // The renderer's patch answers what it produced; a renderer that skips its own
    // check still never lands an invalid source, because this gate is the capability's.
    const errors = found.renderer.validate(patched.source)
    if (errors.length > 0) return refused(errors)

    const written = await draftCanvas(ctx, held, patched.source)
    const result = CanvasWriteResultSchema.parse({
      ok: true,
      surfaceId: written.surfaceId,
      version: written.version,
      elementIds: found.renderer.elementIds(patched.source),
    })
    if (!result.ok) return refused(result.errors)
    return {
      output: `patched ${result.surfaceId} as v${result.version}`,
      part: written.part,
    }
  },
}

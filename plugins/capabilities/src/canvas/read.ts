import { CanvasReadArgsSchema, type Tool } from "@duck/contracts"

/**
 * `canvas_read` (§5, §6): the source as it stands and the element ids it declares,
 * so a duck edits what it built instead of guessing. A version can be named, which
 * is how a duck looks at what it replaced.
 *
 * A read is read-only, so a duck may read any canvas in its room; only writes are
 * limited to the canvas the duck owns.
 */
export const canvasRead: Tool = {
  name: "canvas_read",
  description:
    "Read a canvas: its source exactly as stored, and the element ids a patch or a comment can name.",
  parameters: CanvasReadArgsSchema,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { surfaceId, version } = CanvasReadArgsSchema.parse(args)
    const held = await ctx.services.surfaces.read(surfaceId, version)
    if (held === undefined) {
      return {
        output:
          version === undefined
            ? `there is no surface "${surfaceId}"`
            : `"${surfaceId}" has no version ${version}`,
      }
    }
    if (held.surface.roomId !== ctx.roomId) {
      return { output: `"${surfaceId}" is not in this room, so it cannot be read` }
    }

    const renderer = ctx.services.renderers.get(held.surface.renderer)
    const ids =
      renderer === undefined
        ? `element ids are unavailable: no plugin answers for the "${held.surface.renderer}" renderer`
        : `element ids: ${renderer.elementIds(held.source).join(", ") || "(none)"}`
    return {
      output: `${held.surface.title} — v${held.surface.version}, ${held.surface.renderer}\n${ids}\n${JSON.stringify(held.source, null, 2)}`,
    }
  },
}

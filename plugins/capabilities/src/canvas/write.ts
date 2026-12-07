import type { StoredSurface, SurfaceRenderer, ToolContext } from "@duck/contracts"

import { findSurface, type SurfaceRef, surfacePart } from "../html/surface"

/** Where a canvas write landed: the version the call's result will publish (§6 steps 2–4). */
export interface CanvasWritten extends SurfaceRef {
  /** The part that shows the canvas to the room at that version. */
  part: ReturnType<typeof surfacePart>
}

/** The duck's own canvas of one renderer, as the store holds it, or `undefined` (§6). */
export async function canvasOf(
  ctx: ToolContext,
  renderer: SurfaceRenderer,
): Promise<StoredSurface | undefined> {
  const id = await findSurface(ctx, { renderer, placement: "tab", framed: false })
  return id === undefined ? undefined : await ctx.services.surfaces.read(id)
}

/**
 * Writes a duck's first canvas: a surface that does not exist yet has nothing to
 * draft onto, so its first write publishes version 1 (§6).
 */
export async function createCanvas(
  ctx: ToolContext,
  renderer: SurfaceRenderer,
  title: string,
  source: unknown,
): Promise<CanvasWritten> {
  const created = await ctx.services.surfaces.create({
    roomId: ctx.roomId,
    duckId: ctx.duckId,
    renderer,
    placement: "tab",
    title,
    source,
  })
  const ref = { surfaceId: created.surface.id, version: created.surface.version }
  return { ...ref, part: surfacePart(ref) }
}

/**
 * Writes the next canvas as a draft (§6 step 2): the pipeline promotes it with the
 * call's result, so a call that dies leaves the room on the version it had, and the
 * part names the version that promotion publishes — the one after the draft's base.
 */
export async function draftCanvas(
  ctx: ToolContext,
  held: StoredSurface,
  source: unknown,
  title?: string,
): Promise<CanvasWritten> {
  const drafted = await ctx.services.surfaces.draft(ctx.conversationId, held.surface.id, {
    source,
    ...(title === undefined ? {} : { title }),
  })
  const ref = { surfaceId: drafted.surface.id, version: drafted.surface.version + 1 }
  return { ...ref, part: surfacePart(ref) }
}

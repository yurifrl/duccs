import {
  MessagePartSchema,
  PAGE_ENTRY,
  type MessagePart,
  type SurfacePlacement,
  type SurfaceRenderer,
  type SurfaceSite,
  type ToolContext,
} from "@duck/contracts"

/**
 * One surface write, shared by every capability that draws one (§6): a page, the
 * site a duck frames and the markdown tab each own one surface per duck, created
 * the first time and written to after.
 */
export interface SurfaceDraft {
  renderer: SurfaceRenderer
  placement: SurfacePlacement
  title: string
  /** What the renderer stores; empty for a site surface, whose frame is its address. */
  source: unknown
  /** The address a site surface shows, and the origin the client's policy allows. */
  frame?: SurfaceSite
  /** A published folder's bytes, copied into the version when the surface is a page. */
  files?: Readonly<Record<string, string>>
}

/** One version, as the tools name it back to the model and the room (§6). */
export interface SurfaceRef {
  surfaceId: string
  version: number
}

/**
 * Writes a duck's surface and returns the version it wrote (§6): the duck's own
 * surface of that renderer when it already has one, a new surface when it does
 * not. A page's folder is published beside the version, so the frame served at
 * `SURFACE_PAGE_PATH` can open it.
 */
export async function writeSurface(
  ctx: ToolContext,
  draft: SurfaceDraft,
): Promise<SurfaceRef> {
  if (draft.files !== undefined && draft.files[PAGE_ENTRY] === undefined) {
    throw new Error(`a published folder needs a ${PAGE_ENTRY} at its root.`)
  }

  const current = await findSurface(ctx, {
    renderer: draft.renderer,
    placement: draft.placement,
    framed: draft.frame !== undefined,
  })
  const written =
    current === undefined
      ? await ctx.services.surfaces.create({
          roomId: ctx.roomId,
          duckId: ctx.duckId,
          renderer: draft.renderer,
          placement: draft.placement,
          title: draft.title,
          source: draft.source,
          ...(draft.frame === undefined ? {} : { frame: draft.frame }),
        })
      : await ctx.services.surfaces.write(current, { source: draft.source, title: draft.title })

  if (draft.files !== undefined) {
    ctx.services.pages.publish(written.surface.id, written.surface.version, draft.files)
  }
  return { surfaceId: written.surface.id, version: written.surface.version }
}

/** The facts a surface write looks for: whose surface, drawing what, and placed where (§6). */
export interface SurfaceWant {
  renderer: SurfaceRenderer
  placement: SurfacePlacement
  /** A site frames an address and a page serves bytes; a surface never changes kind (§6). */
  framed: boolean
}

/**
 * The surface a write continues: the duck's own, in this room, drawing this
 * renderer at this placement, and of the same kind.
 */
export async function findSurface(
  ctx: ToolContext,
  want: SurfaceWant,
): Promise<string | undefined> {
  const surfaces = await ctx.services.surfaces.list(ctx.roomId)
  const same = surfaces.find((stored) => {
    return (
      (stored.surface.frame !== undefined) === want.framed &&
      stored.surface.ownerDuckId === ctx.duckId &&
      stored.surface.renderer === want.renderer &&
      stored.surface.placement === want.placement
    )
  })
  return same?.surface.id
}

/** The part that shows a surface in the room, at the version just written (§6). */
export function surfacePart(ref: SurfaceRef): MessagePart {
  return MessagePartSchema.parse({
    type: "data-surface",
    data: { surfaceId: ref.surfaceId, version: ref.version },
  })
}

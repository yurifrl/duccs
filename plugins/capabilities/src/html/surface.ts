import { z } from "zod"
import { newPageTitle } from "../page-title"
import {
  MessagePartSchema,
  PageNamingSchema,
  type PageNaming,
  PAGE_ENTRY,
  type MessagePart,
  type SurfacePlacement,
  type SurfaceRenderer,
  type SurfaceSite,
  type ToolContext,
} from "@duck/contracts"

export interface SurfaceDraft extends PageNaming {
  surfaceId?: string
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
 * Only inline previews reuse an implicit target.
 */
export async function writeSurface(
  ctx: ToolContext,
  draft: SurfaceDraft,
): Promise<SurfaceRef> {
  if (draft.files !== undefined && draft.files[PAGE_ENTRY] === undefined) {
    throw new Error(`a published folder needs a ${PAGE_ENTRY} at its root.`)
  }

  const current = await targetOf(ctx, draft)
  const written =
    current === undefined
      ? await ctx.services.surfaces.create({
          roomId: ctx.roomId,
          duckId: ctx.duckId,
          renderer: draft.renderer,
          placement: draft.placement,
          ...PageNamingSchema.parse(draft),
          title: draft.title,
          source: draft.source,
          ...(draft.frame === undefined ? {} : { frame: draft.frame }),
        })
      : await ctx.services.surfaces.write(current, { source: draft.source, ...(draft.placement === "inline" ? { title: draft.title } : {}) })

  if (draft.files !== undefined) {
    ctx.services.pages.publish(written.surface.id, written.surface.version, draft.files)
  }
  return { surfaceId: written.surface.id, version: written.surface.version }
}

async function targetOf(ctx: ToolContext, want: SurfaceDraft): Promise<string | undefined> {
  if (want.placement === "tab" && !want.surfaceId) {
    if (!want.title.trim()) throw new Error("Give the new page a title.")
    return undefined
  }
  const surfaces = want.surfaceId
    ? [await ctx.services.surfaces.read(want.surfaceId)]
    : await ctx.services.surfaces.list(ctx.roomId)
  const same = surfaces.find((stored) => {
    return (
      stored?.surface.roomId === ctx.roomId &&
      (stored.surface.frame !== undefined) === (want.frame !== undefined) &&
      stored.surface.ownerDuckId === ctx.duckId &&
      stored.surface.renderer === want.renderer &&
      stored.surface.placement === want.placement
    )
  })
  if (want.surfaceId && !same) throw new Error("No matching page owned by this duck in this chat.")
  return same?.surface.id
}

/** The part that shows a surface in the room, at the version just written (§6). */
export function surfacePart(ref: SurfaceRef): MessagePart {
  return MessagePartSchema.parse({
    type: "data-surface",
    data: { surfaceId: ref.surfaceId, version: ref.version },
  })
}

/** Publishing text and publishing a folder share the same page identity rules. */
export const publicationFields = {
  placement: z.enum(["inline", "tab"]).optional(),
  title: z.string().trim().min(1).optional().describe("Name a new page or use the grant’s default"),
  surfaceId: z.string().min(1).optional().describe("Existing page to update in this chat"),
}

/** The page's own title, when the caller names none: its `<title>`, else the entry's name. */
function titleOf(files: Readonly<Record<string, string>>): string {
  const entry = files[PAGE_ENTRY] ?? ""
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(entry)
  const title = match?.[1]?.trim() ?? ""
  return title.length > 0 ? title : "Page"
}

export function publishFiles(
  ctx: ToolContext,
  files: Readonly<Record<string, string>>,
  { surfaceId, placement = surfaceId ? "tab" : "inline", title }: {
    [K in keyof typeof publicationFields]?: z.infer<(typeof publicationFields)[K]>
  },
) {
  const name = placement === "tab" && !surfaceId ? newPageTitle(ctx, "html", title) : undefined
  return writeSurface(ctx, {
    renderer: "html",
    placement,
    ...(surfaceId ? { surfaceId } : {}),
    ...(name ?? { title: title ?? (placement === "tab" ? "" : titleOf(files)) }),
    source: files,
    files,
  })
}

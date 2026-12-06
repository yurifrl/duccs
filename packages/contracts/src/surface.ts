import { z } from "zod"

/** The three canvas renderers (§6); a markdown tab holds text, not a surface. */
export const SURFACE_RENDERERS = ["json-render", "openui", "html"] as const
export const SurfaceRendererSchema = z.enum(SURFACE_RENDERERS)
export type SurfaceRenderer = z.infer<typeof SurfaceRendererSchema>

/** A block is an inline surface; a canvas is a tab surface. Placement is the difference (§6). */
export const SurfacePlacementSchema = z.enum(["inline", "tab"])
export type SurfacePlacement = z.infer<typeof SurfacePlacementSchema>

/** One surface version. A body is stored once and pointed at by hash (§6). */
export const SurfaceSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  ownerDuckId: z.string().min(1),
  renderer: SurfaceRendererSchema,
  placement: SurfacePlacementSchema,
  title: z.string(),
  version: z.number().int().nonnegative(),
  /** This version's structure. */
  contentHash: z.string().min(1),
  /** The bytes it points at. */
  bodyHash: z.string().min(1),
})
export type Surface = z.infer<typeof SurfaceSchema>

/** An action from a rendered element, over the bridge (§6). */
export const SurfaceActionSchema = z.object({
  surfaceId: z.string().min(1),
  version: z.number().int().nonnegative(),
  elementId: z.string().min(1),
  name: z.string().min(1),
  params: z.record(z.string(), z.unknown()),
})
export type SurfaceAction = z.infer<typeof SurfaceActionSchema>

/** A comment anchored to an element, over the bridge (§6). */
export const SurfaceCommentSchema = z.object({
  surfaceId: z.string().min(1),
  version: z.number().int().nonnegative(),
  elementId: z.string().min(1),
  text: z.string().min(1),
})
export type SurfaceComment = z.infer<typeof SurfaceCommentSchema>

/**
 * What an action may produce: the catalog component handled it, it answers a
 * question, it wakes a duck, or nothing claimed it, in which case the core
 * answers `unhandled` instead of inventing a result (§6).
 */
export type SurfaceActionOutcome =
  | { kind: "handled"; version: number }
  | { kind: "answer"; value: unknown }
  | { kind: "wake"; duckId: string; input: string }
  | { kind: "unhandled" }

export const SurfaceActionOutcomeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("handled"), version: z.number().int().nonnegative() }),
  z.object({ kind: z.literal("answer"), value: z.unknown() }),
  z.object({ kind: z.literal("wake"), duckId: z.string().min(1), input: z.string() }),
  z.object({ kind: z.literal("unhandled") }),
])

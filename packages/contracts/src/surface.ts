import { z } from "zod"

/** The three canvas renderers (§6); a markdown tab holds text, not a surface. */
export const SURFACE_RENDERERS = ["json-render", "openui", "html"] as const
export const SurfaceRendererSchema = z.enum(SURFACE_RENDERERS)
export type SurfaceRenderer = z.infer<typeof SurfaceRendererSchema>

/** A block is an inline surface; a canvas is a tab surface. Placement is the difference (§6). */
export const SurfacePlacementSchema = z.enum(["inline", "tab"])
export type SurfacePlacement = z.infer<typeof SurfacePlacementSchema>

/** A draft body, written by a canvas's progress commits (§6 step 2). */
export const SurfaceDraftSchema = z.object({
  /** The structure those commits wrote. */
  contentHash: z.string().min(1),
  /** The body they wrote. */
  bodyHash: z.string().min(1),
  /** Epoch ms of the last progress write. */
  at: z.number().int().nonnegative(),
})
export type SurfaceDraft = z.infer<typeof SurfaceDraftSchema>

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
  /**
   * The body the progress commits wrote for the version after this one (§6 step
   * 2), kept off the version list until step 4 promotes it.
   */
  draft: SurfaceDraftSchema.optional(),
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

/**
 * The channel every canvas view posts on (§6). A mount mints a nonce, hands it
 * to the frame in the page, and accepts a message only from that frame's window
 * carrying it — an outside site never holds one, so its messages are refused.
 */
export const SURFACE_BRIDGE_CHANNEL = "duck-surface"

/** What a framed surface may post to the client: an action or a comment (§6). */
export const SurfaceBridgeMessageSchema = z.discriminatedUnion("kind", [
  z.object({
    channel: z.literal(SURFACE_BRIDGE_CHANNEL),
    kind: z.literal("action"),
    nonce: z.string().min(1),
    action: SurfaceActionSchema,
  }),
  z.object({
    channel: z.literal(SURFACE_BRIDGE_CHANNEL),
    kind: z.literal("comment"),
    nonce: z.string().min(1),
    comment: SurfaceCommentSchema,
  }),
])
export type SurfaceBridgeMessage = z.infer<typeof SurfaceBridgeMessageSchema>

/**
 * One framed body (§6): a published page, which carries the nonce its mount
 * minted, or an outside site pointed at its own URL, which never receives one.
 */
export const SurfaceFrameSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("page"), url: z.string().min(1), nonce: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("site"), url: z.string().min(1) }).strict(),
])
export type SurfaceFrame = z.infer<typeof SurfaceFrameSchema>

/**
 * A published page's `page.json`, written into its folder at publish time: the
 * origins its own bytes may reach, which the core turns into the page's CSP
 * (§6). A page's script and style bytes are inline, so without this a page that
 * fetches would be broken by its own policy.
 */
export const PageManifestSchema = z.object({
  /** The origins its scripts may fetch and post to (`connect-src`). */
  connectSrc: z.array(z.string().min(1)).optional(),
  /** The origins it may frame (`frame-src`) — the site an html canvas shows. */
  frameSrc: z.array(z.string().min(1)).optional(),
})
export type PageManifest = z.infer<typeof PageManifestSchema>

/**
 * The arguments of `canvas_create` (§5, §6). The capability replaces
 * `structure` with the renderer's own schema, so a duck's call is validated
 * against the library it draws with.
 */
export const CanvasCreateArgsSchema = z.object({
  title: z.string(),
  /** The renderer's structure. */
  structure: z.unknown(),
  /** The data the structure points at. */
  body: z.unknown(),
})
export type CanvasCreateArgs = z.infer<typeof CanvasCreateArgsSchema>

/**
 * The arguments of `canvas_patch` (§5, §6). The capability replaces `patch`
 * with the renderer's patch input, so each library's edit language stays its
 * own.
 */
export const CanvasPatchArgsSchema = z.object({
  surfaceId: z.string().min(1),
  /** The renderer's patch. */
  patch: z.unknown(),
  /** The data it points at, when the patch changes it too. */
  body: z.unknown().optional(),
})
export type CanvasPatchArgs = z.infer<typeof CanvasPatchArgsSchema>

/** The arguments of `canvas_read` (§5, §6): the newest version unless one is named. */
export const CanvasReadArgsSchema = z.object({
  surfaceId: z.string().min(1),
  version: z.number().int().nonnegative().optional(),
})
export type CanvasReadArgs = z.infer<typeof CanvasReadArgsSchema>

/** What a canvas write answers: the version it wrote and where its elements are (§5, §6). */
export const CanvasWriteResultSchema = z.object({
  surfaceId: z.string().min(1),
  version: z.number().int().nonnegative(),
  elementIds: z.array(z.string().min(1)),
})
export type CanvasWriteResult = z.infer<typeof CanvasWriteResultSchema>

/** What `canvas_read` answers: the version, the renderer and the body to reason over (§5, §6). */
export const CanvasReadResultSchema = CanvasWriteResultSchema.extend({
  renderer: SurfaceRendererSchema,
  title: z.string(),
  structure: z.unknown(),
  body: z.unknown(),
})
export type CanvasReadResult = z.infer<typeof CanvasReadResultSchema>

/** The `canvas` capability's config: the renderer this duck's canvases draw with (§3, §6). */
export const CanvasCapabilityConfigSchema = z.object({ renderer: SurfaceRendererSchema })
export type CanvasCapabilityConfig = z.infer<typeof CanvasCapabilityConfigSchema>

/**
 * The tab type a canvas gets (§6): `canvas.<renderer>`. The core writes the tab
 * with it and the client reads the renderer back out of it, so the two spell it
 * once.
 */
export const CANVAS_TAB_PREFIX = "canvas."
export function canvasTabType(renderer: SurfaceRenderer): string {
  return `${CANVAS_TAB_PREFIX}${renderer}`
}

/** The inputs a new surface is created with (§6). */
export interface SurfaceInput {
  roomId: string
  duckId: string
  renderer: SurfaceRenderer
  placement: SurfacePlacement
  title?: string
  /** The layout: what the renderer walks. */
  structure: unknown
  /** The data it points at. */
  body: unknown
}

/** What a write publishes: the next version's layout, data and title (§6). */
export interface SurfaceWriteInput {
  structure: unknown
  body: unknown
  title?: string
}

/** One surface version with the bytes it resolves to (§6). */
export interface StoredSurface {
  surface: Surface
  structure: unknown
  body: unknown
}

/** One canvas tab, the duck that owns it and the version it shows (§6). */
export interface CanvasTab {
  tabId: string
  title: string
  /** `canvas.<renderer>`. */
  type: string
  surfaceId: string
  ownerDuckId: string
  version: number
}

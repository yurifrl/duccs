import { z } from "zod"

/**
 * The four surface renderers (§6). `json-render` and `openui` draw a canvas a
 * duck composes; `html` publishes a page and `markdown` writes text beside the
 * chat. A tab of any of them is a surface.
 */
export const SURFACE_RENDERERS = ["json-render", "openui", "html", "markdown"] as const
export const SurfaceRendererSchema = z.enum(SURFACE_RENDERERS)
export type SurfaceRenderer = z.infer<typeof SurfaceRendererSchema>

/** The renderers a duck may compose freely in a canvas tab (§3, §6). */
export const CANVAS_RENDERERS = ["json-render", "openui"] as const
export const CanvasRendererSchema = z.enum(CANVAS_RENDERERS)
export type CanvasRenderer = z.infer<typeof CanvasRendererSchema>

/** A block is an inline surface; a canvas is a tab surface. Placement is the difference (§6). */
export const SurfacePlacementSchema = z.enum(["inline", "tab"])
export type SurfacePlacement = z.infer<typeof SurfacePlacementSchema>

/** A draft, written by a canvas's progress commits (§6 step 2). */
export const SurfaceDraftSchema = z.object({
  /** The source those commits wrote. */
  sourceHash: z.string().min(1),
  /** Epoch ms of the last progress write. */
  at: z.number().int().nonnegative(),
})
export type SurfaceDraft = z.infer<typeof SurfaceDraftSchema>

/**
 * What a surface frames when it shows an outside site instead of publishing a
 * page (§6): the address its frame points at and the origin the client's own
 * policy must allow. A site surface publishes no files, so it is a frame and a
 * title, and its `source` is empty.
 */
export const SurfaceSiteSchema = z
  .object({
    url: z.string().min(1),
    /** The origin the frame may reach; the client checks its own policy against it. */
    allow: z.string().min(1),
  })
  .strict()
export type SurfaceSite = z.infer<typeof SurfaceSiteSchema>

/** Absent on old pages whose names may have been edited by hand. */
export const PageNamingSchema = z.object({
  producerId: z.string().min(1).optional(),
  titleOrigin: z.enum(["explicit", "grant", "fallback"]).optional(),
  titleFallback: z.string().min(1).optional(),
})
export type PageNaming = z.infer<typeof PageNamingSchema>
export type PageTitle = PageNaming & { title: string }

export function pageTitleFor(
  producerId: string,
  explicit: string | undefined,
  configured: unknown,
  fallback?: string,
): PageTitle | undefined {
  const title = explicit?.trim()
  if (title) return { producerId, title, titleOrigin: "explicit" }
  const name = typeof configured === "string" ? configured.trim() : ""
  const titleFallback = fallback?.trim()
  if (!name && !titleFallback) return undefined
  return {
    producerId,
    title: name || titleFallback!,
    titleOrigin: name ? "grant" : "fallback",
    ...(titleFallback ? { titleFallback } : {}),
  }
}

/**
 * One surface version. What it stores is one thing, its `source`: the bytes a
 * renderer validates, patches and draws, whether that is a json-render spec, an
 * OpenUI program or a page (§6). The bytes live once and the version points at
 * them by hash. A site surface stores no bytes at all: its `frame` is the
 * address, and its source is empty.
 */
export const SurfaceSchema = z.object({
  ...PageNamingSchema.shape,
  id: z.string().min(1),
  roomId: z.string().min(1),
  ownerDuckId: z.string().min(1),
  renderer: SurfaceRendererSchema,
  placement: SurfacePlacementSchema,
  title: z.string(),
  /** The version this body is; the frame URL's `page` and its `surface.read` name it (§6). */
  version: z.number().int().nonnegative(),
  /** The hash of this version's source, which `surface.read` resolves. */
  sourceHash: z.string().min(1),
  /**
   * What the tab frames instead of a published page (§6): set on a site surface,
   * whose frame points at the address and publishes no files.
   */
  frame: SurfaceSiteSchema.optional(),
  /**
   * The draft the progress commits wrote for the version after this one (§6 step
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

/** A renderer's published action, scoped by its surrounding surface and version. */
const DeclaredSurfaceActionSchema = SurfaceActionSchema.omit({ surfaceId: true, version: true })
export type DeclaredSurfaceAction = z.infer<typeof DeclaredSurfaceActionSchema>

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
 * What a framed surface may do (§6), the one attribute both frames are drawn
 * with: run its own scripts, keep storage on the origin it is served from, and
 * submit forms. The origin is the part that matters: a page is served on a host
 * of its own, and the app's origin is never it, so `allow-same-origin` grants a
 * page its own storage and cookies and nothing of the app's.
 */
export const SURFACE_FRAME_SANDBOX = "allow-scripts allow-same-origin allow-forms"

/** The file a published page opens with; every page folder has one at its root (§6). */
export const PAGE_ENTRY = "index.html"

/** The manifest a published folder may carry, at its root (§6). */
export const PAGE_MANIFEST = "page.json"

/**
 * Whether a page's manifest may name this source (§6): an origin and nothing after
 * it. A source the page's policy cannot read is refused here, where the manifest is
 * written, rather than widening or emptying that policy by accident. Parsing it is
 * the rule, not a pattern over the text: `new URL` already knows that a wildcard is
 * not a host, that a port past 65535 fails, and what a value's own origin is.
 */
function isOrigin(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false
  if (url.hostname.includes("*") || url.hostname.split(".").includes("")) return false
  const port = Number(url.port)
  if (url.port !== "" && (port < 1 || port > 65535)) return false
  return url.origin === value
}

/** One source a manifest names, refused with the same words wherever it appears (§6). */
const OriginSchema = z
  .string()
  .refine(isOrigin, "not an origin, such as https://api.example.com")

/**
 * A published page's `page.json`, written into its folder at publish time: the
 * origins its own bytes may reach, which the core turns into the page's CSP
 * (§6). A page's script and style bytes are inline, so without this a page that
 * fetches would be broken by its own policy.
 */
export const PageManifestSchema = z.object({
  /** The origins its scripts may fetch and post to (`connect-src`). */
  connectSrc: z.array(OriginSchema).optional(),
  /** The origins it may frame (`frame-src`) — the site an html canvas shows. */
  frameSrc: z.array(OriginSchema).optional(),
})
export type PageManifest = z.infer<typeof PageManifestSchema>

/**
 * The arguments of `canvas_create` (§5, §6). The capability replaces `source`
 * with the renderer's own schema, so a duck's call is validated against the
 * library it draws with.
 */
export const CanvasCreateArgsSchema = z.object({
  title: z.string().trim().min(1).optional(),
  /** What the renderer stores, patches and draws: its spec, its program or its page. */
  source: z.unknown(),
})
export type CanvasCreateArgs = z.infer<typeof CanvasCreateArgsSchema>

/**
 * The arguments of `canvas_patch` (§5, §6). The capability replaces `patch`
 * with the renderer's patch input, so each library's edit language stays its
 * own. Nothing but the patch crosses: the source it edits comes from the
 * surface's newest version.
 */
export const CanvasPatchArgsSchema = z.object({
  surfaceId: z.string().min(1),
  /** The renderer's patch. */
  patch: z.unknown(),
})
export type CanvasPatchArgs = z.infer<typeof CanvasPatchArgsSchema>

/** The arguments of `canvas_read` (§5, §6): the newest version unless one is named. */
export const CanvasReadArgsSchema = z.object({
  surfaceId: z.string().min(1),
  version: z.number().int().nonnegative().optional(),
})
export type CanvasReadArgs = z.infer<typeof CanvasReadArgsSchema>

/**
 * What a canvas write answers (§5, §6): where it landed, or why it wrote
 * nothing. A renderer that refuses a source says so in its own words, and the
 * duck reads that as its tool's result — never as a failed call.
 */
export const CanvasWriteResultSchema = z.union([
  z.object({
    ok: z.literal(true),
    surfaceId: z.string().min(1),
    version: z.number().int().nonnegative(),
    /** Every element id the written source declares, so an action may name one. */
    elementIds: z.array(z.string().min(1)),
  }),
  z.object({
    ok: z.literal(false),
    /** Why it refused the source, one line each, for the duck to fix and resend. */
    errors: z.array(z.string().min(1)),
  }),
])
export type CanvasWriteResult = z.infer<typeof CanvasWriteResultSchema>

/** What `canvas_read` answers: the version, the renderer and the source to reason over (§5, §6). */
export const CanvasReadResultSchema = z.object({
  surfaceId: z.string().min(1),
  version: z.number().int().nonnegative(),
  elementIds: z.array(z.string().min(1)),
  renderer: SurfaceRendererSchema,
  title: z.string(),
  source: z.unknown(),
})
export type CanvasReadResult = z.infer<typeof CanvasReadResultSchema>

/** The `canvas` capability's config: the renderer this duck's canvases draw with (§3, §6). */
export const CanvasCapabilityConfigSchema = z.object({ renderer: CanvasRendererSchema })
export type CanvasCapabilityConfig = z.infer<typeof CanvasCapabilityConfigSchema>

/** The tab type ids of the built-in surfaces (§6): the core writes them, the client matches them. */
export const MARKDOWN_TAB_TYPE = "markdown"
export const HTML_TAB_TYPE = "html"

/** The tab type id each renderer's surface gets (§6). */
export const TAB_TYPE_OF_RENDERER: Record<SurfaceRenderer, string> = {
  "json-render": "canvas.json-render",
  openui: "canvas.openui",
  html: HTML_TAB_TYPE,
  markdown: MARKDOWN_TAB_TYPE,
}

/**
 * The tab type a surface's tab carries (§6). Written once here, so the core never
 * builds an id by hand and the client never reads a renderer back out of one: a
 * renderer is known from the surface, and the tab type from this map.
 */
export function tabTypeOf(renderer: SurfaceRenderer): string {
  return TAB_TYPE_OF_RENDERER[renderer]
}

/** The prefix the two canvas tab ids share (§6); no other tab type uses it. */
export const CANVAS_TAB_PREFIX = "canvas."

/** The inputs a new surface is created with (§6). */
export interface SurfaceInput extends PageNaming {
  roomId: string
  duckId: string
  renderer: SurfaceRenderer
  placement: SurfacePlacement
  title?: string
  /**
   * What the renderer stores, patches and draws; empty for a site surface, whose
   * frame is the address it shows (§6).
   */
  source: unknown
  /** Set when the surface shows an outside site rather than a published page (§6). */
  frame?: SurfaceSite
}

/** What a write publishes: the next version's source and title (§6). */
export interface SurfaceWriteInput {
  source: unknown
  title?: string
}

/** One surface version with the source it resolves to (§6). */
export interface StoredSurface {
  surface: Surface
  source: unknown
}

/**
 * What `surface.read` answers (§6, §11): one version as a document, the source
 * its hash resolves to, and the element ids an action or comment may name. The
 * frame a site surface shows travels in `surface.frame`, so a client that draws
 * a live site needs no second read.
 */
export const SurfaceReadReplySchema = z.object({
  surface: SurfaceSchema,
  source: z.unknown(),
  elementIds: z.array(z.string().min(1)),
  actions: z.array(DeclaredSurfaceActionSchema).optional(),
})
export type SurfaceReadReply = z.infer<typeof SurfaceReadReplySchema>

/** One canvas tab, the duck that owns it and the version it shows (§6). */
export interface CanvasTab {
  tabId: string
  title: string
  /** The tab type the surface's renderer maps to, from `tabTypeOf` (§6). */
  type: string
  /** The renderer that draws it, so a client never infers one from the id (§6). */
  renderer: SurfaceRenderer
  surfaceId: string
  ownerDuckId: string
  version: number
}

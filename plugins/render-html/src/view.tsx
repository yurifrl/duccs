import { useEffect, useMemo, useRef, useState, type ReactElement } from "react"

import {
  SURFACE_PAGE_PATH,
  SurfaceBridgeMessageSchema,
  SurfaceSchema,
  type DocumentEnvelope,
  type PluginView,
  type Surface,
  type SurfaceBridgeMessage,
  type SurfaceFrame,
} from "@duck/contracts"

/**
 * The `html` renderer's view half (§6): the frame a published page is drawn in,
 * the chrome bar above it, and the bridge that carries a page's actions and
 * comments out of the frame and only out of *that* frame.
 *
 * The module holds no database handle: it reads the surfaces the wire already
 * ships and asks the frame for nothing. A page is a sandboxed frame with
 * scripts allowed and no same-origin — it can run its own code and reach
 * neither the app's DOM, its storage, nor the app's socket.
 */

/** What the frame is allowed to do: scripts, and nothing that touches our origin (§6). */
export const FRAME_SANDBOX = "allow-scripts"

/** How long a frame may stay blank before the view offers to open it elsewhere. */
export const FRAME_LOAD_TIMEOUT_MS = 4000

/** The height a page takes inside a message, so a figure does not own the column (§6). */
export const INLINE_HEIGHT_PX = 360

/** The frame's chrome, in the app's palette variables so the module ships no theme of its own. */
const CHROME = {
  bar: "var(--duck-paper2)",
  line: "var(--duck-line)",
  ink: "var(--duck-slate)",
  faint: "var(--duck-faint)",
  card: "var(--duck-card)",
} as const

export interface HtmlChromeProps {
  title: string
  /** The address the bar names: the page's path, or the site's own host. */
  shown: string
  version: number
}

/** The bar above a frame: three dots, the address, and the version on screen. */
export function HtmlChrome({ shown, version }: HtmlChromeProps): ReactElement {
  return (
    <div
      aria-label="page frame"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "7px 10px",
        borderBottom: `1px solid ${CHROME.line}`,
        background: CHROME.bar,
        font: "11px ui-monospace, monospace",
        color: CHROME.faint,
      }}
    >
      <span aria-hidden="true" style={{ display: "flex", gap: 4 }}>
        {[0, 1, 2].map((dot) => (
          <i
            key={dot}
            style={{ width: 6, height: 6, borderRadius: "50%", background: CHROME.line }}
          />
        ))}
      </span>
      <span
        style={{
          flex: 1,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          color: CHROME.ink,
        }}
      >
        {shown}
      </span>
      <span style={{ color: CHROME.faint }}>{`v${version}`}</span>
    </div>
  )
}

export interface HtmlFrameProps {
  /** What the frame is pointed at: a published page, or an outside site (§6). */
  frame: SurfaceFrame
  title: string
  version: number
  /** Height in px; `undefined` fills the tab. */
  height?: number
  /** One message the frame posted, already checked for source, channel and nonce. */
  onMessage?: (message: SurfaceBridgeMessage) => void
}

/**
 * One frame and the bridge to it. The listener is installed only for a `page`
 * frame, whose mount minted the nonce it handed over: an outside site never
 * receives a nonce, so nothing it posts can be mistaken for the page's own
 * word (§6).
 */
export function HtmlFrame({
  frame,
  title,
  version,
  height,
  onMessage,
}: HtmlFrameProps): ReactElement {
  const element = useRef<HTMLIFrameElement | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "stalled">("loading")
  const nonce = frame.kind === "page" ? frame.nonce : undefined

  useEffect(() => {
    const timer = setTimeout(() => {
      setState((current) => (current === "ready" ? current : "stalled"))
    }, FRAME_LOAD_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [frame.url])

  useEffect(() => {
    if (nonce === undefined || onMessage === undefined) return
    const handler = (event: MessageEvent): void => {
      const message = acceptFrameMessage(event, element.current?.contentWindow ?? null, nonce)
      if (message !== undefined) onMessage(message)
    }
    window.addEventListener("message", handler)
    return () => window.removeEventListener("message", handler)
  }, [nonce, onMessage])

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: height === undefined ? "100%" : `${height}px`,
        minHeight: 0,
        border: `1px solid ${CHROME.line}`,
        borderRadius: 10,
        overflow: "hidden",
        background: CHROME.card,
      }}
    >
      <HtmlChrome title={title} shown={frame.url} version={version} />
      {state === "stalled" ? (
        <p style={{ margin: 0, padding: 14, font: "12px system-ui", color: CHROME.ink }}>
          The page has not drawn itself — it may refuse to be framed.{" "}
          <a href={frame.url} target="_blank" rel="noreferrer">
            Open it in a browser instead.
          </a>
        </p>
      ) : null}
      <iframe
        ref={element}
        title={title}
        src={frame.url}
        sandbox={FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        onLoad={() => setState("ready")}
        style={{ flex: 1, width: "100%", minHeight: 0, border: 0, background: CHROME.card }}
      />
    </div>
  )
}

/**
 * The address a published page version is served at (§6), plus the mount's own
 * parameters: the page reads `nonce`, `surface` and `version` back out of its
 * `location.search` to build an action or a comment.
 */
export function pageUrl(
  roomId: string,
  surfaceId: string,
  version: number,
  nonce?: string,
): string {
  const base = `${SURFACE_PAGE_PATH}/${encodeURIComponent(roomId)}/${encodeURIComponent(surfaceId)}/${version}`
  const query = new URLSearchParams({ surface: surfaceId, version: String(version) })
  if (nonce !== undefined) query.set("nonce", nonce)
  return `${base}?${query.toString()}`
}

/** A nonce a mount mints for its frame; the core never sees it, so nothing else can guess it. */
export function mintNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")
}

/** The frame one published page version is drawn in, nonce and all (§6). */
export function pageFrame(roomId: string, surfaceId: string, version: number): SurfaceFrame {
  const nonce = mintNonce()
  return { kind: "page", url: pageUrl(roomId, surfaceId, version, nonce), nonce }
}

/**
 * The frame a site surface shows (§6): its own address, framed under the origin
 * the surface says the frame may reach. A surface whose `allow` is not its URL's
 * origin is refused here — the client's own policy is the last word on framing,
 * and a mismatched pair is a surface that never framed anything legitimate.
 */
export function siteFrameOf(surface: Surface): SurfaceFrame | undefined {
  const site = surface.frame
  if (site === undefined) return undefined
  let url: URL
  try {
    url = new URL(site.url)
  } catch {
    return undefined
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined
  if (url.origin !== site.allow) return undefined
  return { kind: "site", url: site.url }
}

/** The frame one surface is drawn in: its site's address, or its newest page's (§6). */
export function frameOf(surface: Surface): SurfaceFrame | undefined {
  if (surface.frame !== undefined) return siteFrameOf(surface)
  return pageFrame(surface.roomId, surface.id, surface.version)
}

/**
 * The one gate a frame's words pass (§6): they must come from this very frame's
 * window, carry the contract's channel and shape, and carry this mount's nonce.
 * A site that never received a nonce cannot produce one, so its posts stop here.
 */
export function acceptFrameMessage(
  event: { readonly source: unknown; readonly data: unknown },
  frameWindow: unknown,
  nonce: string,
): SurfaceBridgeMessage | undefined {
  if (frameWindow === null || event.source !== frameWindow) return undefined
  const parsed = SurfaceBridgeMessageSchema.safeParse(event.data)
  if (!parsed.success || parsed.data.nonce !== nonce) return undefined
  return parsed.data
}

/** The newest html surface this tab draws: the duck's own, in this room, on the tab (§6). */
function htmlSurfaceOf(surfaces: readonly Surface[], view: PluginView): Surface | undefined {
  // A surface the host names is drawn as it is, wherever it is placed: an inline one in a message.
  if (view.surfaceId !== undefined) {
    return surfaces
      .filter((surface) => surface.id === view.surfaceId)
      .sort((a, b) => a.version - b.version)
      .at(-1)
  }
  return surfaces
    .filter(
      (surface) =>
        surface.roomId === view.room.id &&
        surface.renderer === "html" &&
        surface.placement === "tab" &&
        surface.ownerDuckId === view.tab.duckId,
    )
    .sort((a, b) => a.version - b.version)
    .at(-1)
}

/** The surfaces the wire has shipped so far, newest body per surface id. */
function useSurfaces(view: PluginView): Surface[] {
  const [byId, setById] = useState<Record<string, Surface>>({})

  useEffect(() => {
    const absorb = (documents: readonly DocumentEnvelope[]): void => {
      const next: Record<string, Surface> = {}
      for (const document of documents) {
        if (document.kind !== "surface") continue
        const parsed = SurfaceSchema.safeParse(document.body)
        if (parsed.success) next[parsed.data.id] = parsed.data
      }
      if (Object.keys(next).length === 0) return
      setById((current) => ({ ...current, ...next }))
    }
    const offSnapshot = view.subscribe("snapshot", (payload) => absorb(payload.documents))
    const offPatch = view.subscribe("patch", (payload) => absorb(payload.changes))
    return () => {
      offSnapshot()
      offPatch()
    }
  }, [view])

  return useMemo(() => Object.values(byId), [byId])
}

/**
 * One html tab: the duck's newest published page in a sandboxed frame, with the
 * comments it posts landing in the room as `surface.comment` (§6).
 */
export default function HtmlTabView(view: PluginView): ReactElement {
  const surfaces = useSurfaces(view)
  const surface = htmlSurfaceOf(surfaces, view)
  const duck = view.ducks.find((candidate) => candidate.id === view.tab.duckId)

  const frame = useMemo(() => (surface === undefined ? undefined : frameOf(surface)), [surface])

  const onMessage = useMemo(() => {
    if (surface === undefined) return undefined
    return (message: SurfaceBridgeMessage): void => {
      if (message.kind === "comment") {
        void view.send("surface.comment", message.comment).catch(() => {})
        return
      }
      void view.send("surface.action", message.action).catch(() => {})
    }
  }, [surface, view])

  if (surface === undefined) {
    return (
      <p style={{ margin: 0, padding: 18, font: "13px system-ui", color: CHROME.faint }}>
        {`${duck?.name ?? "This duck"} has not published a page yet.`}
      </p>
    )
  }

  if (frame === undefined) {
    return (
      <p style={{ margin: 0, padding: 18, font: "13px system-ui", color: CHROME.faint }}>
        {`${surface.title.length > 0 ? surface.title : "This site"} is framed at an address this app does not allow.`}
      </p>
    )
  }

  return (
    <HtmlFrame
      frame={frame}
      title={surface.title.length > 0 ? surface.title : (duck?.name ?? "HTML page")}
      version={surface.version}
      onMessage={onMessage}
    />
  )
}

/**
 * The same frame inside a message (§6), at a fixed height: a page in the room's
 * log reads as a figure rather than taking the whole column.
 */
export function InlineHtmlSurface(props: HtmlFrameProps): ReactElement {
  return <HtmlFrame height={props.height ?? INLINE_HEIGHT_PX} {...props} />
}

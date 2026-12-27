import { useEffect, useState } from "react"
import {
  SurfaceSchema,
  type CanvasRenderer,
  type CommandName,
  type CommandPayloads,
  type CommandReplies,
  type DocumentEnvelope,
  type PluginView,
  type ReplyError,
  type Surface,
  type SurfaceRenderer,
} from "@duck/contracts"

/** A reply the core's `link.request` resolves to, stripped of wire framing (§11). */
export type RequestFn = <K extends CommandName>(
  name: K,
  payload: CommandPayloads[K],
) => Promise<
  | { ok: true; payload: CommandReplies[K] }
  | { ok: false; error: ReplyError }
>

/** Looks up a surface by id in the store's document collection. */
export type FindSurfaceFn = (id: string) => Surface | undefined

/**
 * Tracks one surface from the store and fetches its version history on mount.
 * Pairs with any wire that answers `surface.versions`.
 */
export function useSurface(
  findSurface: FindSurfaceFn,
  request: RequestFn,
  surfaceId: string | undefined,
): {
  surface: Surface | undefined
  versions: Surface[]
  loading: boolean
} {
  const surface = surfaceId ? findSurface(surfaceId) : undefined

  const [versions, setVersions] = useState<Surface[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!surfaceId) {
      setVersions([])
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)

    request("surface.versions", { surfaceId }).then((reply) => {
      if (cancelled) return
      if (reply.ok) setVersions(reply.payload.versions)
      setLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [request, surfaceId])

  return { surface, versions, loading }
}

/** Inline views use the host's published read. Only live tabs listen to the room. */
export function usePluginSurface(view: PluginView, renderer: SurfaceRenderer): Surface | undefined {
  const { inline, surfaceId, subscribe } = view
  const roomId = view.room.id
  const owner = view.tab.duckId
  const [live, setLive] = useState<Surface>()

  function matches(surface: Surface) {
    return surface.roomId === roomId && surface.renderer === renderer &&
      (surfaceId !== undefined ? surface.id === surfaceId :
        surface.placement === "tab" && surface.ownerDuckId === owner)
  }

  useEffect(() => {
    if (inline) return
    const absorb = (documents: readonly DocumentEnvelope[], reset: boolean) => {
      let newest: Surface | undefined
      for (const document of documents) {
        if (document.kind !== "surface") continue
        const parsed = SurfaceSchema.safeParse(document.body)
        if (!parsed.success || !matches(parsed.data)) continue
        const surface = parsed.data
        if (!newest || surface.version > newest.version ||
          (surface.version === newest.version && (surface.draft || !newest.draft))) newest = surface
      }
      if (reset) setLive(newest)
      else if (newest) {
        const patch = newest
        setLive((current) => current && current.version > patch.version ? current : patch)
      }
    }
    const offSnapshot = subscribe("snapshot", ({ documents }) => absorb(documents, true))
    const offPatch = subscribe("patch", ({ changes }) => absorb(changes, false))
    return () => {
      offSnapshot()
      offPatch()
    }
  }, [inline, owner, renderer, roomId, subscribe, surfaceId])

  const surface = inline ? inline.surface : live
  return surface && matches(surface) ? surface : undefined
}

type SurfaceRead = { reply?: CommandReplies["surface.read"]; error?: string }

/** Pinned reads ignore newer publications and drafts. Live reads follow each change of source. */
export function useSurfaceRead(send: PluginView["send"], member: Surface | undefined, version?: number): SurfaceRead {
  const surfaceId = member?.id
  const roomId = member?.roomId
  const renderer = member?.renderer
  const key = JSON.stringify(version === undefined
    ? [roomId, surfaceId, renderer, member?.version, member?.sourceHash, member?.draft?.sourceHash]
    : [roomId, surfaceId, renderer, version])
  const [state, setState] = useState<SurfaceRead & { key: string }>()

  useEffect(() => {
    if (surfaceId === undefined) return
    let active = true
    const unavailable = () => {
      if (active) setState({ key, error: "Surface version unavailable" })
    }
    void send("surface.read", version === undefined ? { surfaceId } : { surfaceId, version }).then((reply) => {
      if (!active) return
      const { surface } = reply
      if (surface.id !== surfaceId || surface.roomId !== roomId || surface.renderer !== renderer ||
        (version !== undefined && (surface.version !== version || surface.draft))) return unavailable()
      setState({ key, reply })
    }, unavailable)
    return () => { active = false }
  }, [key, renderer, roomId, send, surfaceId, version])
  return state?.key === key ? state : {}
}

/** A renderer draws the same reply for a pinned inline canvas and a live tab. */
export function useCanvas(view: PluginView, renderer: CanvasRenderer) {
  const surface = usePluginSurface(view, renderer)
  const read = useSurfaceRead(view.send, view.inline ? undefined : surface)
  if (!surface) {
    const duck = view.ducks.find((candidate) => candidate.id === view.tab.duckId)
    return { error: `${duck?.name ?? "This duck"} has not drawn a canvas yet.` }
  }
  return view.inline ? { reply: view.inline } : read
}
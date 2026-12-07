import { useEffect, useState } from "react"
import type { CommandName, CommandPayloads, CommandReplies, ReplyError, Surface } from "@duck/contracts"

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
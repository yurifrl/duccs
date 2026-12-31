import { useCallback, useEffect, useRef, useState } from "react"
import type { WatchEntry } from "@duck/contracts"
import { explorerRows, type Directory } from "./explorer"
import type { Workspaces } from "./use-workspaces"

// Apply back pressure when refreshing many expanded folders at once.
const MAX_LISTINGS = 6

export function useDirectories(
  spaces: Workspaces,
  watching: boolean,
  entries: readonly WatchEntry[],
  revision: string,
) {
  const { request, linked, roomId } = spaces
  const [hidden, setHidden] = useState(false)
  const [toggled, setToggled] = useState(new Set<string>())
  const [directories, setDirectories] = useState(new Map<string, Directory>())
  const pending = useRef(new Set<string>())
  const loaded = useRef(revision)

  const refresh = useCallback(() => {
    pending.current = new Set()
    setDirectories(new Map())
  }, [])

  useEffect(() => {
    if (loaded.current === revision) return
    loaded.current = revision
    refresh()
  }, [revision, refresh])

  function fold(path: string) {
    const next = new Set(toggled)
    if (!next.delete(path)) next.add(path)
    setToggled(next)
  }

  async function load(path: string, more = false) {
    const batch = pending.current
    if (!roomId || batch.has(path)) return
    batch.add(path)
    const previous = more ? directories.get(path)?.page : undefined
    const result = await request("workspace.browse", { roomId, path, hidden, offset: previous?.entries.length })
    if (pending.current !== batch) return
    batch.delete(path)
    const data: Directory = result.ok
      ? { page: previous
        ? { ...result.payload, entries: [...previous.entries, ...result.payload.entries] }
        : result.payload }
      : { error: result.error.message }
    setDirectories((held) => new Map(held).set(path, data))
  }

  const rows = explorerRows(linked, directories, toggled, watching, entries)
  useEffect(() => {
    for (const row of rows) {
      if (pending.current.size >= MAX_LISTINGS) break
      if (!row.open || row.missing || (watching && row.kind !== "folder")) continue
      if (!directories.has(row.path)) void load(row.path)
    }
  }, [rows, directories, watching])

  return {
    rows, fold, hidden,
    more: (path: string) => void load(path, true),
    toggleHidden: () => { setHidden(!hidden); refresh() },
  }
}

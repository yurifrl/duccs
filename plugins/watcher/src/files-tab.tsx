import { useEffect, useRef, useState, type ReactElement } from "react"

import { WatchListSchema, type PluginView, type WatchList } from "@duck/contracts"
import { Text, TextArea, View, pressable } from "@duck/ui"

/**
 * The files tab's browser view (§6): the module a manifest's `view` names, which
 * the client loads with `import()` and draws with the room on screen.
 *
 * The tab shows and edits one room's watch list. The list is a `room-watch`
 * document, so the view reads it twice over the wire it already holds: the
 * `watch.get` reply when the tab opens, and every snapshot or patch that carries
 * a list for this room. `watch.set` replaces the list whole, so saving sends the
 * paths typed here as the whole list.
 */

/** What the host draws: a component that takes the view's props and nothing else. */
export type FilesTab = (view: PluginView) => ReactElement

const lines = (paths: readonly string[]): string => paths.join("\n")

export default function FilesTab(view: PluginView): ReactElement {
  const roomId = view.room.id
  const [paths, setPaths] = useState<string[]>()
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  /** Set once the user types, so a patch from the core never eats a live edit. */
  const editing = useRef(false)

  useEffect(() => {
    // A list that arrives — from a snapshot, a patch or the `watch.get` reply —
    // becomes both the shown list and the editor's seed, unless the user is
    // mid-edit on this tab already.
    const apply = (list: WatchList): void => {
      if (list.roomId !== roomId) return
      setPaths(list.paths)
      if (!editing.current) setDraft(lines(list.paths))
    }
    const read = (body: unknown): void => {
      const parsed = WatchListSchema.safeParse(body)
      if (parsed.success) apply(parsed.data)
    }

    const offSnapshot = view.subscribe("snapshot", (payload) => {
      for (const document of payload.documents) {
        if (document.kind === "room-watch") read(document.body)
      }
    })
    const offPatch = view.subscribe("patch", (payload) => {
      for (const document of payload.changes) {
        if (document.kind === "room-watch") read(document.body)
      }
    })
    view.send("watch.get", { roomId }).then(apply, (cause: unknown) => {
      setError(cause instanceof Error ? cause.message : String(cause))
    })

    return () => {
      offSnapshot()
      offPatch()
    }
  }, [view, roomId])

  const next = draft
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  const save = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      await view.send("watch.set", { roomId, paths: next })
      editing.current = false
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View padding={16} gap={10}>
      <Text fontWeight="600">{view.room.name}</Text>
      <Text fontSize={12} opacity={0.7}>
        {paths === undefined
          ? "Reading this room's watch list…"
          : paths.length === 0
            ? "This room watches nothing yet. One path per line; saving replaces the whole list."
            : `Watching ${paths.length} path${paths.length === 1 ? "" : "s"}. One path per line; saving replaces the whole list.`}
      </Text>
      <TextArea
        aria-label="paths to watch"
        value={draft}
        onChangeText={(text: string) => {
          editing.current = true
          setDraft(text)
        }}
        placeholder={"src/index.ts\napp/**/*.tsx"}
        rows={6}
        fontFamily="$mono"
        fontSize={12}
      />
      <View
        alignSelf="flex-start"
        paddingHorizontal={12}
        paddingVertical={6}
        borderRadius={6}
        opacity={busy || next.length === 0 ? 0.5 : 1}
        {...pressable(
          () => {
            if (!busy && next.length > 0) void save()
          },
          "replace watch list",
        )}
      >
        <Text fontSize={12} fontWeight="600">
          {busy ? "Saving…" : "Replace watch list"}
        </Text>
      </View>
      {error === undefined ? null : (
        <Text fontSize={12} color="$red10">
          {error}
        </Text>
      )}
    </View>
  )
}

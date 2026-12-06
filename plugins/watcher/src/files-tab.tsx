import { useState, type ReactElement } from "react"

import type { PluginView } from "@duck/contracts"
import { Text, TextArea, View, pressable } from "@duck/ui"

/**
 * The files tab's browser view (§6): the module a manifest's `view` names, which
 * the client loads with `import()` and draws with the room on screen.
 *
 * The tab edits one room's watch list. `watch.set` replaces the list whole and
 * the wire has no command that reads it back (§11), so the editor starts empty
 * and says what saving does: the paths typed here become the whole list.
 */

/** What the host draws: a component that takes the view's props and nothing else. */
export type FilesTab = (view: PluginView) => ReactElement

export default function FilesTab(view: PluginView): ReactElement {
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const paths = draft
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  const save = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      await view.send("watch.set", { roomId: view.room.id, paths })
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
        One path per line. Saving replaces this room&apos;s whole watch list.
      </Text>
      <TextArea
        aria-label="paths to watch"
        value={draft}
        onChangeText={setDraft}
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
        opacity={busy || paths.length === 0 ? 0.5 : 1}
        {...pressable(
          () => {
            if (!busy && paths.length > 0) void save()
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

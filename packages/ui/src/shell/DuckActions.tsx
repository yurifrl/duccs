import { useRef, useState } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { NOTE, PrimaryButton, Verb } from "./page-parts"

export type DuckActionsProps = {
  onCreateDuck: () => void
  /** The client reads a browser file and opens a draft, or returns a message to show here. */
  onImportDuck: (file: File) => Promise<string | undefined>
}

/** Both the library and the channel picker open the same editor for a new duck. */
export function DuckActions({
  onCreateDuck,
  onImportDuck,
  onOpened,
}: DuckActionsProps & { onOpened?: () => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string>()

  const importFile = async (file: File) => {
    setReading(true)
    setError(undefined)
    try {
      const message = await onImportDuck(file)
      if (message === undefined) onOpened?.()
      else setError(message)
    } finally {
      setReading(false)
    }
  }

  return (
    <View gap={6} paddingHorizontal={8} paddingBottom={8}>
      <View flexDirection="row" alignItems="center" gap={6}>
        <PrimaryButton
          label="Create duck"
          disabled={reading}
          onPress={() => {
            setError(undefined)
            onCreateDuck()
            onOpened?.()
          }}
        />
        <Verb label={reading ? "Reading…" : "Import"} disabled={reading} onPress={() => picker.current?.click()} />
        <input
          ref={picker}
          hidden
          type="file"
          aria-label="Import a duck from JSON or YAML"
          accept=".json,.yaml,.yml,application/json,application/yaml"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ""
            if (file) void importFile(file)
          }}
        />
      </View>
      {error && <Text role="alert" {...NOTE} color={palette.tra}>{error}</Text>}
    </View>
  )
}

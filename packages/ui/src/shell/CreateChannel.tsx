import { useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import type { ChannelDuck } from "./ChannelDucks"
import { Dialog } from "./Dialog"
import { DuckPicker } from "./DuckPicker"
import { pressable, switchable } from "./pressable"

/** Everything the create-channel dialog needs: your ducks, the ones that start on, and how to create. */
export type CreateChannelProps = {
  /** Every duck you have. */
  ducks: readonly ChannelDuck[]
  /** The ducks that start switched on: the ones enabled in the library. */
  initialDuckIds: readonly string[]
  /** Creates the channel with the ducks chosen. Resolves to an error message to show, or undefined when it worked. */
  onCreate: (name: string, duckIds: string[]) => Promise<string | undefined>
  onClose: () => void
}

/** The mark a chosen duck's box carries. */
const CHECK = "M3.6 8.4 6.4 11.2 12.4 5.2"

/**
 * The create-channel dialog: a name, then the ducks that start in it, found by name or title.
 * The ducks switched on in the library start chosen; each can be switched off here to leave it
 * out.
 */
export function CreateChannel({
  ducks,
  initialDuckIds,
  onCreate,
  onClose,
}: CreateChannelProps) {
  const [name, setName] = useState("")
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(initialDuckIds))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [focused, setFocused] = useState(false)

  const toggle = (duckId: string) => {
    setChosen((current) => {
      const next = new Set(current)
      if (next.has(duckId)) next.delete(duckId)
      else next.add(duckId)
      return next
    })
  }

  const trimmed = name.trim()
  const canCreate = trimmed.length > 0 && !busy

  const submit = async () => {
    if (!canCreate) return
    setBusy(true)
    setError(undefined)
    const failure = await onCreate(
      trimmed,
      ducks.filter((duck) => chosen.has(duck.id)).map((duck) => duck.id),
    )
    setBusy(false)
    if (failure !== undefined) setError(failure)
  }

  return (
    <Dialog
      label="create a channel"
      title="New channel"
      busy={busy}
      onClose={onClose}
      footer={
        <View
          height={36}
          paddingHorizontal={18}
          borderRadius={8}
          alignItems="center"
          justifyContent="center"
          backgroundColor={canCreate ? palette.accent : palette.sendOff}
          {...pressable(() => void submit(), "create channel")}
          aria-disabled={!canCreate}
          cursor={canCreate ? "pointer" : "default"}
        >
          <Text
            fontFamily="sans"
            fontSize={14}
            fontWeight="500"
            color={canCreate ? palette.sendOn : palette.sendOffFg}
          >
            {busy ? "Creating…" : "Create"}
          </Text>
        </View>
      }
    >
      <View>
        <Text fontFamily="sans" fontSize={13} lineHeight="18px" fontWeight="500" color={palette.ink}>
          Channel name
        </Text>
        <View
          flexDirection="row"
          marginTop={8}
          height={36}
          borderRadius={8}
          backgroundColor={palette.railBg}
          borderWidth={1}
          borderColor={focused ? palette.accent : palette.line}
          paddingHorizontal={12}
          alignItems="center"
        >
          <TextArea
            value={name}
            onChangeText={setName}
            placeholder="Ex: Project Falcon"
            aria-label="new channel name"
            rows={1}
            flex={1}
            autoFocus
            fontFamily="sans"
            fontSize={14}
            lineHeight="20px"
            color={palette.ink}
            backgroundColor="transparent"
            borderWidth={0}
            padding={0}
            style={{ resize: "none", outline: "none" }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(event: { key: string; shiftKey: boolean; preventDefault: () => void }) => {
              if (event.key !== "Enter" || event.shiftKey) return
              event.preventDefault()
              void submit()
            }}
          />
        </View>
      </View>

      <View>
        <Text fontFamily="sans" fontSize={13} lineHeight="18px" fontWeight="500" color={palette.ink}>
          Add ducks
        </Text>
        <View marginTop={8}>
          <DuckPicker
            ducks={ducks}
            label="ducks to add"
            press={(duck) => ({
              ...switchable(() => toggle(duck.id), `add ${duck.name} to this channel`, chosen.has(duck.id)),
              role: "checkbox",
            })}
            mark={(duck) => <ChosenBox on={chosen.has(duck.id)} />}
          />
        </View>
      </View>

      {error === undefined ? null : (
        <Text role="alert" fontSize={11.5} color={palette.dangerFg}>
          {error}
        </Text>
      )}
    </Dialog>
  )
}

/** The box that shows whether a duck is chosen; its row is what is pressed. */
function ChosenBox({ on }: { on: boolean }) {
  return (
    <View
      width={16}
      height={16}
      borderRadius={4}
      borderWidth={1}
      borderColor={on ? palette.accent : palette.line2}
      backgroundColor={on ? palette.accent : "transparent"}
      alignItems="center"
      justifyContent="center"
      aria-hidden
    >
      {on ? (
        <svg
          viewBox="0 0 16 16"
          width={16}
          height={16}
          fill="none"
          stroke={palette.sendOn}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d={CHECK} />
        </svg>
      ) : null}
    </View>
  )
}

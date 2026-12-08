import { useEffect, useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { Avatar } from "./Avatar"
import type { ChannelDuck } from "./ChannelDucks"
import { pressable, switchable } from "./pressable"

/** Everything the create-channel dialog needs: your ducks, the ones that start on, and how to create. */
export type CreateChannelProps = {
  /** Every duck you have, system ducks included. */
  ducks: readonly ChannelDuck[]
  /** The ducks that start switched on: the ones enabled in the library. */
  initialDuckIds: readonly string[]
  /** Creates the channel with the ducks chosen. Resolves to an error message to show, or undefined when it worked. */
  onCreate: (name: string, duckIds: string[]) => Promise<string | undefined>
  onClose: () => void
}

/** The magnifier that marks the duck search field, drawn like the rail's icons. */
const MAGNIFIER = ["M8.6 3.6a5 5 0 1 0 0 10 5 5 0 0 0 0-10", "M12.3 12.3 16.5 16.5"]

/** The mark a chosen duck's box carries. */
const CHECK = "M3.6 8.4 6.4 11.2 12.4 5.2"

/**
 * The create-channel dialog: a name, then the ducks that start in it, found by name or title.
 * The ducks switched on in the library start chosen; each can be switched off here to leave it
 * out. The system ducks are in every channel by themselves, so they are not listed here.
 */
export function CreateChannel({
  ducks,
  initialDuckIds,
  onCreate,
  onClose,
}: CreateChannelProps) {
  const [name, setName] = useState("")
  const [search, setSearch] = useState("")
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(initialDuckIds))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [focused, setFocused] = useState(false)

  const mine = ducks.filter((duck) => !duck.system)
  const wanted = search.trim().toLowerCase()
  const shown = mine.filter(
    (duck) =>
      wanted.length === 0 ||
      duck.name.toLowerCase().includes(wanted) ||
      duck.title.toLowerCase().includes(wanted),
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy) return
      onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onClose])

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
      mine.filter((duck) => chosen.has(duck.id)).map((duck) => duck.id),
    )
    setBusy(false)
    if (failure !== undefined) setError(failure)
  }

  return (
    <View
      position="fixed"
      top={0}
      right={0}
      bottom={0}
      left={0}
      zIndex={60}
      alignItems="center"
      justifyContent="center"
      backgroundColor="rgba(0,0,0,0.6)"
      onClick={() => {
        if (!busy) onClose()
      }}
    >
      <View
        role="dialog"
        aria-modal
        aria-label="create a channel"
        width={440}
        maxWidth="calc(100vw - 32px)"
        maxHeight="85vh"
        flexDirection="column"
        backgroundColor={palette.paper2}
        borderWidth={1}
        borderColor={palette.line}
        borderRadius={12}
        overflow="hidden"
        boxShadow={`0 24px 70px -20px ${palette.dockShadow}`}
        onClick={(event) => event.stopPropagation()}
      >
        <View
          flexDirection="row"
          alignItems="center"
          justifyContent="space-between"
          gap={12}
          paddingTop={16}
          paddingHorizontal={20}
          paddingBottom={0}
        >
          <Text fontFamily="sans" fontSize={16} lineHeight="22px" fontWeight="600" color={palette.ink}>
            New channel
          </Text>
          <Text
            width={24}
            height={24}
            lineHeight="24px"
            textAlign="center"
            fontFamily="sans"
            fontSize={18}
            color={{ default: palette.faint, hover: palette.ink }}
            {...pressable(() => {
              if (!busy) onClose()
            }, "close")}
          >
            ×
          </Text>
        </View>

        <View
          paddingTop={16}
          paddingHorizontal={20}
          paddingBottom={20}
          gap={18}
          overflowY="auto"
          flexShrink={1}
          minHeight={0}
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
            <View
              marginTop={8}
              height={36}
              borderRadius={8}
              backgroundColor={palette.card}
              paddingHorizontal={12}
              flexDirection="row"
              alignItems="center"
              gap={10}
            >
              <View color={palette.faint} aria-hidden>
                <svg
                  viewBox="0 0 20 20"
                  width={16}
                  height={16}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  {MAGNIFIER.map((d) => (
                    <path key={d} d={d} />
                  ))}
                </svg>
              </View>
              <TextArea
                value={search}
                onChangeText={setSearch}
                placeholder="Search ducks"
                aria-label="search ducks"
                rows={1}
                flex={1}
                fontFamily="sans"
                fontSize={14}
                lineHeight="20px"
                color={palette.ink}
                backgroundColor="transparent"
                borderWidth={0}
                padding={0}
                style={{ resize: "none", outline: "none" }}
                onKeyDown={(event: { key: string; preventDefault: () => void }) => {
                  if (event.key !== "Enter") return
                  event.preventDefault()
                }}
              />
            </View>

            <View marginTop={6}>
              {mine.length === 0 ? (
                <Text fontSize={12.5} lineHeight="18px" color={palette.faint}>
                  You have no ducks yet. Create or install one in the library.
                </Text>
              ) : shown.length === 0 ? (
                <Text fontSize={12.5} lineHeight="18px" color={palette.faint}>
                  No duck matches.
                </Text>
              ) : (
                <View role="list" aria-label="ducks to add">
                  {shown.map((duck) => {
                    const on = chosen.has(duck.id)
                    return (
                      <View
                        key={duck.id}
                        height={40}
                        flexDirection="row"
                        alignItems="center"
                        gap={10}
                        paddingHorizontal={8}
                        marginHorizontal={-8}
                        borderRadius={8}
                        backgroundColor={{ default: "transparent", hover: palette.hoverRow }}
                        {...switchable(
                          () => toggle(duck.id),
                          `add ${duck.name} to this channel`,
                          on,
                        )}
                        role="checkbox"
                      >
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
                        <Avatar name={duck.name} tint={duck.tint} size="sm" />
                        <Text
                          fontFamily="sans"
                          fontSize={14}
                          lineHeight="20px"
                          fontWeight="500"
                          color={palette.ink}
                          whiteSpace="nowrap"
                        >
                          {duck.name}
                        </Text>
                        <Text
                          flex={1}
                          minWidth={0}
                          fontSize={12.5}
                          lineHeight="18px"
                          color={palette.faint}
                          whiteSpace="nowrap"
                          overflow="hidden"
                          textOverflow="ellipsis"
                        >
                          {duck.title}
                        </Text>
                      </View>
                    )
                  })}
                </View>
              )}
            </View>
          </View>

          {error === undefined ? null : (
            <Text role="alert" fontSize={11.5} color={palette.dangerFg}>
              {error}
            </Text>
          )}
        </View>

        <View
          flexDirection="row"
          justifyContent="flex-end"
          alignItems="center"
          paddingVertical={14}
          paddingHorizontal={20}
          backgroundColor={palette.paper2}
          borderTopWidth={1}
          borderTopColor={palette.line}
        >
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
        </View>
      </View>
    </View>
  )
}

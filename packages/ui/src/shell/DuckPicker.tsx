import { type ReactNode, useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { Avatar } from "./Avatar"
import type { DuckRowItem } from "./DuckRow"
import type { pressable } from "./pressable"

/** What a row does when pressed: a button's contract, or a checkbox's where several can be chosen. */
type RowPress = Omit<ReturnType<typeof pressable>, "role"> & {
  role: "button" | "checkbox"
  "aria-checked"?: boolean
}

/** The magnifier that marks the duck search field, drawn like the rail's icons. */
const MAGNIFIER = ["M8.6 3.6a5 5 0 1 0 0 10 5 5 0 0 0 0-10", "M12.3 12.3 16.5 16.5"]

/** Your ducks as a list searched by name or title. What pressing one does is the caller's. */
export function DuckPicker({
  ducks,
  label,
  press,
  mark,
  autoFocus = false,
}: {
  ducks: readonly DuckRowItem[]
  /** What a screen reader calls the list. */
  label: string
  press: (duck: DuckRowItem) => RowPress
  /** What leads a row, before the avatar. */
  mark?: (duck: DuckRowItem) => ReactNode
  /** Puts the cursor in the search field when the list appears. */
  autoFocus?: boolean
}) {
  const [search, setSearch] = useState("")

  const wanted = search.trim().toLowerCase()
  const shown = ducks.filter(
    (duck) =>
      wanted.length === 0 ||
      duck.name.toLowerCase().includes(wanted) ||
      duck.title.toLowerCase().includes(wanted),
  )

  return (
    <View>
      <View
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
          autoFocus={autoFocus}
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
        {ducks.length === 0 ? (
          <Text fontSize={12.5} lineHeight="18px" color={palette.faint}>
            You have no ducks yet. Create or install one in the library.
          </Text>
        ) : shown.length === 0 ? (
          <Text fontSize={12.5} lineHeight="18px" color={palette.faint}>
            No duck matches.
          </Text>
        ) : (
          <View role="list" aria-label={label}>
            {shown.map((duck) => (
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
                {...press(duck)}
              >
                {mark?.(duck)}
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
            ))}
          </View>
        )}
      </View>
    </View>
  )
}

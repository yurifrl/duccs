import { useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { BrowseFiles } from "./BrowseFiles"
import { pressable, switchable } from "./pressable"
import { namesAPath, shortPath } from "./short-path"

export type FileRow = { path: string; dir: string; when: string }

export type FileSuggestion = { path: string; note?: string }

export type FilesPaneProps = {
  roomName: string
  files: FileRow[]
  /** What `files.search` matched for the query last typed. */
  suggestions: readonly FileSuggestion[]
  /** The home folder the core named, so paths read as `~/…` (§7). */
  home: string | undefined
  /** Whether the machine's file dialog is open right now (§7). */
  picking: boolean
  onSearch: (query: string) => void
  onAdd: (path: string) => void
  onRemove: (path: string) => void
  onPick: () => void
}

const KICKER = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "12.75px",
  fontWeight: "600",
  letterSpacing: 1.11,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const PILL = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 0.85,
  textTransform: "uppercase",
  color: palette.accentDark,
  backgroundColor: palette.accentSoft,
  borderWidth: 1,
  borderColor: palette.accentLineSoft,
  borderRadius: 20,
  paddingVertical: 4,
  paddingHorizontal: 8,
} as const

const WHEN = {
  fontFamily: "mono",
  fontSize: 9,
  lineHeight: "9px",
  fontWeight: "500",
  color: palette.faint,
  minWidth: 44,
  textAlign: "right",
} as const

const FILE = {
  fontFamily: "mono",
  fontSize: 12.5,
  lineHeight: "16.25px",
  fontWeight: "500",
  color: palette.ink,
} as const

const DIR = {
  display: "block",
  marginTop: 3,
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "11.4px",
  fontWeight: "500",
  letterSpacing: 0.38,
  color: palette.faint,
} as const

const HEADER = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "12.75px",
  fontWeight: "500",
  letterSpacing: 0.3,
  color: palette.faint,
} as const

/**
 * The files tab (§2, §3): the room's watch list, a switch that stops watching a
 * file, and the search that adds one through `files.search` and `watch.set`.
 */
export function FilesPane({
  roomName,
  files,
  suggestions,
  home,
  picking,
  onSearch,
  onAdd,
  onRemove,
  onPick,
}: FilesPaneProps) {
  const [query, setQuery] = useState("")
  const rows: FileRow[] = files.length
    ? files
    : [{ path: "nothing yet", dir: "./", when: "—" }]

  return (
    <View>
      <View marginTop={22} marginBottom={8}>
        <Text {...KICKER}>{`watching · ${files.length}`}</Text>
      </View>

      <View flexDirection="column" borderTopWidth={1} borderTopColor={palette.line}>
        {rows.map((file) => (
          <View
            key={`${file.path}-${file.dir}`}
            display="grid"
            gridTemplateColumns="minmax(0,1fr) auto auto auto"
            gap={16}
            alignItems="center"
            paddingVertical={11}
            paddingHorizontal={2}
            borderBottomWidth={1}
            borderBottomColor={palette.line}
          >
            <View minWidth={0} lineHeight="21.7px">
              <Text {...FILE}>{shortPath(file.path, home)}</Text>
              <Text {...DIR}>{shortPath(file.dir, home) || "./"}</Text>
            </View>
            <Text {...PILL}>{files.length ? "watching" : "idle"}</Text>
            <Text {...WHEN}>{file.when}</Text>
            {files.length === 0 ? null : (
              <View
                width={30}
                height={16}
                borderRadius={10}
                borderWidth={1}
                borderColor={palette.accentLine}
                backgroundColor={palette.accentSoft}
                {...switchable(() => onRemove(file.path), `stop watching ${file.path}`, true)}
              >
                <View
                  position="absolute"
                  top={1}
                  left={14}
                  width={12}
                  height={12}
                  borderRadius={6}
                  backgroundColor={palette.sendOn}
                  borderWidth={1}
                  borderColor={palette.line2}
                />
              </View>
            )}
          </View>
        ))}
      </View>

      <View marginTop={14}>
        <View
          flexDirection="row"
          alignItems="center"
          justifyContent="space-between"
          gap={10}
          marginBottom={6}
        >
          <Text {...HEADER} display="block">
            add a file
          </Text>
          <BrowseFiles busy={picking} onPick={onPick} />
        </View>
        <TextArea
          aria-label="file to watch"
          value={query}
          onChangeText={(next: string) => {
            setQuery(next)
            onSearch(next)
          }}
          onKeyDown={(event: { key: string; shiftKey?: boolean; preventDefault?: () => void }) => {
            if (event.key !== "Enter" || event.shiftKey === true) return
            if (!namesAPath(query)) return
            event.preventDefault?.()
            onAdd(query.trim())
            setQuery("")
          }}
          placeholder="search watched files — or type a full path, ~/… or /…"
          rows={1}
          minHeight={30}
          fontFamily="mono"
          fontSize={11.5}
          lineHeight="17px"
          paddingVertical={6}
          paddingHorizontal={9}
          backgroundColor={palette.railBg}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={7}
          color={palette.ink}
        />
        {suggestions.length === 0 ? null : (
          <View gap={2} marginTop={6}>
            {suggestions.map((match) => (
              <View
                key={match.path}
                flexDirection="row"
                alignItems="center"
                gap={12}
                paddingVertical={6}
                paddingHorizontal={8}
                borderRadius={6}
                {...pressable(() => onAdd(match.path), `watch ${match.path}`)}
              >
                <Text fontFamily="mono" fontSize={11} lineHeight="11px" color={palette.ink}>
                  {shortPath(match.path, home)}
                </Text>
                {match.note === undefined ? null : (
                  <Text marginLeft="auto" fontFamily="mono" fontSize={8.5} lineHeight="8.5px" letterSpacing={0.68} textTransform="uppercase" color={palette.accentDark}>
                    {match.note}
                  </Text>
                )}
              </View>
            ))}
          </View>
        )}
      </View>

      <Text marginTop={16} maxWidth="70ch" fontSize={12} lineHeight="19.2px" color={palette.faint}>
        Every tab in this strip is some duck's output: the Canvas Duck writes the diagram page, the
        File Watcher Duck writes this list for #{roomName}.{" "}
        <Text fontFamily="mono" fontSize={11} color={palette.accentDark}>
          /files
        </Text>{" "}
        edits it; the duck republishes.
      </Text>
    </View>
  )
}

import { Text, View } from "tamagui"

import { palette } from "../theme"
import { BrowseFiles } from "./BrowseFiles"
import { pressable, switchable } from "./pressable"
import { namesAPath, shortPath } from "./short-path"

/** One watched file: its path, and the dir · when line the row carries under it. */
export type WatchedFile = { path: string; note: string }

/** A `files.search` hit the dock offers to add (§2, §6). */
export type FileHit = { path: string; note: string }

/**
 * The watch list, docked onto the composer (§6). `/files` opens it, never as a
 * popup: every row is a path and a switch, and the field below searches the
 * repo so a file can be added. Adding queues that file's edits into the room.
 */
export function FileDock({
  roomName,
  watched,
  results,
  query,
  home,
  picking,
  onQuery,
  onAdd,
  onRemove,
  onPick,
  onClose,
}: {
  roomName: string
  watched: readonly WatchedFile[]
  results: readonly FileHit[]
  query: string
  /** The home folder the core named, so paths read as `~/…` (§7). */
  home: string | undefined
  /** Whether the machine's file dialog is open right now (§7). */
  picking: boolean
  onQuery: (value: string) => void
  onAdd: (path: string) => void
  onRemove: (path: string) => void
  onPick: () => void
  onClose: () => void
}) {
  return (
    <View
      maxHeight={540}
      backgroundColor={palette.card}
      borderWidth={1}
      borderBottomWidth={0}
      borderColor={palette.line2}
      borderTopLeftRadius={14}
      borderTopRightRadius={14}
      paddingTop={16}
      paddingHorizontal={18}
      paddingBottom={12}
      position="relative"
      zIndex={2}
      style={{ boxShadow: "0 -20px 44px -36px rgba(0,0,0,0.5)" }}
    >
      <View flexDirection="row" alignItems="flex-start" justifyContent="space-between" gap={12}>
        <View>
          <Text fontFamily="mono" fontSize={9.5} lineHeight="13px" fontWeight="600" letterSpacing={1.33} textTransform="uppercase" color={palette.faint}>
            configure
          </Text>
          <Text marginTop={4} fontFamily="sans" fontSize={22} lineHeight="24.2px" fontWeight="700" letterSpacing={-0.22} color={palette.ink}>
            files watching
          </Text>
        </View>
        <View
          {...pressable(onClose, "close the watch list")}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={5}
          backgroundColor={palette.sendOff}
          paddingVertical={5}
          paddingHorizontal={6}
        >
          <Text fontFamily="mono" fontSize={8.5} lineHeight="8.5px" fontWeight="600" letterSpacing={0.68} textTransform="uppercase" color={palette.faint}>
            esc
          </Text>
        </View>
      </View>

      <Text marginTop={9} fontSize={11.5} lineHeight="17.8px" color={palette.muted}>
        Duck reads what&apos;s watched here. <Text fontWeight="600" color={palette.slate}>/files</Text> in the
        composer opens this list; <Text fontWeight="600" color={palette.slate}>/files name.md</Text> attaches a
        file to the message. Adding a file queues its edits into #{roomName}&apos;s thread.
      </Text>

      <View marginTop={12} borderTopWidth={1} borderColor={palette.line}>
        {watched.length === 0 ? (
          <Text paddingVertical={12} paddingHorizontal={2} fontSize={11.5} lineHeight="17px" color={palette.faint}>
            nothing watched yet — add a file below and its saves land in this room
          </Text>
        ) : (
          watched.map((file) => (
            <View
              key={file.path}
              flexDirection="row"
              alignItems="center"
              gap={10}
              paddingVertical={9}
              paddingHorizontal={2}
              borderBottomWidth={1}
              borderColor={palette.line}
            >
              <View minWidth={0}>
                <Text fontFamily="mono" fontSize={11.5} lineHeight="15px" fontWeight="600" color={palette.ink} numberOfLines={1}>
                  {shortPath(file.path, home)}
                </Text>
                <Text fontFamily="mono" fontSize={9.5} lineHeight="12.3px" fontWeight="500" color={palette.muted} numberOfLines={1}>
                  {file.note}
                </Text>
              </View>
              <View
                {...switchable(() => onRemove(file.path), `stop watching ${file.path}`, true)}
                aria-checked
                marginLeft="auto"
                width={30}
                height={16}
                borderRadius={10}
                backgroundColor={palette.accent}
                borderWidth={1}
                borderColor={palette.accentDark}
                position="relative"
              >
                <View
                  position="absolute"
                  top={1}
                  left={15}
                  width={12}
                  height={12}
                  borderRadius={6}
                  backgroundColor={palette.sendOn}
                  borderWidth={1}
                  borderColor={palette.sendOn}
                />
              </View>
            </View>
          ))
        )}
      </View>

      <View marginTop={14}>
        <View flexDirection="row" alignItems="center" justifyContent="space-between" gap={10}>
          <Text
            fontFamily="mono"
            fontSize={8.5}
            lineHeight="8.5px"
            fontWeight="600"
            letterSpacing={0.94}
            textTransform="uppercase"
            color={palette.faint}
          >
            add a file
          </Text>
          <BrowseFiles busy={picking} onPick={onPick} />
        </View>
        <input
          aria-label="search the watched files, or type a full path to add"
          autoComplete="off"
          placeholder="search watched files — or type a full path, ~/… or /…"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return
            if (!namesAPath(query)) return
            event.preventDefault()
            onAdd(query.trim())
            onQuery("")
          }}
          style={{
            width: "100%",
            padding: "8px 10px",
            border: `1px solid ${palette.line2}`,
            borderRadius: 8,
            background: palette.railBg,
            font: "12px ui-sans-serif, -apple-system, \"Segoe UI\", sans-serif",
            color: palette.ink,
            outline: "none",
          }}
        />
        {results.length === 0 ? null : (
          <View marginTop={6} maxHeight={200} overflow="hidden" gap={2}>
            {results.map((hit) => (
              <View
                key={hit.path}
                {...pressable(() => onAdd(hit.path), `watch ${hit.path}`)}
                flexDirection="row"
                alignItems="center"
                gap={9}
                paddingVertical={6}
                paddingHorizontal={8}
                borderRadius={7}
              >
                <Text fontFamily="mono" fontSize={11} lineHeight="15px" fontWeight="600" color={palette.slate}>
                  {shortPath(hit.path, home)}
                </Text>
                <Text fontFamily="mono" fontSize={9.5} lineHeight="12px" fontWeight="500" color={palette.faint}>
                  {hit.note}
                </Text>
                <Text marginLeft="auto" fontFamily="mono" fontSize={8.5} lineHeight="8.5px" fontWeight="600" letterSpacing={0.68} textTransform="uppercase" color={palette.accentDark}>
                  add
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>

      <View marginTop={12} flexDirection="row" justifyContent="space-between" gap={10}>
        <Text fontFamily="mono" fontSize={9} lineHeight="13px" letterSpacing={0.36} color={palette.faint}>
          {watched.length} watched in #{roomName}
        </Text>
        <Text fontFamily="mono" fontSize={9} lineHeight="13px" letterSpacing={0.36} color={palette.faint}>
          edits are picked up automatically
        </Text>
      </View>
    </View>
  )
}

import type { FileMatch, FileReadReply } from "@duck/contracts"
import { useEffect, useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

export type FilesViewProps = {
  roomId: string
  watch: readonly string[]
  matches: readonly FileMatch[]
  file: FileReadReply | undefined
  busy: boolean
  onSearch: (query: string) => void
  onOpen: (path: string) => void
  onWrite: (path: string, text: string) => void
  onSetWatch: (paths: string[]) => void
}

const KICKER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.35px",
  fontWeight: "600",
  letterSpacing: 1.4,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const PATH = {
  fontFamily: "mono",
  fontSize: 12.5,
  lineHeight: "16.25px",
  fontWeight: "500",
  color: palette.ink,
} as const

const NOTE = {
  fontFamily: "mono",
  fontSize: 9,
  lineHeight: "13px",
  fontWeight: "500",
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
  borderRadius: 4,
  paddingVertical: 4,
  paddingHorizontal: 6,
} as const

const CHIP = {
  fontFamily: "mono",
  fontSize: 10,
  lineHeight: "10px",
  fontWeight: "600",
  letterSpacing: 0.6,
  textTransform: "uppercase",
} as const

/**
 * The files tab's editing view (§2, §7, §10): the room's watch list, the search
 * that finds a file to open, and the editor that reads it through `file.read`
 * and writes it through `file.write`. Both sides are the person's; a duck's
 * own edits reach this view through the watch list, not through this editor.
 */
export function FilesView({
  roomId,
  watch,
  matches,
  file,
  busy,
  onSearch,
  onOpen,
  onWrite,
  onSetWatch,
}: FilesViewProps) {
  const [query, setQuery] = useState("")
  const [buffer, setBuffer] = useState<{ path: string; text: string } | undefined>(undefined)
  /** The path the person last asked for; until it arrives, nothing is shown for it. */
  const [requested, setRequested] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (file === undefined) return
    setBuffer((held) => (held !== undefined && held.path === file.path ? held : { path: file.path, text: file.text }))
    setRequested((waiting) => (waiting === file.path ? undefined : waiting))
  }, [file])

  const open = (next: string) => {
    setRequested(next)
    onOpen(next)
  }

  const stale = requested !== undefined && requested !== file?.path
  const visible = stale ? undefined : file
  const text = visible === undefined ? "" : buffer !== undefined && buffer.path === visible.path ? buffer.text : visible.text
  const dirty = visible !== undefined && text !== visible.text

  return (
    <View gap={20}>
      <View>
        <Text {...KICKER}>{`watching · ${watch.length}`}</Text>
        {watch.length === 0 ? (
          <Text marginTop={7} {...NOTE}>
            nothing watched yet · search a path to open it
          </Text>
        ) : (
          <View
            marginTop={7}
            flexDirection="row"
            flexWrap="wrap"
            gap={6}
            role="list"
            aria-label={`files watched in ${roomId}`}
          >
            {watch.map((path) => (
              <View
                key={path}
                role="listitem"
                flexDirection="row"
                alignItems="center"
                gap={6}
                paddingVertical={4}
                paddingLeft={8}
                paddingRight={6}
                borderWidth={1}
                borderColor={palette.line2}
                borderRadius={6}
                backgroundColor={palette.card}
              >
                <Text
                  {...pressable(() => open(path), `open ${path}`)}
                  fontFamily="mono"
                  fontSize={11}
                  lineHeight="13px"
                  color={palette.ink}
                >
                  {path}
                </Text>
                <Text
                  {...pressable(
                    () => onSetWatch(watch.filter((watched) => watched !== path)),
                    `stop watching ${path}`,
                  )}
                  fontFamily="mono"
                  fontSize={12}
                  lineHeight="12px"
                  color={palette.faint}
                >
                  {"×"}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>

      <View display="grid" gridTemplateColumns="minmax(220px,300px) minmax(0,1fr)" gap={20} alignItems="start">
        <View>
          <Text {...KICKER}>search</Text>
          <TextArea
            aria-label="search files"
            value={query}
            onChangeText={(next: string) => {
              setQuery(next)
              onSearch(next)
            }}
            placeholder="path or fragment"
            rows={1}
            minHeight={30}
            marginTop={7}
            fontFamily="mono"
            fontSize={11.5}
            lineHeight="17px"
            paddingVertical={6}
            paddingHorizontal={9}
            backgroundColor={palette.card}
            borderWidth={1}
            borderColor={palette.line2}
            borderRadius={7}
            color={palette.ink}
            placeholderTextColor={palette.placeholder}
          />

          {matches.length === 0 ? (
            <Text marginTop={10} {...NOTE}>
              {query.trim().length === 0 ? "no search yet" : "no matches"}
            </Text>
          ) : (
            <View marginTop={8} maxHeight={340} overflow="scroll" borderTopWidth={1} borderTopColor={palette.line}>
              {matches.map((match, index) => {
                const current = match.path === (visible?.path ?? requested)
                return (
                  <View
                    key={`${match.path}:${match.line ?? 0}:${index}`}
                    {...pressable(() => open(match.path), `open ${match.path}`)}
                    paddingVertical={8}
                    paddingHorizontal={7}
                    borderBottomWidth={1}
                    borderBottomColor={palette.line}
                    backgroundColor={current ? palette.accentSoft : "transparent"}
                  >
                    <View flexDirection="row" alignItems="baseline" gap={8}>
                      <Text flex={1} minWidth={0} fontFamily="mono" fontSize={11.5} lineHeight="15px" color={palette.ink}>
                        {match.path}
                      </Text>
                      {match.line === undefined ? null : (
                        <Text fontFamily="mono" fontSize={9} lineHeight="9px" color={palette.faint}>
                          {`L${match.line}`}
                        </Text>
                      )}
                    </View>
                    {match.text === undefined ? null : (
                      <Text
                        marginTop={3}
                        fontFamily="mono"
                        fontSize={9.5}
                        lineHeight="13.3px"
                        color={palette.muted}
                        numberOfLines={2}
                      >
                        {match.text.trim()}
                      </Text>
                    )}
                  </View>
                )
              })}
            </View>
          )}
        </View>

        <View minWidth={0}>
          {visible === undefined ? (
            <View
              paddingVertical={28}
              paddingHorizontal={18}
              borderWidth={1}
              borderColor={palette.line2}
              borderRadius={8}
              backgroundColor={palette.paper2}
            >
              <Text {...KICKER}>{requested === undefined ? "no file open" : "opening"}</Text>
              <Text marginTop={7} {...NOTE}>
                {requested ?? "pick a file from the search, or open one from the watch list"}
              </Text>
            </View>
          ) : (
            <View>
              <View flexDirection="row" alignItems="center" gap={10} flexWrap="wrap">
                <View minWidth={0} flex={1}>
                  <Text {...KICKER}>editing</Text>
                  <Text marginTop={4} {...PATH}>
                    {visible.path}
                  </Text>
                </View>
                {dirty ? <Text {...PILL}>edited</Text> : null}
                {visible.truncated ? <Text {...PILL}>truncated</Text> : null}
                <View
                  {...pressable(() => {
                    if (!busy) onWrite(visible.path, text)
                  }, `write ${visible.path}`)}
                  aria-disabled={busy}
                  opacity={busy ? 0.5 : 1}
                  paddingVertical={4}
                  paddingHorizontal={8}
                  borderRadius={5}
                  backgroundColor={palette.accent}
                >
                  <Text {...CHIP} color={palette.sendOn}>
                    save
                  </Text>
                </View>
              </View>

              <TextArea
                aria-label={`edit ${visible.path}`}
                value={text}
                onChangeText={(next: string) => setBuffer({ path: visible.path, text: next })}
                disabled={busy}
                marginTop={9}
                minHeight={420}
                fontFamily="mono"
                fontSize={12.5}
                lineHeight="19px"
                paddingVertical={12}
                paddingHorizontal={13}
                backgroundColor={palette.card}
                borderWidth={1}
                borderColor={palette.line2}
                borderRadius={8}
                color={palette.ink}
                opacity={busy ? 0.6 : 1}
              />

              <Text marginTop={9} maxWidth="70ch" fontFamily="mono" fontSize={9} lineHeight="13.5px" color={palette.faint}>
                {busy ? "writing…" : "the file on disk changes only when you save"}
              </Text>
            </View>
          )}
        </View>
      </View>
    </View>
  )
}

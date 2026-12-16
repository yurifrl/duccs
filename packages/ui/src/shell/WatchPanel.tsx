import type { PathChoice, WatchEntry, WatchEntryKind } from "@duck/contracts"
import { SEARCH_DEBOUNCE_MS } from "@duck/contracts"
import { useEffect, useMemo, useRef, useState } from "react"
import { Input, Text, type TamaguiElement, View } from "tamagui"

import { palette } from "../theme"
import { BrowseFiles } from "./BrowseFiles"
import { clock } from "./clock"
import { Panel } from "./Panel"
import { pressable } from "./pressable"
import { namesAPath, shortPath } from "./short-path"
import { keyPlanOf, type TreeRow, watchRowsOf } from "./watch-tree"

/** The mark in front of a path the field offers, one per kind, so a choice reads at a glance. */
const GLYPH: Record<WatchEntryKind, string> = {
  file: "·",
  folder: "/",
  glob: "*",
}

const FOLDER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.4px",
  fontWeight: "600",
  letterSpacing: 0.4,
  color: palette.faint,
} as const

const NAME = {
  fontFamily: "mono",
  fontSize: 12.5,
  lineHeight: "16.25px",
  fontWeight: "500",
  letterSpacing: 0.1,
  color: palette.ink,
} as const

const NOTE = {
  display: "block",
  marginTop: 3,
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "11.4px",
  fontWeight: "500",
  letterSpacing: 0.38,
  color: palette.faint,
} as const

/** The count or the clock on a row's right: what the entry covers, or when its file changed (§6). */
const WHEN = {
  fontFamily: "mono",
  fontSize: 9,
  lineHeight: "9px",
  fontWeight: "500",
  color: palette.faint,
  flexShrink: 0,
} as const

export type WatchPanelProps = {
  roomName: string
  /** Every entry as the core read it: what it names, its kind, and the files it holds (§4, §6). */
  entries: readonly WatchEntry[]
  /** The home folder the core named, so paths read as `~/…` (§7). */
  home: string | undefined
  /** How far the panel sits below the window's top edge, for a page that has a strip there (§6). */
  topInset?: number
  /** Whether the machine's file dialog is open right now (§7). */
  picking: boolean
  /** The paths the disk holds for a typed prefix, asked of the watcher (§6). */
  onComplete: (prefix: string) => Promise<readonly PathChoice[]>
  onAdd: (path: string) => void
  onRemove: (path: string) => void
  onPick: () => void
  onClose: () => void
}

/** The last segment of a path, which is what an offered choice is called (§6). */
function tailOf(path: string): string {
  return path.split("/").filter((segment) => segment.length > 0).at(-1) ?? path
}

/** How many files an entry covers, in words (§6). */
function filesLabel(total: number): string {
  return total === 1 ? "1 file" : `${total} files`
}

/** The row's right-hand line: the files an entry covers, or when a file changed (§6). */
function metaOf(row: TreeRow): string {
  if (row.count !== undefined) return filesLabel(row.count)
  return row.at === undefined ? "" : clock(row.at)
}

/**
 * The files panel (§6): the channel's watch list as one tree, each entry with the files it covers
 * under it and one remove control, and below it the field that adds a path from the disk. It is
 * the only place the watch list is drawn.
 */
export function WatchPanel({
  roomName,
  entries,
  home,
  topInset,
  picking,
  onComplete,
  onAdd,
  onRemove,
  onPick,
  onClose,
}: WatchPanelProps) {
  const [typed, setTyped] = useState("")
  const [choices, setChoices] = useState<readonly PathChoice[]>([])
  /** The folders and entries drawn shut, by path; every row starts open (§6). */
  const [closed, setClosed] = useState<readonly string[]>([])
  /** The row the keyboard is on (§6); nothing until one is touched. */
  const [focused, setFocused] = useState<string | undefined>(undefined)
  /** The row under the pointer, so its remove control comes to full contrast (§6). */
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  const nodes = useRef(new Map<string, TamaguiElement | null>())

  const watched = useMemo(() => new Set(entries.map((entry) => entry.path)), [entries])
  const rows = useMemo(() => watchRowsOf(entries, closed, home), [entries, closed, home])
  /** The row keyboard focus sits on: the one last touched, or the first the tree draws (§6). */
  const focusedKey = rows.some((row) => row.key === focused) ? focused : rows[0]?.key

  // A prefix offers what the disk holds for it, never an entry the room already watches (§6, §7).
  useEffect(() => {
    if (!namesAPath(typed)) {
      setChoices([])
      return
    }
    const timer = setTimeout(() => {
      void (async () => {
        const answered = await onComplete(typed)
        setChoices(answered.filter((choice) => !watched.has(choice.path)))
      })()
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [typed, onComplete, watched])

  const add = (path: string) => {
    onAdd(path.trim())
    setTyped("")
    setChoices([])
  }

  /** Opens or shuts one row, by the path it stands for (§6). */
  const fold = (path: string) => {
    setClosed((held) =>
      held.includes(path) ? held.filter((one) => one !== path) : [...held, path],
    )
  }

  const focusOn = (key: string) => {
    setFocused(key)
    nodes.current.get(key)?.focus()
  }

  const act = (event: { key: string; preventDefault?: () => void }) => {
    const plan = keyPlanOf(rows, focusedKey, event.key)
    if (plan.focus === undefined && plan.toggle === undefined && plan.remove === undefined) return
    event.preventDefault?.()
    if (plan.focus !== undefined) focusOn(plan.focus)
    if (plan.toggle !== undefined) fold(plan.toggle)
    if (plan.remove !== undefined) {
      // The row goes away with the entry, so focus lands on the row beside it (§6).
      const at = rows.findIndex((row) => row.key === focusedKey)
      const beside = rows[at - 1]?.key ?? rows[at + 1]?.key
      if (beside !== undefined) focusOn(beside)
      onRemove(plan.remove)
    }
  }

  return (
    <Panel
      kicker={`#${roomName}`}
      title="files"
      topInset={topInset}
      closeLabel="close the files panel"
      onClose={onClose}
      footer={
        <View>
          <View
            flexDirection="row"
            alignItems="center"
            justifyContent="space-between"
            gap={10}
            marginBottom={6}
          >
            <Text {...FOLDER} display="block">
              add a path
            </Text>
            <BrowseFiles busy={picking} onPick={onPick} />
          </View>

          {choices.length === 0 ? null : (
            <View
              borderRadius={8}
              borderWidth={1}
              borderColor={palette.line2}
              backgroundColor={palette.card}
              marginBottom={6}
              overflow="hidden"
            >
              {choices.slice(0, 6).map((choice) => (
                <View
                  key={choice.path}
                  {...pressable(
                    () =>
                      choice.kind === "folder" ? setTyped(`${choice.path}/`) : add(choice.path),
                    `offer ${choice.path}`,
                  )}
                  flexDirection="row"
                  alignItems="center"
                  gap={7}
                  paddingVertical={6}
                  paddingHorizontal={9}
                >
                  <Text {...NOTE} display="inline" marginTop={0}>
                    {GLYPH[choice.kind]}
                  </Text>
                  <Text {...NAME} fontSize={11.5}>
                    {tailOf(choice.path)}
                  </Text>
                  <Text {...WHEN} minWidth={0} flex={1}>
                    {shortPath(choice.path, home)}
                  </Text>
                </View>
              ))}
            </View>
          )}

          <Input
            aria-label="path to watch"
            value={typed}
            onChangeText={setTyped}
            onKeyDown={(event: { key: string; preventDefault?: () => void }) => {
              if (event.key !== "Enter") return
              if (!namesAPath(typed)) return
              event.preventDefault?.()
              add(typed)
            }}
            placeholder="a full path, /… or ~/…"
            fontFamily="mono"
            fontSize={11.5}
            lineHeight="17px"
            paddingVertical={6}
            paddingHorizontal={9}
            backgroundColor={palette.railBg}
            borderWidth={1}
            borderColor={palette.line2}
            borderRadius={8}
            color={palette.ink}
          />
        </View>
      }
    >
      {rows.length === 0 ? (
        <Text maxWidth="34ch" fontSize={12} lineHeight="19.2px" color={palette.faint}>
          nothing watched. add a path below.
        </Text>
      ) : (
        <View
          role="tree"
          aria-label="watched files"
          flexDirection="column"
          onKeyDown={(event: { key: string; preventDefault?: () => void }) => act(event)}
        >
          {rows.map((row) => (
            <View
              key={row.key}
              ref={(element) => {
                nodes.current.set(row.key, element)
              }}
              role="treeitem"
              aria-level={row.level}
              aria-expanded={row.opens ? row.open : undefined}
              tabIndex={row.key === focusedKey ? 0 : -1}
              onFocus={() => setFocused(row.key)}
              onMouseEnter={() => setHovered(row.key)}
              onMouseLeave={() => setHovered(undefined)}
              flexDirection="row"
              alignItems="center"
              gap={8}
              paddingLeft={(row.level - 1) * 16}
              paddingRight={2}
              paddingVertical={4}
              borderRadius={5}
              backgroundColor={{
                default: "transparent",
                hover: palette.paper2,
                focus: palette.paper2,
              }}
            >
              <Text
                width={12}
                flexShrink={0}
                fontFamily="mono"
                fontSize={9}
                lineHeight="12px"
                color={palette.faint}
                aria-hidden
              >
                {row.opens ? (row.open ? "▾" : "▸") : ""}
              </Text>
              <Text {...NAME} flex={1} minWidth={0} numberOfLines={1}>
                {row.label}
              </Text>
              <Text {...WHEN} textAlign="right" minWidth={40}>
                {metaOf(row)}
              </Text>
              {row.remove === undefined ? (
                <View width={16} flexShrink={0} />
              ) : (
                <RemoveControl
                  path={row.remove.path}
                  lit={hovered === row.key || focusedKey === row.key}
                  onRemove={onRemove}
                />
              )}
            </View>
          ))}
        </View>
      )}
    </Panel>
  )
}

/** The channel header’s one files button: how many entries the room watches, and the way in (§6). */
export function FilesButton({
  count,
  open,
  onOpen,
}: {
  count: number
  /** Whether the panel is up, so the button reads as pressed while it is. */
  open: boolean
  onOpen: () => void
}) {
  return (
    <View
      {...pressable(onOpen, open ? "hide the files panel" : "show the files panel", open)}
      flexDirection="row"
      alignItems="center"
      gap={6}
      paddingVertical={4}
      paddingHorizontal={8}
      borderWidth={1}
      borderColor={open ? palette.accentLine : palette.line2}
      borderRadius={6}
      backgroundColor={open ? palette.accentSoft : palette.card}
    >
      <Text
        fontFamily="mono"
        fontSize={8.5}
        lineHeight="8.5px"
        fontWeight="600"
        letterSpacing={0.68}
        textTransform="uppercase"
        color={palette.slate}
      >
        files
      </Text>
      <Text
        fontFamily="mono"
        fontSize={10}
        lineHeight="10px"
        fontWeight="600"
        letterSpacing={0.2}
        color={palette.faint}
      >
        {count}
      </Text>
    </View>
  )
}

/**
 * The one remove control a row carries: a small × that stops watching what the row names (§6). It
 * sits at low contrast until its row is under the pointer or holds the keyboard, so the tree reads
 * as paths rather than as a column of buttons.
 */
function RemoveControl({
  path,
  lit,
  onRemove,
}: {
  path: string
  lit: boolean
  onRemove: (path: string) => void
}) {
  return (
    <Text
      {...pressable(() => onRemove(path), `stop watching ${path}`)}
      width={16}
      flexShrink={0}
      textAlign="center"
      fontFamily="mono"
      fontSize={13}
      lineHeight="14px"
      color={lit ? palette.ink : palette.faint}
      opacity={{ default: 0.55, hover: 1, focus: 1 }}
    >
      ×
    </Text>
  )
}

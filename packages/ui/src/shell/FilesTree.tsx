import type { PathChoice, WatchEntry } from "@duck/contracts"
import { SEARCH_DEBOUNCE_MS } from "@duck/contracts"
import { useEffect, useMemo, useRef, useState } from "react"
import { Input, Text, type TamaguiElement, View } from "tamagui"

import { palette } from "../theme"
import { BrowseFiles } from "./BrowseFiles"
import { clock } from "./clock"
import { FileGlyph, GLYPH_SIZE } from "./FileGlyph"
import { pressable } from "./pressable"
import { namesAPath } from "./short-path"
import { keyPlanOf, type TreeRow, watchRowsOf } from "./watch-tree"

export type FilesTreeProps = {
  /** Every entry as the core read it: what it names, its kind, and the files it holds (§4, §6). */
  entries: readonly WatchEntry[]
  /** The home folder the core named, so paths read as `~/…` (§7). */
  home: string | undefined
  /** Whether the machine's file dialog is open right now (§7). */
  picking: boolean
  /** The paths the disk holds for a typed prefix, asked of the watcher (§6). */
  onComplete: (prefix: string) => Promise<readonly PathChoice[]>
  onAdd: (path: string) => void
  onRemove: (path: string) => void
  onPick: () => void
}

/** The geometry of a row (§6), named once so the guides can be placed from the same numbers. */
const ROW_HEIGHT = 30
const ROW_PAD = 12
const INDENT = 18
const ARROW_SLOT = 16
const REMOVE_SLOT = 22

const META = {
  fontFamily: "mono",
  fontSize: 10.5,
  lineHeight: "12px",
  fontWeight: "500",
  color: palette.faint,
  flexShrink: 0,
} as const

/** How many files an entry covers, in words (§6). */
function filesLabel(total: number): string {
  return total === 1 ? "1 file" : `${total} files`
}

/** The row's right-hand note: the files an entry covers, or when a file last changed (§6). */
function metaOf(row: TreeRow): string {
  if (row.count !== undefined) return filesLabel(row.count)
  return row.at === undefined ? "" : clock(row.at)
}

/** Whether the row is something the channel watches, and so reads heavier than what it holds. */
function isWatched(row: TreeRow): boolean {
  return row.remove !== undefined
}

/**
 * The files tab (§6): the channel's watch list as one tree on a card. The folder every entry
 * shares heads the card; under it each watched file, folder or glob is a row with one remove
 * control, and the files a folder or glob covers hang beneath it. A field above the card adds a
 * path from the disk. It is the only place the watch list is drawn.
 */
export function FilesTree({
  entries,
  home,
  picking,
  onComplete,
  onAdd,
  onRemove,
  onPick,
}: FilesTreeProps) {
  const [typed, setTyped] = useState("")
  const [choices, setChoices] = useState<readonly PathChoice[]>([])
  /** The folders and entries drawn shut, by path; every row starts open (§6). */
  const [closed, setClosed] = useState<readonly string[]>([])
  /** The row the keyboard is on (§6); nothing until one is touched. */
  const [focused, setFocused] = useState<string | undefined>(undefined)
  /** The row under the pointer, which is the one that shows its remove control (§6). */
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  const nodes = useRef(new Map<string, TamaguiElement | null>())

  const watched = useMemo(() => new Set(entries.map((entry) => entry.path)), [entries])
  const rows = useMemo(() => watchRowsOf(entries, closed, home), [entries, closed, home])
  const [head, ...body] = rows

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
    const plan = keyPlanOf(body, focused, event.key)
    if (plan.focus === undefined && plan.toggle === undefined && plan.remove === undefined) return
    event.preventDefault?.()
    if (plan.focus !== undefined) focusOn(plan.focus)
    if (plan.toggle !== undefined) fold(plan.toggle)
    if (plan.remove !== undefined) {
      // The row goes away with the entry, so focus lands on the row beside it (§6).
      const at = body.findIndex((row) => row.key === focused)
      const beside = body[at - 1]?.key ?? body[at + 1]?.key
      if (beside !== undefined) focusOn(beside)
      onRemove(plan.remove)
    }
  }

  return (
    <View flexDirection="column" gap={12}>
      <View flexDirection="row" alignItems="center" gap={8} position="relative" zIndex={1}>
        <Input
          flex={1}
          minWidth={0}
          aria-label="path to watch"
          value={typed}
          onChangeText={setTyped}
          onKeyDown={(event: { key: string; preventDefault?: () => void }) => {
            if (event.key !== "Enter") return
            if (!namesAPath(typed)) return
            event.preventDefault?.()
            add(typed)
          }}
          placeholder="add a file, a folder or a glob — ~/… or /…"
          height={32}
          fontFamily="mono"
          fontSize={12}
          lineHeight="16px"
          paddingVertical={0}
          paddingHorizontal={10}
          backgroundColor={palette.paper2}
          borderWidth={1}
          borderColor={{ default: palette.line2, focus: palette.accent }}
          borderRadius={7}
          color={palette.ink}
          placeholderTextColor={palette.placeholder}
        />
        <BrowseFiles busy={picking} onPick={onPick} />

        {choices.length === 0 ? null : (
          <View
            aria-label="paths on this machine"
            position="absolute"
            top={36}
            left={0}
            right={0}
            paddingVertical={4}
            borderRadius={8}
            borderWidth={1}
            borderColor={palette.line2}
            backgroundColor={palette.paper}
            style={{ boxShadow: `0 8px 24px ${palette.dockShadow}` }}
          >
            {choices.slice(0, 8).map((choice) => (
              <View
                key={choice.path}
                {...pressable(
                  () => (choice.kind === "folder" ? setTyped(`${choice.path}/`) : add(choice.path)),
                  `offer ${choice.path}`,
                )}
                flexDirection="row"
                alignItems="center"
                gap={8}
                height={28}
                paddingHorizontal={10}
                backgroundColor={{
                  default: "transparent",
                  hover: palette.accentSoft,
                  focus: palette.accentSoft,
                }}
              >
                <FileGlyph kind={choice.kind === "folder" ? "path" : "content"} />
                <Text
                  fontFamily="mono"
                  fontSize={12}
                  lineHeight="16px"
                  color={palette.ink}
                  numberOfLines={1}
                >
                  {/* The field already holds the folder; a choice is the name under it. */}
                  {choice.path.slice(choice.path.lastIndexOf("/") + 1)}
                  {choice.kind === "folder" ? "/" : ""}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>

      <View
        borderWidth={1}
        borderColor={palette.line}
        borderRadius={8}
        backgroundColor={palette.paper2}
        overflow="hidden"
      >
        {head === undefined ? (
          <View height={72} alignItems="center" justifyContent="center">
            <Text fontFamily="mono" fontSize={11.5} lineHeight="16px" color={palette.faint}>
              nothing watched. add a path above.
            </Text>
          </View>
        ) : (
          <>
            <View
              flexDirection="row"
              alignItems="center"
              gap={8}
              height={34}
              paddingHorizontal={ROW_PAD}
              backgroundColor={palette.card}
              borderBottomWidth={1}
              borderBottomColor={palette.line}
              onMouseEnter={() => setHovered(head.key)}
              onMouseLeave={() => setHovered(undefined)}
            >
              <FileGlyph kind={head.kind === "folder" ? "folder" : "path"} />
              <Text
                flex={1}
                minWidth={0}
                numberOfLines={1}
                fontFamily="mono"
                fontSize={11.5}
                lineHeight="16px"
                fontWeight="600"
                color={palette.slate}
              >
                {head.label}
              </Text>
              <Text
                fontFamily="mono"
                fontSize={10}
                lineHeight="12px"
                fontWeight="600"
                letterSpacing={0.8}
                textTransform="uppercase"
                color={palette.faint}
                flexShrink={0}
              >
                {`${entries.length} watched`}
              </Text>
              {head.remove === undefined ? null : (
                <RemoveControl
                  path={head.remove.path}
                  shown={hovered === head.key}
                  onRemove={onRemove}
                />
              )}
            </View>

            <View
              role="tree"
              aria-label="watched files"
              flexDirection="column"
              paddingVertical={4}
              onKeyDown={(event: { key: string; preventDefault?: () => void }) => act(event)}
            >
              {body.map((row, index) => {
                // The shared folder is level 1 and heads the card, so its children sit flush.
                const depth = row.level - 2
                const lit = focused === row.key
                return (
                  <View
                    key={row.key}
                    ref={(element) => {
                      nodes.current.set(row.key, element)
                    }}
                    role="treeitem"
                    aria-level={row.level - 1}
                    aria-expanded={row.opens ? row.open : undefined}
                    tabIndex={lit || (focused === undefined && index === 0) ? 0 : -1}
                    onFocus={() => setFocused(row.key)}
                    onBlur={() => setFocused(undefined)}
                    onMouseEnter={() => setHovered(row.key)}
                    onMouseLeave={() => setHovered(undefined)}
                    onClick={row.opens ? () => fold(row.path) : undefined}
                    cursor={row.opens ? "pointer" : "default"}
                    position="relative"
                    flexDirection="row"
                    alignItems="center"
                    height={ROW_HEIGHT}
                    paddingLeft={ROW_PAD + depth * INDENT}
                    paddingRight={ROW_PAD - 4}
                    outlineWidth={0}
                    backgroundColor={
                      lit ? palette.accentSoft : { default: "transparent", hover: palette.hoverRow }
                    }
                    style={{ boxShadow: lit ? `inset 2px 0 0 ${palette.accent}` : "none" }}
                  >
                    {/* One guide per ancestor, through the centre of that ancestor's arrow, so the
                        lines of consecutive rows join into one (§6). */}
                    {Array.from({ length: depth }, (_, level) => (
                      <View
                        key={level}
                        aria-hidden
                        position="absolute"
                        top={0}
                        bottom={0}
                        left={ROW_PAD + level * INDENT + ARROW_SLOT / 2}
                        width={1}
                        backgroundColor={palette.line2}
                      />
                    ))}
                    <Text
                      width={ARROW_SLOT}
                      flexShrink={0}
                      textAlign="center"
                      fontFamily="mono"
                      fontSize={9}
                      lineHeight="12px"
                      color={palette.faint}
                      aria-hidden
                    >
                      {row.opens ? (row.open ? "▾" : "▸") : ""}
                    </Text>
                    {row.kind === "more" ? (
                      <View width={GLYPH_SIZE} flexShrink={0} />
                    ) : (
                      <FileGlyph kind={row.kind} />
                    )}
                    <Text
                      flex={1}
                      minWidth={0}
                      marginLeft={8}
                      numberOfLines={1}
                      fontFamily="mono"
                      fontSize={row.kind === "more" ? 11 : 12.5}
                      lineHeight="16px"
                      fontWeight={isWatched(row) ? "600" : row.kind === "path" ? "500" : "400"}
                      color={
                        isWatched(row)
                          ? palette.ink
                          : row.kind === "more"
                            ? palette.faint
                            : palette.muted
                      }
                    >
                      {row.label}
                    </Text>
                    <Text {...META} marginLeft={12}>
                      {metaOf(row)}
                    </Text>
                    {row.remove === undefined ? (
                      <View width={REMOVE_SLOT} flexShrink={0} />
                    ) : (
                      <RemoveControl
                        path={row.remove.path}
                        shown={hovered === row.key || lit}
                        onRemove={onRemove}
                      />
                    )}
                  </View>
                )
              })}
            </View>
          </>
        )}
      </View>
    </View>
  )
}

/**
 * The one remove control an entry carries: a × that stops watching what the row names (§6). It is
 * hidden until its row is under the pointer or holds the keyboard, so the tree reads as paths and
 * not as a column of buttons, and it turns to the danger colour under the pointer itself.
 */
function RemoveControl({
  path,
  shown,
  onRemove,
}: {
  path: string
  shown: boolean
  onRemove: (path: string) => void
}) {
  const press = pressable(() => onRemove(path), `stop watching ${path}`)
  return (
    <Text
      {...press}
      // Pressing × removes the entry; it must not also fold the row it sits on.
      onClick={(event: { stopPropagation: () => void }) => {
        event.stopPropagation()
        press.onClick()
      }}
      tabIndex={-1}
      width={REMOVE_SLOT}
      flexShrink={0}
      textAlign="center"
      fontFamily="mono"
      fontSize={14}
      lineHeight="16px"
      color={{ default: palette.faint, hover: palette.dangerFg }}
      opacity={shown ? 1 : 0}
    >
      ×
    </Text>
  )
}

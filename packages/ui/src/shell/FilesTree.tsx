import type { WatchEntry } from "@duck/contracts"
import { type ReactNode, useRef, useState } from "react"
import { Text, type TamaguiElement, View } from "tamagui"

import { palette } from "../theme"
import { clock } from "./clock"
import { FileGlyph, GLYPH_SIZE } from "./FileGlyph"
import { pressable } from "./pressable"
import { keyPlanOf, type TreeRow, watchRowsOf } from "./watch-tree"

export type FilesTreeProps = {
  entries: readonly WatchEntry[]
  home: string | undefined
  onRemove: (path: string) => void
  onOpen?: (path: string) => void
  selected?: string
}

/** The geometry of a row (§6), named once so the guides can be placed from the same numbers. */
const ROW_HEIGHT = 32
const canOpen = (row: TreeRow) => !row.missing && !row.remove?.paused && (row.kind === "file" || row.kind === "content")
const ROW_PAD = 8
const INDENT = 12
const ARROW_SLOT = 16
const REMOVE_SLOT = 22

const META = {
  fontFamily: "sans",
  fontSize: 11,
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
  if (row.remove?.paused) return "Paused"
  if (row.excluded) return row.missing ? "Excluded · missing" : "Excluded"
  if (row.missing) return "Missing"
  if (row.count !== undefined) return filesLabel(row.count)
  return row.at === undefined ? "" : clock(row.at)
}

/** Whether the row is something the channel watches, and so reads heavier than what it holds. */
function isWatched(row: TreeRow): boolean {
  return row.kind === "file" || row.remove !== undefined
}

/** Watches from channels that predate workspaces can still be opened or removed. */
export function FilesTree({ entries, home, onRemove, onOpen, selected }: FilesTreeProps) {
  const [closed, setClosed] = useState<readonly string[]>([])
  const [hovered, setHovered] = useState<string>()
  const [head, ...body] = watchRowsOf(entries, closed, home)
  const fold = (path: string) => {
    setClosed((held) =>
      held.includes(path) ? held.filter((one) => one !== path) : [...held, path],
    )
  }
  if (!head) return <Text fontFamily="sans" color={palette.faint}>No watched files</Text>
  return (
    <View>
      <View
        flexDirection="row"
        alignItems="center"
        gap={8}
        height={34}
        paddingHorizontal={ROW_PAD}
        marginBottom={3}
        onMouseEnter={() => setHovered(head.key)}
        onMouseLeave={() => setHovered(undefined)}
      >
        <FileGlyph kind={head.kind === "folder" ? "folder" : "path"} />
        <Text
          flex={1}
          minWidth={0}
          numberOfLines={1}
          fontFamily="sans"
          fontSize={12}
          lineHeight="16px"
          fontWeight="600"
          color={palette.slate}
        >
          {head.label}
        </Text>
        <Text
          fontFamily="sans"
          fontSize={11}
          lineHeight="16px"
          fontWeight="600"
          letterSpacing={0.15}
          textTransform="none"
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
      <FileRows rows={body} label="watched files" base={2} fold={fold} onOpen={onOpen}
        onRemove={onRemove} selected={selected} />
    </View>
  )
}

type FileRowsProps = {
  rows: readonly TreeRow[]
  label: string
  base?: number
  fold: (path: string) => void
  onOpen?: (path: string) => void
  onRemove?: (path: string) => void
  selected?: string
  actions?: (row: TreeRow) => ReactNode
  onMenu?: (row: TreeRow, x: number, y: number) => void
}

/** Disk entries and watches share focus, arrows, selection and the same row renderer. */
export function FileRows({
  rows: body, label, base = 1, fold, onOpen, onRemove, selected, actions, onMenu,
}: FileRowsProps) {
  /** The row the keyboard is on (§6); nothing until one is touched. */
  const [focused, setFocused] = useState<string | undefined>(undefined)
  /** The row under the pointer, which is the one that shows its remove control (§6). */
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  const nodes = useRef(new Map<string, TamaguiElement | null>())

  const focusOn = (key: string) => {
    setFocused(key)
    nodes.current.get(key)?.focus()
  }

  const act = (event: { key: string; preventDefault?: () => void }) => {
    const row = body.find((entry) => entry.key === focused)
    if (event.key === "Enter" && row?.opens) {
      event.preventDefault?.()
      fold(row.path)
      return
    }
    if (event.key === "Enter" && row && canOpen(row) && onOpen) {
      event.preventDefault?.()
      onOpen(row.path)
      return
    }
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
      onRemove?.(plan.remove)
    }
  }

  return (
    <View
      role="tree"
      aria-label={label}
      flexDirection="column"
      paddingVertical={4}
      onKeyDown={(event: { key: string; preventDefault?: () => void }) => act(event)}
    >
      {body.map((row, index) => {
        const depth = row.level - base
        const lit = focused === row.key || (row.kind !== "more" && row.path === selected)
        const open = canOpen(row) && onOpen ? () => onOpen(row.path) : undefined
        return (
          <View
            key={row.key}
            ref={(element) => {
              if (element) nodes.current.set(row.key, element)
              else nodes.current.delete(row.key)
            }}
            role="treeitem"
            aria-label={row.excluded ? `${row.label}, ${metaOf(row)}` : row.label}
            aria-selected={row.kind !== "more" && row.path === selected}
            onContextMenu={onMenu && row.kind !== "more" ? (event) => {
              event.preventDefault()
              onMenu(row, event.clientX, event.clientY)
            } : undefined}
            aria-level={depth + 1}
            aria-expanded={row.opens ? row.open : undefined}
            tabIndex={focused === row.key || (focused === undefined && index === 0) ? 0 : -1}
            onFocus={() => setFocused(row.key)}
            onBlur={() => setFocused(undefined)}
            onMouseEnter={() => setHovered(row.key)}
            onMouseLeave={() => setHovered(undefined)}
            onClick={row.opens ? () => fold(row.path) : open}
            cursor={row.opens || open ? "pointer" : "default"}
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
            borderRadius={6}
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
              fontFamily="sans"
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
              fontFamily="sans"
              fontSize={row.kind === "more" ? 11 : 13}
              lineHeight="16px"
              fontWeight={lit || row.level === 1 ? "600" : isWatched(row) ? "500" : "400"}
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
            <Text {...META} marginLeft={5}>
              {metaOf(row)}
            </Text>
            {actions ? actions(row) : !onRemove || !row.remove ? (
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
      fontFamily="sans"
      fontSize={14}
      lineHeight="16px"
      color={{ default: palette.faint, hover: palette.dangerFg }}
      opacity={shown ? 1 : 0}
    >
      ×
    </Text>
  )
}

import { bg, bold, fg, StyledText, type TextChunk } from "@opentui/core"
import { thinkingText } from "@duck/client/composer"
import type { CommandReplies, Room } from "@duck/contracts"
import { fit } from "./cells"
import type { Row } from "./document"
import { defaults, type TuiConfig } from "./preferences"
import { shortcuts } from "./shortcuts"

export const paper = "#f7f5ef"
const green = "#215c46"
const palette = {
  body: "#34352e", subtle: "#746f64", heading: "#393730", author: green,
  code: "#384974", link: "#255a87", warning: "#8c491c", add: green, del: "#993534",
}

export function fieldColors(mono: boolean) {
  return mono ? {} : {
    backgroundColor: paper, focusedBackgroundColor: paper,
    textColor: palette.body, focusedTextColor: palette.body, placeholderColor: palette.subtle,
  }
}

export function dimensions(width: number, height: number, config: TuiConfig = defaults) {
  const rail = config.showRooms && width >= 76 ? 25 : 0
  const context = config.showContext && width >= 112 ? 27 : 0
  const composerLines = Math.max(1, Math.min(config.composerLines, height - 12))
  return { width, height, rail, context, composerLines, columns: width - rail - context - 4, lines: height - 6 }
}
export type Size = ReturnType<typeof dimensions>

export interface InputBar {
  label: string
  action: string
  focused: boolean
  suggestions?: { items: string[]; active: number }
}

/** The native text area sits between the input label and the keyboard footer. */
export function fieldLayout(size: Size) {
  const height = size.composerLines
  const separateRule = size.height >= 12
  const reserve = height + 1 + Number(separateRule)
  return { height, reserve, separateRule, top: size.height - reserve - 2, left: 4, width: size.width - 7 }
}

export interface Frame {
  rooms: Room[]
  room?: Room
  section: string
  rows: Row[]
  top: number
  focus: number
  count: string
  pageNames: string[]
  hints: string
  notice: string
  selection?: { index: number; total: number }
  input?: InputBar
  activity?: CommandReplies["message.list"]["activity"]
  feedback?: Row
  side?: Row[]
}

/** Only the host's active room roster can produce a thinking indicator. */
export function chatFeedback({ room, activity }: Frame, names: ReadonlyMap<string, string>, inviteShortcut = shortcuts().inviteShortcut): Row | undefined {
  if (!room) return
  if (!room.duckIds.length) return { text: `No ducks in this room · ${inviteShortcut} invite a duck`, tone: "warning" }
  if (!activity?.length) return
  const roster = new Set(room.duckIds)
  const running: string[] = []
  const queued: string[] = []
  for (const { duckId, state } of activity) {
    if (!roster.delete(duckId)) continue
    const group = state === "running" ? running : queued
    group.push(names.get(duckId) ?? duckId)
  }
  const text = [thinkingText(running), queued.length && `Queued · ${queued.join(", ")}`].filter(Boolean).join("   ")
  if (text) return { text, tone: "author" }
}

/** Paint only the visible rows. Resize and keyboard handlers replace this frame atomically. */
export function screen(state: Frame, size: Size, labelOf: (room: Room) => string, mono = false) {
  const { width, height, rail, context, columns, lines } = size
  const { room, rows, top, focus, section, input } = state
  const plain = (text: string): TextChunk => ({ __isChunk: true, text, attributes: 0 })
  const ink = (text: string, tone: Row["tone"] = "body") => mono ? plain(text) : fg(palette[tone])(text)
  const heading = (text: string) => bold(ink(text, "author"))
  const muted = (text: string) => ink(text, "subtle")
  const rule = (text: string) => mono ? plain(text) : fg("#c9c4b7")(text)
  const selected = (text: string) => mono ? bold(text) : bg(green)(bold(fg(paper)(text)))
  if (width < 32 || height < 9) return new StyledText([ink(fit("Resize to 32×9 · q quit", width))])

  const chunks: TextChunk[] = []
  const active = state.rooms.findIndex(item => item.id === room?.id)
  const start = Math.max(0, active - lines + 3)
  const info = ["", "IN THIS ROOM", ...room?.duckIds.map(name => `· ${name}`) ?? [], "", "PAGES", ...state.pageNames]
  const position = state.selection
    ? state.selection.index >= 0 ? `${state.selection.index + 1} / ${state.selection.total}` : ""
    : rows.length ? `${Math.min(top + lines, rows.length)} / ${rows.length}` : ""
  const tabs = width >= 58 ? "1 Chat   2 Files   3 Pages   4 Settings" : "1 Chat 2 Files 3 Pages 4 Set"
  chunks.push(heading(width >= 40 ? "  ducc  " : " "), muted(fit(tabs, width - (width >= 40 ? 9 : 2)) + "\n"))
  const menu = input?.suggestions
  const visible = Math.min(lines, menu?.items.length ?? 0)
  const offset = Math.max(0, (menu?.active ?? 0) - visible + 1)
  chunks.push(bold(ink(fit(`  ${room ? labelOf(room) : "Inbox"}`, width - 18))), heading(fit(`▍ ${section}`, 17)), muted("\n"))
  chunks.push(rule("─".repeat(width - 1) + "\n"))
  for (let i = 0; i < lines; i++) {
    if (rail) {
      const index = start + i - 2
      const item = i >= 2 ? state.rooms[index] : undefined
      const current = item && index === active
      const label = item ? `${current ? " ›" : "  "} ${labelOf(item)}` : i === 1 ? `  ROOMS   ${state.rooms.length}` : ""
      const name = fit(label, rail - 1)
      chunks.push(current ? selected(name) : muted(name), rule("│"))
    }
    if (menu && i >= lines - visible) {
      const index = i - lines + visible + offset
      const choice = fit(`  ${menu.items[index]}`, columns + 2)
      chunks.push(index === menu.active ? selected(choice) : ink(choice, "link"))
    } else {
      const row = rows[top + i]
      const focused = row && focus === top + i
      const text = fit(row?.text ?? "", columns)
      if (focused && state.selection) chunks.push(selected(`› ${text}`))
      else {
        chunks.push(focused ? heading("› ") : ink("  "))
        const cell = ink(text, row?.tone)
        chunks.push((focused && row.action) || row?.tone === "author" || row?.tone === "heading" ? bold(cell) : cell)
      }
    }
    const thumb = rows.length > lines && i === Math.round(top * (lines - 1) / (rows.length - lines))
    chunks.push(thumb ? heading("┃") : muted(" "))
    if (state.side && context) {
      const item = state.side[i]
      chunks.push(rule("│"), ink(fit(`  ${item?.text ?? ""}`, context - 1), item?.tone))
    } else if (context) {
      const label = fit(`  ${info[i] ?? ""}`, context - 1)
      chunks.push(rule("│"), i === 1 || i === (room?.duckIds.length ?? 0) + 3 ? heading(label) : muted(label))
    }
    chunks.push(ink("\n"))
  }
  if (state.feedback) {
    const { text, tone } = state.feedback
    chunks.push(bold(ink(fit(`  ${text}`, width - 1), tone)), ink("\n"))
  }
  if (input) {
    const field = fieldLayout(size)
    const edge = input.focused ? heading : muted
    chunks.push(edge("╭─ " + fit(input.label, width - input.action.length - 7)), selected(` ${input.action} `), edge("╮\n"))
    for (let i = 0; i < field.height; i++) {
      chunks.push(edge(i ? "│   " : "│ > "), ink(" ".repeat(width - 6)), edge("│\n"))
    }
    chunks.push(edge("╰" + "─".repeat(width - 3) + "╯\n"))
  }
  if (!input || fieldLayout(size).separateRule) chunks.push(rule("─".repeat(width - 1) + "\n"))
  const status = state.notice || state.count
  chunks.push(ink(fit(`  ${status}`, width - position.length - 3), state.notice ? "warning" : "subtle"), muted(position + "\n"))
  const quit = input?.focused || state.selection ? "Ctrl+C quit" : "q quit"
  // Omit whole trailing shortcuts instead of cutting through a key binding.
  const hints = state.hints.split(/  +/)
  const available = width - quit.length - 5
  while (hints.length > 1 && Bun.stringWidth(hints.join("  ")) > available) hints.pop()
  chunks.push(heading("  " + fit(hints.join("  "), available)), muted(`  ${quit}`))
  return new StyledText(chunks)
}

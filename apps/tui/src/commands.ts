import { commandChoices } from "@duck/client/commands"
import type { WorkspaceCommand } from "@duck/contracts"
import { InputRenderable, InputRenderableEvents, type CliRenderer } from "@opentui/core"
import { fit, safeText } from "./cells"
import { editingKeyBindings } from "./editing"
import { fieldColors, type Frame, type Size } from "./screen"
import { shortcuts, type Shortcuts } from "./shortcuts"

/** The two menus resolve the same live commands. Searching never writes into the draft. */
export class CommandMenu {
  private mode?: "Shortcuts" | "Command palette"
  private selected = 0
  private notice = ""
  private readonly input: InputRenderable

  constructor(
    renderer: CliRenderer,
    private readonly entries: () => WorkspaceCommand[],
    private readonly draw: () => void,
    private readonly keys: () => Shortcuts = shortcuts,
  ) {
    this.input = new InputRenderable(renderer, {
      id: "command-search", position: "absolute", top: 3, left: 10, zIndex: 2, visible: false,
      placeholder: "Search commands and rooms…", maxLength: 256,
      keyBindings: editingKeyBindings, ...fieldColors(!!process.env.NO_COLOR),
    })
    this.input.on(InputRenderableEvents.INPUT, () => {
      this.selected = 0
      this.notice = ""
      this.draw()
    })
    renderer.root.add(this.input)
  }

  get open() { return !!this.mode }

  private show(mode: "Shortcuts" | "Command palette") {
    this.mode = mode
    this.selected = 0
    this.notice = ""
    this.input.value = ""
    this.draw()
  }

  private close() {
    this.mode = undefined
    this.input.blur()
    this.input.visible = false
    this.draw()
  }

  private current() {
    const entries = this.entries()
    if (this.mode === "Command palette") return commandChoices(entries, this.input.value, this.selected)
    const palette = { shortcut: this.keys().paletteShortcut, title: "Command palette", detail: "Search commands and rooms",
      run: () => this.show("Command palette") }
    return commandChoices([palette, ...entries.filter(item => item.shortcut)], "", this.selected)
  }

  /** Return a handler only when we own the key. The native search field edits its own text. */
  action(key: string, typing: boolean): (() => void) | undefined {
    const { leader, shortcut } = this.keys()
    if (key === leader.toLowerCase()) return () => this.open ? this.close() : this.show("Shortcuts")
    if (key === "f1" || (!this.open && !typing && key === ":")) return () => this.show("Command palette")
    if (!this.open) return
    if (key === "escape") return () => this.close()
    if (key === "up" || key === "down") return () => {
      this.selected = this.current().move(key === "up" ? -1 : 1)
      this.notice = ""
      this.draw()
    }
    if (key !== "return" && this.mode === "Command palette") return
    return () => {
      const { choices, active } = this.current()
      const item = key === "return" ? choices[active] : choices.find(item => item.shortcut === shortcut(key))
      if (!item || item.disabled) {
        this.notice = item?.disabled ?? (key === "return" ? "No available command" : "Unknown shortcut · Esc cancel")
        this.draw()
        return
      }
      this.close()
      return item.run()
    }
  }

  paste(text: string) {
    if (this.mode === "Command palette") this.input.insertText(safeText(text).replaceAll("\n", " "))
  }

  frame(base: Frame, area: Size): Frame {
    const search = this.mode === "Command palette"
    this.input.visible = search && area.width >= 32 && area.height >= 9
    if (this.input.visible) {
      this.input.width = area.width - 12
      if (!this.input.focused) this.input.focus()
    }
    const { active, choices } = this.current()
    const height = Math.max(1, area.lines - 1)
    const offset = Math.max(0, Math.min(choices.length - height, active - Math.floor(height / 2)))
    const rows: Frame["rows"] = [{ text: search ? "Search" : "Press a key or choose a command", tone: "heading" }]
    const width = area.columns - 10
    for (const item of choices.slice(offset, offset + height)) {
      const detail = item.disabled ?? item.detail
      const label = width >= 43 ? `${fit(item.title, 20)}  ${detail}` : item.title
      rows.push({ text: `${fit(item.shortcut ?? "", 9)} ${label}`, tone: item.disabled ? "subtle" : "link" })
    }
    if (!choices.length) rows.push({ text: "No matches", tone: "subtle" })
    return { ...base, section: this.mode!, rows, focus: active < 0 ? -1 : active - offset + 1, top: 0,
      selection: { index: active, total: choices.length },
      count: `${choices.length} ${choices.length === 1 ? "command" : "commands"}`,
      hints: "Esc cancel  ↑ ↓ move  Enter choose", notice: this.notice }
  }

  dispose() { this.input.destroy() }
}

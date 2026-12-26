import type { WorkspaceCommand, WorkspaceController } from "@duck/contracts"
import {
  type Ref, useEffect, useId, useImperativeHandle, useLayoutEffect, useReducer, useRef, useState,
} from "react"

export interface PaletteProps {
  searchItems?: readonly { name: string; kind: string; open: () => void }[]
  onSearch?: (open: boolean) => void
  commands?: readonly Pick<WorkspaceController, "commands" | "subscribe">[]
  openCommands?: Ref<() => void>
}

function shortcut(event: KeyboardEvent) {
  const key = event.key === " " ? "Space" : event.key.length === 1 ? event.key.toUpperCase() : event.key
  return [event.ctrlKey && "Ctrl", event.metaKey && "Meta", event.altKey && "Alt", event.shiftKey && "Shift", key]
    .filter(Boolean).join("+")
}

const empty: NonNullable<PaletteProps["commands"]> = []

/** Use the same command state for the keyboard and the open picker. Text inputs own their keys. */
export function CommandPalette({ searchItems = [], commands = empty, openCommands, onSearch }: PaletteProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [open, setOpen] = useState(false)
  const [term, setTerm] = useState("")
  const [selected, select] = useState(0)
  const [, refresh] = useReducer((n) => n + 1, 0)
  const entries = () => commands.flatMap((source) => source.commands?.() ?? [])
  function show() {
    if (!dialog.current || dialog.current.open) return
    setTerm("")
    select(0)
    dialog.current.showModal()
    input.current?.focus()
    setOpen(true)
    onSearch?.(true)
  }
  useImperativeHandle(openCommands, () => show)
  useEffect(() => {
    if (!open) return
    const stops = commands.map((source) => source.subscribe?.(refresh))
    return () => { for (const stop of stops) stop?.() }
  }, [open, commands])

  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.getModifierState("AltGraph")) return
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !/^F\d+$/.test(event.key)) return
      if (document.querySelector("dialog[open], [aria-modal=true]")) return
      const keys = shortcut(event)
      if (["Ctrl+K", "Meta+K", "Ctrl+Shift+P", "Meta+Shift+P", "F1"].includes(keys)) {
        event.preventDefault()
        if (!event.repeat) show()
        return
      }
      const target = event.target
      if (target instanceof Element) {
        if (target.closest("input, textarea, select")) return
        if (target.closest("[role=textbox], [contenteditable]:not([contenteditable=false])") &&
          !target.closest("[data-editor-keys]")) return
      }
      const action = entries().find((item) => item.shortcut === keys)
      if (!action) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat && !action.disabled) action.run()
    }
    window.addEventListener("keydown", handle, true)
    return () => window.removeEventListener("keydown", handle, true)
  }, [commands, onSearch])

  const query = term.trim().toLowerCase()
  const choices: WorkspaceCommand[] = open ? [
    ...entries(),
    ...searchItems.map(({ name, kind, open }) => ({ title: name, detail: kind, run: open })),
  ].filter((item) => (item.title + " " + item.detail).toLowerCase().includes(query)) : []
  const active = choices[selected] && !choices[selected]?.disabled ? selected : choices.findIndex((item) => !item.disabled)
  useLayoutEffect(() => {
    if (open && active >= 0) document.getElementById(id + "-" + active)?.scrollIntoView({ block: "nearest" })
  }, [id, active, open, term])

  function move(by: number) {
    for (let distance = 1; distance <= choices.length; distance++) {
      const next = (active + by * distance + choices.length) % choices.length
      if (!choices[next]?.disabled) return select(next)
    }
  }
  function choose(item?: WorkspaceCommand) {
    if (!item || item.disabled) return
    dialog.current?.close()
    item.run()
  }
  return (
    <>
      <button type="button" aria-label="Find files, pages and commands" className="quick-search" onClick={show}
        title="Command palette · Ctrl+K or ⌘K" aria-haspopup="dialog">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
          <circle cx="6.5" cy="6.5" r="4.8" />
          <path d="m10 10 4 4" />
        </svg>
        <span>Find files, pages and commands</span>
        <kbd>{/Mac/.test(globalThis.navigator?.platform ?? "") ? "⌘ K" : "Ctrl K"}</kbd>
      </button>
      <dialog ref={dialog} aria-label="Command palette" className="command-palette"
        onClose={() => { setOpen(false); onSearch?.(false) }}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close() }}>
        <div className="command-body">
          <div className="command-title">
            <strong>Command palette</strong>
            <button type="button" aria-label="Close command palette" onClick={() => dialog.current?.close()}>×</button>
          </div>
          <input ref={input} role="combobox" autoComplete="off" aria-label="Filter results" aria-expanded={open}
            aria-controls={id} aria-activedescendant={active >= 0 ? id + "-" + active : undefined}
            placeholder="Type a command or find a file or page…" value={term}
            onChange={(event) => { setTerm(event.target.value); select(0) }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault()
                move(event.key === "ArrowDown" ? 1 : -1)
              } else if (event.key === "Enter") {
                event.preventDefault()
                choose(choices[active])
              }
            }} />
          <div className="command-list" id={id} role="listbox" aria-label="Commands, files and pages">
            {choices.map((item, index) => (
              <div id={id + "-" + index} key={index} role="option" aria-label={item.title}
                aria-selected={index === active} aria-disabled={!!item.disabled}
                onMouseDown={(event) => event.preventDefault()} onClick={() => choose(item)}>
                <div><span>{item.title}</span><small>{item.disabled ?? item.detail}</small></div>
                {item.shortcut && <kbd>{item.shortcut}</kbd>}
              </div>
            ))}
            {!choices.length && <p>No matches</p>}
          </div>
          <div className="command-footer">↑ ↓ to move · Enter to choose · Esc to close</div>
        </div>
      </dialog>
    </>
  )
}

import { useEffect, useRef, useState, type ReactNode } from "react"

/** A dock can finish attaching a panel one frame after its controls update. */
export function restorePanelFocus(target: HTMLElement) {
  const previous = document.activeElement
  target.focus({ preventScroll: true })
  if (document.activeElement === target) return
  requestAnimationFrame(() => {
    const current = document.activeElement
    if (target.isConnected && (current === previous || current === document.body)) {
      target.focus({ preventScroll: true })
    }
  })
}

/** The same panel affordance is used for navigation, the file tree, and the conversation. */
export function PanelToggle({
  label,
  side = "left",
  controls,
  expanded,
  onClick,
}: {
  label: string
  side?: "left" | "right" | "bottom" | "center"
  controls?: string
  expanded?: boolean
  onClick: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const previous = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(expanded)
  useEffect(() => {
    if (!controls) return
    const remember = (event: FocusEvent) => {
      const field = event.target
      if (!(field instanceof HTMLElement)) return
      if (document.getElementById(controls)?.contains(field)) previous.current = field
      else if (expanded && field !== button.current) previous.current = null
    }
    const target = previous.current
    if (wasOpen.current !== expanded && target) {
      const current = document.activeElement
      if (expanded && current === button.current) restorePanelFocus(target)
      if (!expanded && (current === target || current === document.body)) button.current?.focus({ preventScroll: true })
    }
    wasOpen.current = expanded
    document.addEventListener("focusin", remember)
    return () => document.removeEventListener("focusin", remember)
  }, [controls, expanded])
  return (
    <button
      ref={button}
      type="button"
      className="panel-toggle"
      aria-controls={controls}
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      onClick={onClick}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
        style={side === "bottom" ? { transform: "rotate(90deg)" } : undefined}
      >
        <rect x="1.75" y="2.75" width="16.5" height="14.5" rx="3" />
        <path d={side === "left" ? "M7.5 3v14" : "M12.5 3v14"} />
        {expanded && (
          <rect
            x={side === "left" ? 3 : 14}
            y="4"
            width="3"
            height="12"
            rx="1"
            stroke="none"
            fill="currentColor"
          />
        )}
      </svg>
    </button>
  )
}

/** One channel heading, with actions from the shell and results supplied by the room. */
export function RoomHeader({
  name,
  project = "Duccs",
  navigation,
  children,
  searchItems = [],
  onSearch,
}: {
  name: string
  project?: string
  navigation?: ReactNode
  children?: ReactNode
  searchItems?: { name: string; kind: string; open: () => void }[]
  onSearch?: (open: boolean) => void
}) {
  const search = useRef<HTMLDialogElement>(null)
  const [term, setTerm] = useState("")
  useEffect(() => {
    function find(event: KeyboardEvent) {
      if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        search.current?.showModal()
      }
    }
    window.addEventListener("keydown", find)
    return () => window.removeEventListener("keydown", find)
  }, [])
  return (
    <header className="room-header">
      <div className="room-title">
        {navigation}
        <div className="home" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="32" height="32">
            <path fill="#fff" d="M6 16q4 1 7-1a8 8 0 1 1 12 2c3 13-18 15-21 2l-1-5z" />
            <circle cx="21" cy="10" r="1.6" fill="#303338" />
            <path fill="#ffc269" d="m25 11 6 2-6 2z" />
            <path d="M9 20q6 6 11 0" stroke="#bbc4ff" strokeWidth="2" fill="none" />
          </svg>
        </div>
        <b>{project}</b>
        <span className="channel-name" role="heading" aria-level={1}>
          # {name}
        </span>
      </div>
      <button
        aria-label="Find files and pages"
        className="quick-search"
        onClick={() => search.current?.showModal()}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor">
          <circle cx="6.5" cy="6.5" r="4.8" />
          <path d="m10 10 4 4" />
        </svg>
        <span>Find files and pages</span>
        <kbd>⌘ K</kbd>
      </button>
      <div className="room-tools">{children}</div>
      <dialog
        ref={search}
        aria-label="Find files and pages"
        onToggle={(event) => onSearch?.(event.currentTarget.open)}
        onClose={() => setTerm("")}
      >
        <button className="search-close" onClick={() => search.current?.close()}>
          Close
        </button>
        <input
          autoFocus
          placeholder="Find files and pages"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        {searchItems
          .filter((item) => item.name.toLowerCase().includes(term.toLowerCase()))
          .map((item, index) => (
            <button
              key={index}
              onClick={() => {
                search.current?.close()
                item.open()
              }}
            >
              <small>{item.kind}</small> {item.name}
            </button>
          ))}
      </dialog>
    </header>
  )
}

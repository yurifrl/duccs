import { useEffect, useRef, type ReactNode } from "react"
import { CommandPalette, type PaletteProps } from "./CommandPalette"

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

/** The app's header on every screen: its controls, the name of the screen, search, and the tools of what is open. */
export function AppHeader({
  title,
  project = "Duccs",
  navigation,
  children,
  ...palette
}: PaletteProps & {
  /** The name of the screen, drawn as given: a channel's label or a section's title. */
  title: string
  project?: string
  navigation?: ReactNode
  children?: ReactNode
}) {
  return (
    // A desktop shell may drag the window by this element; the page itself does nothing with it.
    <header className="app-header" data-window-titlebar>
      <div className="app-title">
        {navigation}
        <div className="home" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="32" height="32">
            <path fill="#ffd43b" d="M6 16q4 1 7-1a8 8 0 1 1 12 2c3 13-18 15-21 2l-1-5z" />
            <circle cx="21" cy="10" r="1.6" fill="#303338" />
            <path fill="#ff8a1f" d="m25 11 6 2-6 2z" />
            <path d="M9 20q6 6 11 0" stroke="#f0a800" strokeWidth="2" fill="none" />
          </svg>
        </div>
        <b>{project}</b>
        <span className="screen-name" role="heading" aria-level={1}>
          {title}
        </span>
      </div>
      <CommandPalette {...palette} />
      <div className="app-tools">{children}</div>
    </header>
  )
}

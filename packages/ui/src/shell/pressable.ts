/**
 * A pressable region that behaves like a button: pointer, Enter and Space all
 * activate it, and it reports its state to the accessibility tree. Tamagui's
 * `View` renders a div, so the keyboard contract is added once, here.
 */
export function pressable(activate: () => void, label: string, pressed?: boolean) {
  return {
    role: "button" as const,
    tabIndex: 0,
    "aria-label": label,
    ...(pressed === undefined ? {} : { "aria-pressed": pressed }),
    cursor: "pointer",
    onClick: activate,
    onKeyDown: (event: { key: string; preventDefault: () => void }) => {
      if (event.key !== "Enter" && event.key !== " ") return
      event.preventDefault()
      activate()
    },
  }
}

/**
 * The same contract for a control that is on or off: a switch, not a button.
 * It reports `aria-checked` and keeps Enter and Space working.
 */
export function switchable(activate: () => void, label: string, checked: boolean) {
  return {
    ...pressable(activate, label),
    role: "switch" as const,
    "aria-checked": checked,
  }
}

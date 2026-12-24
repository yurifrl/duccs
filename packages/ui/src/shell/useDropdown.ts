import { useEffect, useRef, useState } from "react"
import type { TamaguiElement } from "tamagui"

/**
 * A dropdown's open state: Escape and a press outside its root close it. The one home of that
 * rule, for every chip in a message that opens something under itself.
 */
export function useDropdown<T extends TamaguiElement | HTMLElement = TamaguiElement>() {
  const [open, setOpen] = useState(false)
  const root = useRef<T | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopPropagation()
      setOpen(false)
    }
    const onPointerDown = (event: MouseEvent) => {
      const node = root.current as HTMLElement | null
      if (node === null || !(event.target instanceof Node)) return
      if (!node.contains(event.target)) setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onPointerDown)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onPointerDown)
    }
  }, [open])

  return { open, setOpen, root }
}

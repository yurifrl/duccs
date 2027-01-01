import { useState } from "react"

/** Kept on this device: how much room the menu takes is about this screen, not about a project. */
const STORE = "duck.sideMenu"

/**
 * Whether the person folded the side menu or opened it, one choice for the whole app.
 * `undefined` until they choose, which leaves each screen free to suggest.
 */
export function useSideMenuFold() {
  const [folded, setFolded] = useState<boolean | undefined>(() => {
    try {
      const stored = globalThis.localStorage?.getItem(STORE)
      return stored === "folded" ? true : stored === "open" ? false : undefined
    } catch {
      return undefined
    }
  })
  const choose = (next: boolean) => {
    setFolded(next)
    try {
      globalThis.localStorage?.setItem(STORE, next ? "folded" : "open")
    } catch {
      // A device that refuses storage still keeps the choice until the page closes.
    }
  }
  return [folded, choose] as const
}

import { useState } from "react"

/** Kept on this device: showing a tool is about this screen, not the project. */
const STORE = "duck.debugButton"

/**
 * Whether the debug button shows. Development always shows it. A built release hides it until the
 * person turns it on in Settings, and only there is `setting` offered.
 */
export function useDebugButton() {
  const built = import.meta.env.PROD === true
  const [on, setOn] = useState(() => {
    try {
      return globalThis.localStorage?.getItem(STORE) === "on"
    } catch {
      return false
    }
  })
  const onChange = (next: boolean) => {
    setOn(next)
    try {
      if (next) globalThis.localStorage?.setItem(STORE, "on")
      else globalThis.localStorage?.removeItem(STORE)
    } catch {
      // A device that refuses storage still keeps the choice until the page closes.
    }
  }
  return { visible: !built || on, setting: built ? { on, onChange } : undefined }
}

import { useSyncExternalStore } from "react"

function subscribe(changed: () => void): () => void {
  document.addEventListener("visibilitychange", changed)
  return () => document.removeEventListener("visibilitychange", changed)
}

/** Whether the person can see this window: false while it is minimized or behind another browser tab. */
export function useWindowVisible(): boolean {
  return useSyncExternalStore(subscribe, () => document.visibilityState === "visible")
}

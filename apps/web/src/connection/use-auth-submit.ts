import { useEffect, useRef, useState } from "react"

/** Never submit twice, render server error bodies or act on a reply after this form unmounts. */
export function useAuthSubmit(unavailable: string, notice?: string) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(notice)
  const pending = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => pending.current?.abort(), [])

  const post = async (request: (signal: AbortSignal) => Promise<number>) => {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError(undefined)
    try {
      const status = await request(controller.signal)
      if (!controller.signal.aborted) return status
    } catch {
      if (!controller.signal.aborted) setError(unavailable)
    } finally {
      pending.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return { busy, error, setError, post }
}

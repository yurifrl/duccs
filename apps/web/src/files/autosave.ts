import { debounce, type Debounced } from "@duck/ui"

/** A pending edit belongs to its original channel and file even when another tab takes focus. */
export function bufferSaves() {
  const scheduled = new Map<string, Debounced<void>>()
  const writing = new Map<string, Promise<boolean>>()

  function cancel(key: string) {
    scheduled.get(key)?.cancel()
    scheduled.delete(key)
  }

  function flush(key: string, save: () => Promise<boolean>) {
    cancel(key)
    const active = writing.get(key)
    if (active) return active
    const attempt = save().finally(() => writing.delete(key))
    writing.set(key, attempt)
    return attempt
  }

  function schedule(key: string, save: () => Promise<boolean>) {
    cancel(key)
    const later = debounce<void>(400, () => void flush(key, save))
    scheduled.set(key, later)
    later()
  }

  function clear() {
    for (const key of scheduled.keys()) cancel(key)
  }

  return { cancel, clear, flush, schedule }
}

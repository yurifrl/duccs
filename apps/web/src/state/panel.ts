/** Which panel the channel's right column shows while it holds one (§6). */
export type RightSlot = "thread" | "files" | "roster"

/**
 * The channel's right column holds one panel at a time: a thread while one is open, the files
 * panel next, and the roster when neither is. A thread wins because a reply is the act in hand;
 * the roster is the resting state, so everything else falls back to it. Whether there is a column
 * at all is the caller's to decide — a page outside a channel has none.
 */
export function rightSlotOf(thread: boolean, files: boolean): RightSlot {
  if (thread) return "thread"
  if (files) return "files"
  return "roster"
}

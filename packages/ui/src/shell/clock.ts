/**
 * A moment as the shell prints one: hours and minutes, no date. The log, the thread and the
 * files panel all read a time from here, so a card and the reply under it cannot disagree (§6).
 */
export function clock(at: number): string {
  const date = new Date(at)
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
}

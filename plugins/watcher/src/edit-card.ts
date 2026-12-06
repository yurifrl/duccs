import type { CatalogBlock, ChangeRecord } from "@duck/contracts"

/**
 * The edit card of §4 step 5: a `data-edit` block drawn from the change record.
 * The record keeps the unified patch, so a replayed record draws the same card
 * it drew when the save happened (§8).
 */

/** The block the card is, and one row of it, both named from the catalog. */
export type EditBlock = Extract<CatalogBlock, { type: "data-edit" }>
export type DiffHunk = EditBlock["data"]["hunks"][number]

/**
 * The hunks of a unified patch, with each `@@` header kept as a row of its own.
 * The header is copied verbatim, so a new file reads `@@ -0,0 +1,2 @@` — the
 * line the patch itself wrote — rather than whatever a parser re-derives.
 */
export function hunksFromPatch(patch: string): DiffHunk[] {
  const hunks: DiffHunk[] = []
  let inHunk = false
  for (const line of patch.split("\n")) {
    if (line.startsWith("@@")) {
      inHunk = true
      hunks.push({ kind: "hunk", text: line })
      continue
    }
    if (!inHunk) continue
    const marker = line.charAt(0)
    if (marker === "+") hunks.push({ kind: "add", text: line.slice(1) })
    else if (marker === "-") hunks.push({ kind: "del", text: line.slice(1) })
    else if (marker === " ") hunks.push({ kind: "ctx", text: line.slice(1) })
  }
  return hunks
}

/** `+3 −1` from the hunks, the way a change record's stat reads. */
export function statOfHunks(hunks: readonly DiffHunk[]): string {
  let added = 0
  let removed = 0
  for (const hunk of hunks) {
    if (hunk.kind === "add") added += 1
    else if (hunk.kind === "del") removed += 1
  }
  const parts: string[] = []
  if (added > 0) parts.push(`+${added}`)
  if (removed > 0) parts.push(`−${removed}`)
  return parts.join(" ")
}

/** The card: the file, its stat, and the one line that says why it is here. */
export function editBlock(change: ChangeRecord, note?: string): EditBlock {
  const hunks = change.diff ? hunksFromPatch(change.diff) : []
  return {
    type: "data-edit",
    data: {
      file: change.path,
      stat: statOfHunks(hunks),
      title: titleOf(change),
      blurb: note ?? blurbOf(change),
      hunks,
    },
  }
}

/** What the card is called: a save, a deletion, or a first look at a file. */
function titleOf(change: ChangeRecord): string {
  if (change.deleted) return "Deleted"
  if (change.tooLarge) return "Changed"
  if (wholeFile(change.diff)) return "New file"
  return "Edited"
}

/** The one line of why: the file, and what this build could and could not draw. */
function blurbOf(change: ChangeRecord): string {
  if (change.deleted) return `${change.path} was deleted.`
  if (change.tooLarge) return `${change.path} is larger than 1 MB, so its card carries no diff.`
  if (!change.diff) return `${change.path} is not text; the card carries its name only.`
  if (wholeFile(change.diff)) return `${change.path} had no baseline, so the card carries all of it.`
  return `${change.path} changed; the hunks are what moved.`
}

/** Whether a patch adds a whole file, which is what a first sight of one looks like. */
function wholeFile(patch: string | undefined): boolean {
  return patch !== undefined && patch.includes("@@ -0,0 ")
}

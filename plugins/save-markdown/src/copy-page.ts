import { cpSync, existsSync } from "node:fs"
import { basename, dirname, join } from "node:path"

import type { Surface } from "@duck/contracts"

import { PAGE_ENTRY } from "./markdown"

/**
 * Copies the page a surface version published beside the note (§10): a save of a
 * page leaves the note and the page it shows in one folder, so the note's link
 * works offline and the page keeps the file names it was published with.
 *
 * Returns the link the note uses, relative to the note's own folder. A renderer
 * that publishes no folder, or a version the page server never wrote, answers
 * undefined and the note says so instead of linking to nothing.
 */
export function copyPage(
  surface: Surface,
  pub: string,
  note: string,
): string | undefined {
  const version = join(pub, surface.id, `v${surface.version}`)
  if (!existsSync(version)) return undefined
  const folder = basename(note, ".md")
  cpSync(version, join(dirname(note), folder), { recursive: true })
  return `${folder}/${PAGE_ENTRY}`
}

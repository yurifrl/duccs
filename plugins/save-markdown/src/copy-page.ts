import { cpSync, lstatSync, mkdirSync, readdirSync } from "node:fs"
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
 * undefined and the note says so instead of linking to nothing. A false result
 * means another file, directory or link already owns the sibling name.
 */
export function copyPage(
  surface: Surface,
  pub: string,
  note: string,
): string | false | undefined {
  const source = join(pub, surface.id)
  if (basename(source) !== surface.id || !lstatSync(source, { throwIfNoEntry: false })?.isDirectory()) return undefined
  const version = join(source, `v${surface.version}`)
  if (!lstatSync(version, { throwIfNoEntry: false })?.isDirectory()) return undefined
  // Reject links and special files before creating even the first asset.
  const entries = readdirSync(version, { recursive: true, withFileTypes: true })
  if (entries.some(entry => !entry.isDirectory() && !entry.isFile())) {
    throw new Error("Only regular page files can be exported.")
  }
  const folder = basename(note, ".md")
  const destination = join(dirname(note), folder)
  try {
    mkdirSync(destination)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false
    throw error
  }
  // The destination itself is already reserved. Each child must also be new.
  for (const name of readdirSync(version)) {
    cpSync(join(version, name), join(destination, name), {
      recursive: true, force: false, errorOnExist: true, dereference: false,
    })
  }
  return `${folder}/${PAGE_ENTRY}`
}

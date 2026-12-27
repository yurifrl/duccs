import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import {
  type CoreServices,
  type PluginRegistrations,
  type ProjectPaths,
  requireLocalPaths,
  type SaveEntry,
  type SaveTarget,
} from "@duck/contracts"

import { copyPage } from "./copy-page"
import { frontMatter, renderParts, renderSurface, slug } from "./markdown"
import { saveFolder } from "./paths"

/** The target's id, and the key its folder is set under in the settings (§10, §11). */
export const MARKDOWN_TARGET = "markdown"

export interface MarkdownTargetOptions {
  /** The core's data folder layout: the settings file, and where a page copy lands (§1). */
  paths: Pick<ProjectPaths, "settingsFile" | "pub">
  /** Where the note's date comes from, so a test can name its own day (§10). */
  now?: () => Date
}

/**
 * The bundled save target (§10): a message's parts, or a surface version, written
 * as one markdown note in the folder the settings name — front matter, the text,
 * the blocks, and any published page copied beside it.
 */
export function markdownTarget(options: MarkdownTargetOptions): SaveTarget {
  const now = options.now ?? (() => new Date())
  return {
    id: MARKDOWN_TARGET,
    name: "Markdown notes",
    async save(entry) {
      const folder = saveFolder(options.paths, MARKDOWN_TARGET)
      mkdirSync(folder, { recursive: true })
      const note = uniqueNote(folder, entry.title)

      const body =
        entry.kind === "message"
          ? renderParts(entry.parts)
          : renderSurface(
              entry.surface,
              new TextDecoder().decode(entry.body),
              copyPage(entry.surface, options.paths.pub, note),
            )

      writeFileSync(note, noteFile(entry, body, now()))
      return { path: note }
    },
  }
}

/** The module the host calls (§2): the target, and nothing else. */
export default function register(services: CoreServices): PluginRegistrations {
  return {
    saveTargets: [markdownTarget({ paths: requireLocalPaths(services) })],
  }
}

/** One save as the file it becomes: its front matter, its body, and a last line (§10). */
function noteFile(entry: SaveEntry, body: string, at: Date): string {
  const fields: (readonly [string, string])[] = [
    ["title", entry.title],
    ["saved", at.toISOString()],
    ["room", entry.room],
    ["kind", entry.kind],
  ]
  if (entry.kind === "surface") {
    fields.push(["surface", entry.surface.id], ["renderer", entry.surface.renderer])
    fields.push(["version", String(entry.surface.version)])
  }
  return `${frontMatter(fields)}${body}\n`
}

/**
 * The note's path: the title's slug, and the first free number after it, so a
 * second save of one title never writes over the first (§10).
 */
function uniqueNote(folder: string, title: string): string {
  const base = slug(title)
  for (let count = 1; ; count += 1) {
    const name = count === 1 ? `${base}.md` : `${base}-${count}.md`
    const file = join(folder, name)
    if (!existsSync(file)) return file
  }
}

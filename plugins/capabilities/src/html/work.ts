import { readdirSync, readFileSync, statSync } from "node:fs"
import { basename, resolve, sep } from "node:path"

import {
  MAX_PAGE_BYTES,
  MAX_PAGE_FILE_BYTES,
  MAX_PAGE_FILES,
  PAGE_ENTRY,
} from "@duck/contracts"

/** Refuses bytes a published page may not carry, naming the file and the limit (§6). */
export function refuseOversize(name: string, bytes: number): void {
  if (bytes <= MAX_PAGE_FILE_BYTES) return
  throw new Error(`"${name}" is ${Math.ceil(bytes / 1024)} KB; a page file may be at most 1 MB.`)
}

/** One file's text, read only after its size is allowed. */
function readText(absolute: string, name: string): string {
  refuseOversize(name, statSync(absolute).size)
  return readFileSync(absolute, "utf8")
}

/**
 * A page's bytes, from a file or a folder inside the duck's `/work` (§6). A file
 * becomes the page's `index.html`; a folder keeps its own names, keyed by their
 * path inside it. Every path is resolved and refused if it leaves the mount (§7),
 * and a folder with no entry file is refused in words the model can act on.
 */
export function readPageFiles(folder: string, inside: string): Record<string, string> {
  const root = resolve(folder)
  const target = resolve(root, inside.length === 0 ? "." : inside)
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new Error(`"${inside}" is outside /work; a page reads only the duck's own folder.`)
  }

  const targetStat = statSync(target)
  if (targetStat.isFile()) {
    return { [PAGE_ENTRY]: readText(target, inside.length === 0 ? basename(target) : inside) }
  }

  const files: Record<string, string> = {}
  const pending: { absolute: string; name: string }[] = [{ absolute: target, name: "" }]
  let bytes = 0
  while (pending.length > 0) {
    const next = pending.pop()
    if (next === undefined) break
    const stat = statSync(next.absolute)
    if (stat.isDirectory()) {
      for (const entry of readdirSync(next.absolute, { withFileTypes: true })) {
        const name = next.name.length === 0 ? entry.name : `${next.name}/${entry.name}`
        pending.push({ absolute: resolve(next.absolute, entry.name), name })
      }
      continue
    }
    if (Object.keys(files).length >= MAX_PAGE_FILES) {
      throw new Error(`The folder holds more than ${MAX_PAGE_FILES} files; a page may carry ${MAX_PAGE_FILES}.`)
    }
    const text = readText(next.absolute, next.name)
    bytes += Buffer.byteLength(text, "utf8")
    if (bytes > MAX_PAGE_BYTES) {
      throw new Error(`The folder is over ${Math.floor(MAX_PAGE_BYTES / 1024 / 1024)} MB, the most a page may carry.`)
    }
    files[next.name] = text
  }

  if (files[PAGE_ENTRY] === undefined) {
    const names = Object.keys(files).slice(0, 5).join(", ")
    throw new Error(`The folder has no ${PAGE_ENTRY} at its root; it holds ${names || "nothing"}.`)
  }
  return files
}

/** The page's own title, when the caller names none: its `<title>`, else the entry's name. */
export function titleOf(files: Readonly<Record<string, string>>): string {
  const entry = files[PAGE_ENTRY] ?? ""
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(entry)
  const title = match?.[1]?.trim() ?? ""
  return title.length > 0 ? title : "Page"
}

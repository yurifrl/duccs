import { libraryPath, type LibraryFile } from "@duck/contracts"
import { safeText } from "./cells"
import { previewRows } from "./files"
import { confirm, type Panel, type PanelRow } from "./panel"
import { request, type Client } from "./request"

/** Listing is metadata only. Read text on demand for the active channel and keep one bounded preview. */
export function libraryPanel(client: Client, roomId: string): Panel {
  const files = new Map<string, LibraryFile>()
  const linked = (file: LibraryFile) => file.roomIds.includes(roomId)
  let signal: AbortSignal
  let preview: { id: string; rows: PanelRow[] } | undefined
  let notice = ""

  async function load(active: AbortSignal) {
    signal = active
    files.clear()
    preview = undefined
    notice = ""
    const list = await request(client, "library.list", {}, active)
    for (const file of list.files) files.set(file.id, file)
  }

  async function inspect(file: LibraryFile) {
    const { id } = file
    const closing = preview?.id === id
    preview = undefined
    notice = ""
    if (closing || !linked(file) || files.get(id) !== file) return
    const { text, ...current } = await request(client, "library.read", { roomId, id }, signal)
    if (current.id !== id || !linked(current) || current.version < file.version || files.get(id) !== file) {
      throw new Error("Library file changed")
    }
    files.set(id, current)
    preview = { id, rows: previewRows(text) }
  }

  async function change(file: LibraryFile) {
    const { id, version: expectedVersion } = file
    if (files.get(id) !== file) return
    const attached = !linked(file)
    preview = undefined
    try {
      const current = await request(client, "library.link", { roomId, id, attached, expectedVersion }, signal)
      if (current.id !== id || linked(current) !== attached || current.version < expectedVersion) {
        throw new Error("Wrong link state")
      }
      files.set(id, current)
      notice = attached ? "Linked · Enter to preview" : "Unlinked · file kept in library"
    } catch {
      notice = "Link change unconfirmed · r reload"
    }
  }

  function rows(): PanelRow[] {
    const result: PanelRow[] = [{ text: files.size ? `File library · ${files.size}` : "No files in the library yet", tone: "heading" }]
    for (const file of files.values()) {
      const { id, name, version } = file
      const here = linked(file)
      const label = `${safeText(name)} · v${version} · ${id.slice(0, 8)}`
      const verb = here ? "unlink" : "link"
      result.push({ text: `${here ? preview?.id === id ? "▾" : "▸" : "·"} ${label}`, tone: here ? "author" : "subtle",
        select: here ? () => inspect(file) : undefined })
      result.push({ text: here ? "  Unlink from channel · keep file" : "  Link to this channel", tone: "link",
        edit: confirm(verb, label, () => change(file), () => { notice = "Cancelled" }) })
      if (here && preview?.id === id) result.push(...preview.rows)
    }
    return result
  }

  return {
    load, rows,
    hints: () => notice || "Enter preview or change link   r reload",
    paths: () => [...files.values()].filter(linked).map(libraryPath),
  }
}

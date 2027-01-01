import { libraryFileId, type ComposerRef } from "@duck/contracts"

export type MentionDuck = { id: string; name: string; role: string }
export type MenuItem = (Exclude<ComposerRef, { kind: "picture" }> | { kind: "cmd"; id: "files" }) & { label: string; desc: string }
export type ComposerMenu = { title: string; start: number; end: number; items: MenuItem[] }

const maxMatches = 7
const openFiles: MenuItem = { kind: "cmd", id: "files", label: "/files", desc: "open the files tab — add, remove" }

/** Name up to three ducks. For a longer list, name the first two and count the rest. */
export function thinkingText(names: readonly string[]): string {
  const [first, second, third] = names
  if (first === undefined) return ""
  if (second === undefined) return `${first} is thinking…`
  if (third === undefined) return `${first} and ${second} are thinking…`
  if (names.length === 3) return `${first}, ${second} and ${third} are thinking…`
  return `${first}, ${second} and ${names.length - 2} others are thinking…`
}

export function hasMessage(text: string, refs: readonly ComposerRef[]) {
  return text.trim().length > 0 || refs.length > 0
}

/** The attachment button and the /files command draw from the same candidate list. */
export function fileChoices(files: readonly string[], query = "", label: (path: string) => string = path => path): MenuItem[] {
  const match = query.toLowerCase()
  return files.filter(path => label(path).toLowerCase().includes(match)).slice(0, maxMatches)
    .map(id => ({ kind: "file", id, label: label(id), desc: "attach to this message" }))
}

/**
 * `opensFiles` is whether the caller has a files view for the bare `/files` command to open.
 * Offsets are string indices. A renderer maps its own cursor to and from these indices.
 */
export function composerMenu(text: string, caret: number, ducks: readonly MentionDuck[], files: readonly string[],
  fileLabel?: (path: string) => string, opensFiles = true): ComposerMenu | undefined {
  const before = text.slice(0, caret)
  const mention = /(?:^|\s)@([^\s@]*)$/.exec(before)
  if (mention) {
    const query = mention[1].toLowerCase()
    const items: MenuItem[] = ducks.filter(duck => `${duck.name} ${duck.role}`.toLowerCase().includes(query))
      .slice(0, maxMatches).map(duck => ({ kind: "duck", id: duck.id, label: duck.name, desc: duck.role }))
    const linked = files.filter(path => libraryFileId(path))
    const matching = fileChoices(linked, query, fileLabel ?? (path => path.split("/").at(-1)!))
    const title = matching.length ? "mention a duck or file" : query ? "ducks matching" : "mention a duck"
    return { title, start: caret - mention[1].length - 1, end: caret, items: [...items, ...matching] }
  }
  const command = /^\/(\w*)[ \t]*(.*)$/.exec(before)
  if (!command || !"files".startsWith(command[1].toLowerCase())) return
  const query = command[2]
  const items = fileChoices(files, query, fileLabel)
  if (!query && opensFiles) items.unshift(openFiles)
  return { title: query ? "files matching" : "pick a file", start: 0, end: caret, items }
}

/** Preserve text outside the completion range. A label is never used as a reference id. */
export function applyChoice(text: string, refs: readonly ComposerRef[], menu: ComposerMenu, item: MenuItem) {
  const insert = item.kind === "duck" ? `@${item.label} ` : ""
  const result = {
    text: text.slice(0, menu.start) + insert + text.slice(menu.end),
    caret: menu.start + insert.length,
    openFiles: item.kind === "cmd",
  }
  if (item.kind === "cmd" || refs.some(ref => ref.kind === item.kind && ref.id === item.id)) return result
  const ref: ComposerRef = { kind: item.kind, id: item.id }
  return { ...result, refs: [...refs, ref] }
}

/** Unhandled keys, including Shift+Enter, belong to the native text field. */
export function composerKey(key: string, shift: boolean, active: number, count: number) {
  if (count) {
    if (key === "ArrowDown") return { move: (active + 1) % count }
    if (key === "ArrowUp") return { move: (active + count - 1) % count }
    if (key === "Escape") return "dismiss"
  }
  if (key === "Enter" && !shift) return count ? "pick" : "send"
}

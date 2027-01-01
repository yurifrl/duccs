import {
  type ChangeRecord,
  type DuckSpec,
  MAX_DIFF_FILE_BYTES,
  MAX_WATCHED_INPUT_BYTES,
  type StoredMessageRef,
  type WakeEvent,
  type WatchList,
} from "@duck/contracts"

import { messageText } from "./parts"

/**
 * What a duck is told happened (§3, §4). One pure function, so the rule lives in
 * one place: a blind duck hears a message addressed to it, or else only that something
 * matched its routines, and a
 * duck that is not blind hears the message with the files the room watches, or
 * the save — its path, its stat, its diff and the file's text when the room still
 * remembers it.
 */

/** A file event's own material: the record the watcher grouped, and the text it kept (§4). */
export interface ChangeContext {
  change: ChangeRecord
  /** The file's current text, absent when it was too large, binary or unreadable. */
  content?: string
}

/** A file the room watches, with the text the watch kept: absent when too large, binary or unreadable (§4). */
export interface WatchedFile {
  path: string
  content?: string
}

/**
 * What a blind duck hears: that something happened, not what, where or what was said (§3). The one
 * exception is a message addressed to it (`isAddressed` in `router.ts`): those words are its
 * instruction, and the pictures attached to it are part of them (`turnPictures`). It still gets no
 * files of the library or the watch list, no room history and no digest. A turn another duck's turn
 * woke it for is not that: the message is not being sent to it again.
 */
const BLIND = "Something happened in this room that matches your routines."

/** The input one turn carries, built from the event and the duck's own setting (§3, §4). */
export function turnInput(
  spec: DuckSpec,
  event: WakeEvent,
  context: {
    watch?: WatchList
    change?: ChangeContext
    files?: readonly WatchedFile[]
    mentions?: readonly WatchedFile[]
    publicInput?: string
    omitPath?: string
    /** Set when the event is a message sent to this duck, and the event itself woke it. */
    addressed?: boolean
  } = {},
): string {
  if (spec.blind) {
    return context.addressed && event.kind === "message" ? context.publicInput ?? messageText(event.message) : BLIND
  }
  if (context.publicInput !== undefined && event.kind !== "message") return context.publicInput
  switch (event.kind) {
    case "file":
      return context.change === undefined
        ? fileNote(event.change, context.watch)
        : changeInput(context.change, context.watch)
    case "message":
      return [
        context.publicInput ?? messageText(event.message),
        ...watchedInput((context.files ?? []).filter(({ path }) => path !== context.omitPath), context.mentions),
      ].join("\n\n")
    case "comment":
      return `A comment on surface ${event.comment.surfaceId}, element ${event.comment.elementId}: ${event.comment.text}`
    case "call":
      return event.input
    case "schedule":
      return `Your routine "${event.routineId}" fired.`
    case "turn":
      return messageText(event.message)
    case "action":
      return `An action on surface ${event.action.surfaceId}.`
    case "app":
      return batchInput(event.changes, context.watch)
  }
}

/**
 * The pictures one turn shows its duck (§3, §4): those of a message it gets first-hand. A turn
 * another duck's turn asked for is second-hand, and only names them in its text. A blind duck gets
 * them when it gets the message's words, which is when the message is addressed to it.
 */
export function turnPictures(
  spec: DuckSpec,
  event: WakeEvent,
  context: { addressed?: boolean; secondhand?: boolean } = {},
): Extract<StoredMessageRef, { kind: "picture" }>[] {
  if (event.kind !== "message" || context.secondhand || (spec.blind && !context.addressed)) return []
  return (event.message.refs ?? []).filter((ref) => ref.kind === "picture")
}

/** A grouped save, as the reacting duck reads it: the file, the stat, the diff, the text (§4). */
export function changeInput(change: ChangeContext, watch: WatchList | undefined): string {
  const { path, diff, deleted, tooLarge } = change.change
  const lines = [`A watched file changed: ${path}`]
  if (deleted === true) {
    lines.push("The file was deleted.")
  } else if (tooLarge === true) {
    lines.push("The change was too large to diff.")
  } else {
    lines.push(`Change: ${statOf(diff)}`)
    const rows = diff === undefined ? "" : diff.trim()
    if (rows === "") {
      lines.push("The change carries no diff.")
    } else {
      lines.push("Diff:", fence("diff", rows))
    }
  }
  if (change.content === undefined) {
    lines.push(`The current text of ${path} is not here; read it with your tools if you need it.`)
  } else {
    lines.push(`Current content of ${path}:`, fence(languageOf(path), change.content))
  }
  if (watch !== undefined && watch.paths.length > 0) {
    lines.push(`This room watches: ${watch.paths.join(", ")}`)
  }
  return lines.join("\n")
}

/**
 * The files a room watches, as a message's turn shows them (§4): a question about the code is
 * answered by a duck that has the code in front of it, as a save's turn is. Each file is whole
 * until the room's share is spent; the rest are named, for the duck's tools to read.
 */
function watchedInput(files: readonly WatchedFile[], mentions: readonly WatchedFile[] = []): string[] {
  let left = MAX_WATCHED_INPUT_BYTES
  const explicit = mentions.map(({ path, content = "" }) => {
    const name = path.split("/").at(-1)!
    const bytes = Buffer.from(content)
    const text = bytes.subarray(0, left).toString("utf8")
    const cut = bytes.length > left ? "\n[The file was cut at the message limit.]" : ""
    left = Math.max(0, left - bytes.length)
    return `${name}:\n${fence(languageOf(name), text)}${cut}`
  })
  const shown: string[] = []
  const named: string[] = []
  for (const file of files) {
    const size = file.content === undefined ? undefined : Buffer.byteLength(file.content, "utf8")
    if (file.content === undefined || size === undefined || size > left) {
      named.push(file.path)
      continue
    }
    left -= size
    shown.push(`${file.path}:\n${fence(languageOf(file.path), file.content)}`)
  }
  return [
    ...(explicit.length ? ["Files attached to this message:", ...explicit] : []),
    ...(shown.length === 0 ? [] : ["The files this room watches, as they are now:", ...shown]),
    ...(named.length === 0
      ? []
      : [`This room also watches these, whose text is not here; read one with your tools if you need it:\n${named.map((path) => `- ${path}`).join("\n")}`]),
  ]
}

/**
 * The catch-up a reopened window brings (§4): every change the room recorded while
 * it was closed, read once, so a duck answers one turn instead of one per file.
 */
function batchInput(changes: readonly ChangeRecord[], watch: WatchList | undefined): string {
  if (changes.length === 0) return "The window reopened; nothing changed while it was closed."
  const lines = [
    `The window reopened; ${changes.length} change${changes.length === 1 ? "" : "s"} were recorded while it was closed:`,
    ...changes.map((change) => `- ${change.path}${changeNote(change)}`),
    ...(watch === undefined ? [] : [`Watching: ${watch.paths.join(", ")}`]),
  ]
  return lines.join("\n")
}

/** A file event with no record the watcher drew: catch-up, or a save it could not read (§4). */
function fileNote(
  change: { path: string; deleted?: boolean; tooLarge?: boolean },
  watch?: WatchList,
): string {
  const note = changeNote(change)
  return [
    "A file in this room changed:",
    `- ${change.path}${note}`,
    ...(watch === undefined ? [] : [`Watching: ${watch.paths.join(", ")}`]),
  ].join("\n")
}

/** How a change record reads in a list: the deletion, the oversize, or its line count (§4). */
function changeNote(change: { diff?: string; deleted?: boolean; tooLarge?: boolean }): string {
  if (change.deleted === true) return " (deleted)"
  if (change.tooLarge === true) return " (too large to diff)"
  return change.diff === undefined ? "" : ` (${statOf(change.diff)})`
}

/** The `+n −n` a diff carries, which is the line count the card shows too (§4, §6). */
function statOf(diff: string | undefined): string {
  if (diff === undefined) return "no diff"
  let added = 0
  let removed = 0
  for (const line of diff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added += 1
    else if (line.startsWith("-") && !line.startsWith("---")) removed += 1
  }
  return `+${added} −${removed}`
}

/** A fence around text, cut at the cap so one huge file cannot crowd out the change (§4). */
function fence(language: string, text: string): string {
  return `\`\`\`${language}\n${bounded(text)}\n\`\`\``
}

/** The text, or its first `MAX_DIFF_FILE_BYTES` bytes with a note saying it was cut (§4). */
function bounded(text: string): string {
  if (Buffer.byteLength(text, "utf8") <= MAX_DIFF_FILE_BYTES) return text
  const cut = Buffer.from(text, "utf8").subarray(0, MAX_DIFF_FILE_BYTES).toString("utf8")
  return `${cut}\n…(cut at ${MAX_DIFF_FILE_BYTES} bytes)`
}

/** The fence language a path suggests, or none (§6). */
function languageOf(path: string): string {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase()
  const known: Record<string, string> = {
    go: "go",
    ts: "ts",
    tsx: "tsx",
    js: "js",
    jsx: "jsx",
    py: "python",
    rs: "rust",
    rb: "ruby",
    java: "java",
    kt: "kotlin",
    sh: "bash",
    yml: "yaml",
    yaml: "yaml",
    json: "json",
    md: "markdown",
    sql: "sql",
    css: "css",
    html: "html",
  }
  return known[extension] ?? ""
}

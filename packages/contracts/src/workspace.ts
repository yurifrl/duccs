import { z } from "zod"

import { MAX_EDIT_FILE_BYTES, MAX_TOOL_LIST_ENTRIES, MAX_TOOL_TIMEOUT_MS } from "./limits"
import { FileMatchSchema } from "./room"

/**
 * The workspace and the shell (§7), and the interface's own two file commands
 * (§10): one set of schemas for what a duck's tools accept and answer, so the
 * `workspace` capability and the app agree on every field. A path is relative to
 * the mount the tool was handed, and the core refuses one that leaves it.
 */

/** The names §7 gives the workspace tools. */
export const WORKSPACE_TOOLS = ["read", "write", "edit", "list", "search", "bash"] as const
export const WorkspaceToolSchema = z.enum(WORKSPACE_TOOLS)
export type WorkspaceTool = z.infer<typeof WorkspaceToolSchema>

/** One entry of a listing (§7). */
export const WorkspaceEntrySchema = z.object({
  /** The path relative to the folder that was listed. */
  path: z.string().min(1),
  kind: z.enum(["file", "dir"]),
  /** A file's size in bytes. */
  size: z.number().int().nonnegative().optional(),
})
export type WorkspaceEntry = z.infer<typeof WorkspaceEntrySchema>

// The tools' arguments (§7). Each names a path inside the mount, never a host one.

export const ToolReadArgsSchema = z.object({
  path: z.string().min(1),
})
export type ToolReadArgs = z.infer<typeof ToolReadArgsSchema>

export const ToolWriteArgsSchema = z.object({
  path: z.string().min(1),
  text: z.string(),
})
export type ToolWriteArgs = z.infer<typeof ToolWriteArgsSchema>

/** An exact-text edit: the first occurrence, or every one when `replaceAll` is set (§7). */
export const ToolEditArgsSchema = z.object({
  path: z.string().min(1),
  oldText: z.string().min(1),
  newText: z.string(),
  replaceAll: z.boolean().optional(),
})
export type ToolEditArgs = z.infer<typeof ToolEditArgsSchema>

export const ToolListArgsSchema = z.object({
  /** A folder, relative to the mount. */
  path: z.string().min(1),
  /** A glob the entries must match, such as a recursive TypeScript pattern (§7). */
  glob: z.string().min(1).optional(),
})
export type ToolListArgs = z.infer<typeof ToolListArgsSchema>

export const ToolSearchArgsSchema = z.object({
  query: z.string().min(1),
  /** A folder to search under; the mount's root when absent. */
  path: z.string().min(1).optional(),
  glob: z.string().min(1).optional(),
  /** Treat `query` as a regular expression. */
  regex: z.boolean().optional(),
  ignoreCase: z.boolean().optional(),
})
export type ToolSearchArgs = z.infer<typeof ToolSearchArgsSchema>

export const ToolBashArgsSchema = z.object({
  command: z.string().min(1),
  /** Bounded by `MAX_TOOL_TIMEOUT_MS`; the core stops the command at the ceiling (§7). */
  timeoutMs: z.number().int().positive().max(MAX_TOOL_TIMEOUT_MS).optional(),
})
export type ToolBashArgs = z.infer<typeof ToolBashArgsSchema>

// The tools' results (§7). Output is cut at `MAX_TOOL_OUTPUT_BYTES` and says so.

export const ToolReadResultSchema = z.object({
  path: z.string().min(1),
  text: z.string(),
  /** The file is larger than the tool reads whole; `text` is its first bytes. */
  truncated: z.boolean(),
})
export type ToolReadResult = z.infer<typeof ToolReadResultSchema>

export const ToolWriteResultSchema = z.object({
  path: z.string().min(1),
  /** The bytes written. */
  bytes: z.number().int().nonnegative(),
})
export type ToolWriteResult = z.infer<typeof ToolWriteResultSchema>

export const ToolEditResultSchema = z.object({
  path: z.string().min(1),
  /** How many occurrences the edit replaced. */
  replaced: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
})
export type ToolEditResult = z.infer<typeof ToolEditResultSchema>

export const ToolListResultSchema = z.object({
  entries: z.array(WorkspaceEntrySchema).max(MAX_TOOL_LIST_ENTRIES),
  /** The folder held more entries than the ceiling; the list is cut. */
  truncated: z.boolean(),
})
export type ToolListResult = z.infer<typeof ToolListResultSchema>

export const ToolSearchResultSchema = z.object({
  matches: z.array(FileMatchSchema).max(MAX_TOOL_LIST_ENTRIES),
  /** The search found more matches than the ceiling; the list is cut. */
  truncated: z.boolean(),
})
export type ToolSearchResult = z.infer<typeof ToolSearchResultSchema>

/** What a shell command answers: its exit code and both streams, cut if long (§7). */
export const ToolBashResultSchema = z.object({
  exitCode: z.number().int(),
  stdout: z.string(),
  stderr: z.string(),
  /** Either stream was cut at `MAX_TOOL_OUTPUT_BYTES`. */
  truncated: z.boolean(),
})
export type ToolBashResult = z.infer<typeof ToolBashResultSchema>

/**
 * What `file.read` answers the interface's own text view (§10): the file's text,
 * cut at `MAX_EDIT_FILE_BYTES`, and whether it was.
 */
export const FileReadReplySchema = z.object({
  /** Identity of the opened file, independent of its name. Older cores omit it. */
  fileId: z.string().min(1).optional(),
  path: z.string().min(1),
  text: z.string(),
  truncated: z.boolean(),
})
export type FileReadReply = z.infer<typeof FileReadReplySchema>

/** What `file.write` answers (§10): the path it wrote, and the bytes it took. */
export const FileWriteReplySchema = z.object({
  path: z.string().min(1),
  bytes: z.number().int().nonnegative().max(MAX_EDIT_FILE_BYTES),
})
export type FileWriteReply = z.infer<typeof FileWriteReplySchema>

/** A channel can attach directories and individual files. Only explicit watches reach the watcher. */
export type WorkspaceKind = WorkspaceEntry["kind"]
const WorkspaceWatchSchema = WorkspaceEntrySchema.pick({ path: true, kind: true }).extend({
  /** A disabled child overrides a watched parent. */
  enabled: z.boolean(),
  /** Track this file for permitted ducks without posting a card in chat. */
  quiet: z.boolean().optional(),
})
export type WorkspaceWatch = z.infer<typeof WorkspaceWatchSchema>

export const WorkspaceGrantSchema = z.object({
  duckId: z.string().min(1),
  access: z.enum(["none", "read", "write"]),
  context: z.boolean(),
  wake: z.boolean(),
})
export type WorkspaceGrant = z.infer<typeof WorkspaceGrantSchema>

export const WorkspaceChannelSchema = z.object({
  roomId: z.string().min(1),
  /** Literal relative paths, with "." standing for the attached item itself. */
  watches: z.array(WorkspaceWatchSchema),
  grants: z.array(WorkspaceGrantSchema),
})
export type WorkspaceChannel = z.infer<typeof WorkspaceChannelSchema>

export const WorkspaceSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  root: z.string().min(1),
  kind: WorkspaceEntrySchema.shape.kind,
  channels: z.array(WorkspaceChannelSchema),
})
export type Workspace = z.infer<typeof WorkspaceSchema>
export const WorkspaceLibrarySchema = z.object({ folders: z.array(WorkspaceSchema) })
export const WORKSPACE_LIBRARY = "local"

export type ChannelWorkspace = Omit<Workspace, "channels"> & WorkspaceChannel

/** One view for the explorer, the watcher and duck tools. Files here have absolute paths. */
export function workspacesIn(folders: readonly Workspace[], roomId: string): ChannelWorkspace[] {
  return folders.flatMap(({ channels, ...folder }) => {
    const channel = channels.find((item) => item.roomId === roomId)
    if (!channel) return []
    const watches = channel.watches.map((watch) => ({
      ...watch, path: watch.path === "." ? folder.root : folder.root + "/" + watch.path,
    }))
    return [{ ...folder, ...channel, watches }]
  })
}

/** Workspace paths use the same slash-separated form on the wire and in the browser. */
export function containsPath(root: string, path: string): boolean {
  return path === root || path.startsWith(root === "/" ? root : root + "/")
}

export function workspaceForPath(folders: readonly ChannelWorkspace[], path: string) {
  return folders.find(({ root, kind }) => kind === "file" ? path === root : containsPath(root, path))
}

/** The closest explicit choice wins. A folder covers its visible descendants and future saves. */
export function watchForPath(watches: readonly WorkspaceWatch[], path: string): WorkspaceWatch | undefined {
  let closest: WorkspaceWatch | undefined
  for (const mark of watches) {
    if (path === mark.path) return mark
    if (mark.kind !== "dir" || !containsPath(mark.path, path)) continue
    if (closest && closest.path.length >= mark.path.length) continue
    // Hidden files or folders must be marked explicitly, as with the original watcher.
    if (!path.slice(mark.path.length).includes("/.")) closest = mark
  }
  return closest
}

export function watchedIn(folder: ChannelWorkspace, path: string): boolean {
  return watchForPath(folder.watches, path)?.enabled === true
}

export const WorkspaceDirectorySchema = z.object({
  path: z.string(),
  parent: z.string().optional(),
  entries: z.array(WorkspaceEntrySchema),
  total: z.number().int().nonnegative(),
})
export type WorkspaceDirectory = z.infer<typeof WorkspaceDirectorySchema>

const folder = WorkspaceSchema.pick({ id: true })
const channel = folder.extend({ roomId: WorkspaceChannelSchema.shape.roomId })
export const WorkspaceLinkChangeSchema = z.discriminatedUnion("kind", [
  folder.extend({ kind: z.literal("rename"), name: WorkspaceSchema.shape.name }),
  channel.extend({ kind: z.literal("link"), attached: z.boolean() }),
  channel.extend({ kind: z.literal("grant"), grant: WorkspaceGrantSchema }),
  channel.extend({
    kind: z.literal("watch"),
    ...WorkspaceWatchSchema.pick({ path: true, quiet: true }).shape,
    /** Clear this explicit choice to restore inheritance, even after deletion. */
    enabled: WorkspaceWatchSchema.shape.enabled.nullable(),
  }),
])
export const WorkspaceChangeSchema = z.discriminatedUnion("kind", [
  ...WorkspaceLinkChangeSchema.options,
  folder.extend({ kind: z.literal("forget") }),
])
export type WorkspaceChange = z.infer<typeof WorkspaceChangeSchema>

/** A workspace grant is resolved afresh per channel and duck for every tool call. */
export function workspaceGrant(folder: ChannelWorkspace, duckId: string): WorkspaceGrant {
  return folder.grants.find((grant) => grant.duckId === duckId)
    ?? { duckId, access: "none", context: false, wake: false }
}

/** A live subscription takes precedence over any older watch pattern for its workspace. */
export function markedGrant(folders: readonly ChannelWorkspace[], path: string, duckId: string) {
  const folder = workspaceForPath(folders, path)
  if (!folder) return undefined
  return watchedIn(folder, path) ? workspaceGrant(folder, duckId) : null
}

/** A database file has one stable identity, even after its last channel is removed. */
export const LibraryFileBodySchema = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(255)
    .regex(/^[^/\\:\x00-\x1f\x7f]+$/u)
    .refine((value) => value !== "." && value !== ".." && value.isWellFormed()),
  roomIds: z.array(z.string().min(1)),
})
export const LibraryFileSchema = LibraryFileBodySchema.extend({ version: z.number().int().positive() })
export type LibraryFile = z.infer<typeof LibraryFileSchema>

/** Editor and mention keys are disjoint from host paths. Only the last component reaches tools. */
const LIBRARY_PREFIX = "ducc:"

export function libraryWorkspaceFileId(workspaceId: string): string | undefined {
  if (!workspaceId.startsWith(LIBRARY_PREFIX)) return
  const id = workspaceId.slice(LIBRARY_PREFIX.length)
  if (LibraryFileSchema.shape.id.safeParse(id).success) return id
}

export function isLibraryWorkspaceId(workspaceId: string): boolean {
  return libraryWorkspaceFileId(workspaceId) !== undefined
}

export function libraryPath(file: Pick<LibraryFile, "id" | "name">): string {
  return LIBRARY_PREFIX + file.id + "/" + file.name
}

export function libraryFileId(path: string): string | undefined {
  const slash = path.indexOf("/")
  if (slash < 0) return
  const id = libraryWorkspaceFileId(path.slice(0, slash))
  if (id === undefined) return
  const name = path.slice(slash + 1)
  const result = LibraryFileSchema.shape.name.safeParse(name)
  return result.success && result.data === name ? id : undefined
}

/** One explicit editor target. A database link never grants filesystem access or a watch. */
export function libraryWorkspace(file: LibraryFile, roomId: string): ChannelWorkspace {
  return {
    id: LIBRARY_PREFIX + file.id, name: file.name, kind: "file", root: libraryPath(file),
    roomId, watches: [], grants: [],
  }
}

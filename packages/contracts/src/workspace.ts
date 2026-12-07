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

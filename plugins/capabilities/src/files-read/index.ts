import type { Capability } from "@duck/contracts"
import { z } from "zod"

import { listFiles, readFile, searchFiles } from "./tools"

/**
 * The `files.read` capability: the room's watched files, read-only (§3, §4). Nothing here is
 * configurable — the grant *is* the permission — so the schema is empty and the prompt does not
 * depend on a duck's own config.
 */
export const filesReadCapability: Capability = {
  id: "files.read",
  description: "Read shared workspaces and the room's watched files.",
  configSchema: z.object({}),
  tools: [readFile, listFiles, searchFiles],
  promptSection: [
    "Use list_files to discover shared workspace roots. read_file can open a file within one or a",
    "watched folder — and every path it takes or answers is a full path on this computer.",
    "`list_files` names what this room watches, and `search_files` runs a regular expression",
    "over the watched files, one `path:line: text` match per line. All three only read: when the",
    "person wants the project changed, say what should change and leave the write to a duck",
    "whose grant allows it.",
  ].join("\n"),
  replay: "real",
}

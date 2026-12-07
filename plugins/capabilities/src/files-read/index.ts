import type { Capability } from "@duck/contracts"
import { z } from "zod"

import { listFiles, readFile, searchFiles } from "./tools"

/**
 * The `files.read` capability: the room's watched project, read-only (§3, §4). Nothing here is
 * configurable — the grant *is* the permission — so the schema is empty and the prompt does not
 * depend on a duck's own config.
 */
export const filesReadCapability: Capability = {
  id: "files.read",
  description: "Read the room's watched files, read-only.",
  configSchema: z.object({}),
  tools: [readFile, listFiles, searchFiles],
  promptSection: [
    "`read_file` returns one file of the room's project, `list_files` names what this room",
    "watches, and `search_files` runs a regular expression over the watched files, one",
    "`path:line: text` match per line. All three only read: when the person wants the project",
    "changed, say what should change and leave the write to a duck whose grant allows it.",
  ].join("\n"),
  replay: "real",
}

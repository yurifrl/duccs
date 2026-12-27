import { type Capability, HOME_MOUNT, WORK_MOUNT } from "@duck/contracts"
import { z } from "zod"

import { edit } from "./edit"
import { list } from "./list"
import { read } from "./read"
import { search } from "./search"
import { write } from "./write"

/** The words a duck reads about its own folders, once, before any of them is used (§7). */
const WORKSPACE_PROMPT = [
  "Your folders are mounts: `/work` is scratch space for this room, `/home` is what you keep across",
  "rooms, and both are yours to change. `/watch` is the room's files and `/skills` holds your skills;",
  "both are read-only, so reading them is how you use them.",
  "Use list without a path to find shared workspace roots. Use their full paths and respect read-only access.",
  "- `read` returns one file's text.",
  "- `write` replaces a whole file, making it and the folders above it if they are new.",
  "- `edit` swaps one exact piece of a file's text; send enough of it to name one place, or pass",
  "  `replaceAll`.",
  "- `list` shows one folder, with every subfolder ending in `/`; with no path it lists your folders.",
  "- `search` finds a regular expression across a file or folder and answers `path:line: text`.",
  "Paths are absolute inside a mount, such as `/work/notes.md`. A path that climbs out of its mount",
  "is refused rather than resolved.",
].join("\n")

/** The `workspace` capability: a duck's own files, read and written through its mounts (§7). */
export const workspaceCapability: Capability = {
  id: "workspace",
  description: "Your own folders: read, write, edit, list and search files.",
  configSchema: z.object({}),
  tools: [read, write, edit, list, search],
  mounts: [WORK_MOUNT, HOME_MOUNT],
  promptSection: WORKSPACE_PROMPT,
  replay: "real",
}

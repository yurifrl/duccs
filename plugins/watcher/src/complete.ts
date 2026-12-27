import {
  type CoreServices,
  type HookHandler,
  MAX_PATH_CHOICES,
  type PathChoice,
  requireLocalPaths,
} from "@duck/contracts"
import { directoryEntries, isInternal, normalizeWatchPath } from "@duck/contracts/watch-paths"

/** What this hook reads from the core: the data folder, which no completion offers (§12). */
export type CompleteServices = Pick<CoreServices, "paths">

/** The hook as the plugin registers it, with its own name and handler kept exact (§2). */
export type CompleteHook = { hook: "files.complete"; handler: HookHandler<"files.complete"> }

/**
 * The `files.complete` hook (§6, §7): the paths a typed prefix could become, read from the disk
 * beside it. A prefix is a folder and the start of the name below it, so `~/src/du` offers what
 * `~/src` holds whose name begins `du`, and a prefix ending in a slash lists that folder itself.
 * A relative prefix names nothing on this computer, so it offers nothing.
 */
export function filesCompleteHook(services: CompleteServices): CompleteHook {
  const { dataDir } = requireLocalPaths(services)
  return {
    hook: "files.complete",
    async handler({ prefix }) {
      return { choices: await choicesFor(prefix, dataDir) }
    },
  }
}

/** The folder a typed prefix names, and the start of the entry inside it. */
type Asked = { folder: string; start: string }

/** What a typed prefix asks for, or `undefined` when it names no place on this computer (§7). */
function askedOf(prefix: string): Asked | undefined {
  const typed = prefix.trim()
  const absolute = normalizeWatchPath(typed)
  if (absolute === undefined) return undefined
  if (typed.endsWith("/")) return { folder: absolute, start: "" }
  const at = absolute.lastIndexOf("/")
  if (at < 0) return undefined
  return { folder: at === 0 ? "/" : absolute.slice(0, at), start: absolute.slice(at + 1) }
}

async function choicesFor(prefix: string, dataDir: string): Promise<PathChoice[]> {
  const asked = askedOf(prefix)
  if (asked === undefined) return []
  if (isInternal(dataDir, asked.folder)) return []
  try {
    const choices = await directoryEntries(asked.folder, dataDir, {
      hidden: asked.start.startsWith("."),
      prefix: asked.start,
    })
    return choices.slice(0, MAX_PATH_CHOICES).map((entry) => ({
      path: (asked.folder === "/" ? "" : asked.folder) + "/" + entry.path,
      kind: entry.kind === "dir" ? "folder" : "file",
    }))
  } catch {
    return []
  }
}

import {
  CODING_LIMITS, CodingTargetSchema, CommandError, isLibraryWorkspaceId, MAX_WATCH_READS, sha256Text,
  type ChannelWorkspace, type CodingLanguage, type EditorAccess, type EditorBuffer,
} from "@duck/contracts"

export interface Source {
  path: string
  content: string
}

export interface BrowserInput {
  id: string
  language: CodingLanguage
  entry: string
  files: readonly Source[]
}

export const workspace = "file:///workspace"
export const uri = (path: string) => workspace + "/" + path.split("/").map(encodeURIComponent).join("/")

function checkPath(path: string) {
  if (path.includes(":") || !CodingTargetSchema.shape.entry.safeParse(path).success) {
    throw new Error(`Invalid project path: ${path}`)
  }
}

function checkPaths(paths: readonly string[]) {
  if (paths.length > CODING_LIMITS.files) throw new Error(`Too many project files at ${paths[CODING_LIMITS.files]}`)
  const names = new Set<string>()
  for (const path of paths) {
    checkPath(path)
    if (names.has(path)) throw new Error(`Duplicate project path: ${path}`)
    if (/(^|\/)(?:\.clangd|compile_flags\.txt|compile_commands\.json)$/.test(path)) {
      throw new Error(`Project compiler configuration is unavailable for ${path}`)
    }
    names.add(path)
  }
}

const encoder = new TextEncoder()
function countBytes(path: string, content: string, used: number) {
  if (content.includes("\0")) throw new Error(`Expected text at ${path}`)
  const size = encoder.encode(content).length
  if (size > CODING_LIMITS.fileBytes || used + size > CODING_LIMITS.projectBytes) {
    throw new Error(`Project limit exceeded at ${path}`)
  }
  return used + size
}

/** Pass only relative paths and immutable text to tools. Never forward editor
 * identities, flags supplied by a caller, or additional host properties. */
export function project(input: BrowserInput) {
  if (!input.id || !input.files.length) throw new Error("Invalid project input")
  checkPaths(input.files.map(file => file.path))
  let bytes = 0
  const files = input.files.map(({ path, content }) => {
    bytes = countBytes(path, content, bytes)
    return Object.freeze({ path, content })
  })
  const entry = files.find(file => file.path === input.entry)
  if (!entry) throw new Error("The entry file is outside this project")
  const { id, language } = input
  const snapshot = Object.freeze({ id, language, entry: entry.path, files: Object.freeze(files) })
  return { snapshot, entry, dependencies: files.filter(file => file !== entry) }
}

type Link = Pick<ChannelWorkspace, "id" | "kind" | "root">

/** A reader belongs to one window and room. It has no write or watch operations. */
export interface ProjectReader extends Pick<EditorAccess, "buffer" | "readFile" | "browse"> {
  workspace(id: string): Link | undefined
}

export interface ProjectSelection extends Pick<BrowserInput, "entry" | "language"> {
  workspaceId: string
  paths: readonly string[]
  flags: readonly string[]
  target: string
  sysroot: string
  providers: Readonly<Record<string, string>>
}

export interface CapturedProject extends BrowserInput {
  readonly bytes: number
  readonly sources: readonly Readonly<{
    path: string; fileId: string; revision: string; bufferVersion?: number
  }>[]
}

function linked(reader: ProjectReader, id: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const initial = reader.workspace(id)
  if (!initial || initial.id !== id) throw new CommandError("stale", "Project is no longer linked.")
  const { root, kind } = initial
  const single = kind === "file" ? root.slice(root.lastIndexOf("/") + 1) : undefined
  function check() {
    signal?.throwIfAborted()
    const live = reader.workspace(id)
    if (live?.id !== id || live.root !== root || live.kind !== kind) {
      throw new CommandError("stale", "The selected project changed.")
    }
  }
  function absolute(path: string) {
    if (single !== undefined && path !== single) throw new Error(`Outside the linked file: ${path}`)
    return single === undefined ? root.replace(/\/$/, "") + "/" + path : root
  }
  return { root, single, check, absolute }
}

/** Keep the same per-room file read bound used for a disk baseline. Results
 * retain selection order even when a later read completes first. */
async function readAll<T>(paths: readonly string[], read: (path: string) => Promise<T>) {
  const queue = paths.entries()
  const values: T[] = []
  let failed = false
  async function worker() {
    try {
      for (const [index, path] of queue) {
        if (failed) return
        values[index] = await read(path)
      }
    } catch (error) {
      failed = true
      throw error
    }
  }
  const pool = Array.from({ length: Math.min(paths.length, MAX_WATCH_READS) }, worker)
  const settled = await Promise.allSettled(pool)
  for (const result of settled) if (result.status === "rejected") throw result.reason
  return values
}

/** Only an explicit Files action lists dependencies. Paging and child folders
 * depend on the preceding listing. Peer folders share the bounded read pool. */
export async function selectProject(reader: ProjectReader, workspaceId: string, signal?: AbortSignal): Promise<string[]> {
  const link = linked(reader, workspaceId, signal)
  if (link.single !== undefined) {
    checkPath(link.single)
    return [link.single]
  }
  const files = new Set<string>()
  const folders = new Set<string>()
  let level = [""]
  while (level.length) {
    const children: string[] = []
    await readAll(level, async parent => {
      const dir = parent ? link.absolute(parent) : link.root
      let offset = 0
      let total: number | undefined
      do {
        link.check()
        const page = await reader.browse(dir, offset)
        link.check()
        if (page.path !== dir || (total !== undefined && total !== page.total) ||
            offset + page.entries.length > page.total || (!page.entries.length && offset < page.total)) {
          throw new CommandError("stale", "The directory changed. Select the project again.")
        }
        total = page.total
        for (const entry of page.entries) {
          const path = parent ? parent + "/" + entry.path : entry.path
          checkPath(path)
          if (entry.path.includes("/") || folders.has(path) || files.has(path)) {
            throw new Error(`Invalid directory entry: ${path}`)
          }
          const directory = entry.kind === "dir"
          const names = directory ? folders : files
          if (names.size >= CODING_LIMITS.files) throw new Error(`Project listing limit reached at ${path}`)
          names.add(path)
          if (directory) children.push(path)
        }
        offset += page.entries.length
      } while (offset < total)
    })
    level = children
  }
  return [...files].sort()
}

function sameBuffer(a: EditorBuffer | undefined, b: EditorBuffer | undefined) {
  return a?.fileId === b?.fileId && a?.revision === b?.revision && a?.text === b?.text &&
    a?.dirty === b?.dirty && a?.conflict === b?.conflict && a?.base === b?.base
}

/** Capture what this editor would send, then re-read every disk input. A change
 * invalidates the entire attempt, including an otherwise stable active file. */
export async function captureProject(
  reader: ProjectReader, selection: ProjectSelection, signal?: AbortSignal,
): Promise<CapturedProject> {
  const { workspaceId, language, entry, target, sysroot } = selection
  const link = linked(reader, workspaceId, signal)
  checkPaths(selection.paths)
  const paths = [...selection.paths].sort()
  if (!paths.includes(entry)) throw new Error("The entry file is outside this project")
  const names = new Map(paths.map(path => [path, link.absolute(path)]))
  const flags = [...selection.flags]
  const providers = Object.keys(selection.providers).sort().map(key => [key, selection.providers[key]])

  async function disk(path: string) {
    link.check()
    const absolute = names.get(path)!
    const file = await reader.readFile(absolute).catch(error => {
      link.check()
      throw new Error(`Cannot read project file: ${path}`, { cause: error })
    })
    link.check()
    if (file.path !== absolute || !file.fileId) throw new Error(`Unverified file identity: ${path}`)
    if (file.truncated) throw new Error(`File too large: ${path}`)
    return { fileId: file.fileId, text: file.text }
  }

  async function attempt() {
    let bytes = 0
    const items = await readAll(paths, async path => {
      const current = reader.buffer(names.get(path)!)
      const buffer = current && { ...current }
      const { fileId, text } = await disk(path)
      const content = (buffer?.dirty ? buffer.text : text).replace(/\r\n?/g, "\n")
      bytes = countBytes(path, content, bytes)
      const fingerprint = sha256Text(content)
      const [revision, saved] = await Promise.all([fingerprint, content === text ? fingerprint : sha256Text(text)])
      // A versioned autosave can land before the reply updates the editor baseline.
      const autosaved = isLibraryWorkspaceId(workspaceId) && buffer?.text === text
      const conflict = buffer && (buffer.fileId !== fileId || buffer.conflict ||
        (buffer.dirty && buffer.base !== text && !autosaved))
      const source = Object.freeze({ path, fileId, revision, ...(buffer && { bufferVersion: buffer.revision }) })
      return { file: Object.freeze({ path, content }), source, saved, buffer, conflict }
    })

    const files = items.map(item => item.file)
    const sources = items.map(item => item.source)
    const revisions = sources.map(({ path, revision }) => [path, revision])
    const [id, saved] = await Promise.all([
      sha256Text(JSON.stringify({ language, entry, flags, target, sysroot, providers, revisions })),
      readAll(paths, async path => {
        const { fileId, text } = await disk(path)
        return { fileId, hash: await sha256Text(text) }
      }),
    ])
    link.check()
    if (items.some(({ source, buffer, conflict, saved: hash }, i) =>
      conflict || source.fileId !== saved[i].fileId || hash !== saved[i].hash ||
      !sameBuffer(buffer, reader.buffer(names.get(source.path)!)))) return

    return Object.freeze({ id, language, entry, files: Object.freeze(files), sources: Object.freeze(sources), bytes })
  }

  const input = await attempt() ?? await attempt()
  if (!input) throw new CommandError("stale", "Project inputs changed. Refresh Files and retry.")
  return input
}

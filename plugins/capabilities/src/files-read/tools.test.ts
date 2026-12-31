import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { MAX_TOOL_LIST_ENTRIES, MAX_TOOL_SEARCH_MATCHES, requireLocalPaths, type ToolContext } from "@duck/contracts"

import { callContext, fakeCore } from "../test-support"
import { listFiles, readFile, searchFiles } from "./tools"

const temporary: string[] = []
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

/** A throwaway folder holding `{ "src/a.ts": "text" }` entries. */
async function project(files: Record<string, string>): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "duck-files-read-")))
  temporary.push(root)
  await Promise.all(Object.entries(files).map(async ([path, text]) => {
    const absolute = join(root, path)
    await mkdir(dirname(absolute), { recursive: true })
    await writeFile(absolute, text, "utf8")
  }))
  return root
}

/**
 * The context a call gets over the fake core's watch port, with the app's data folder inside the
 * throwaway tree: the core's watch table is the room's list — absolute paths, as the core stores
 * them — so seeding it here is how these tools see what a room watches (§4, §12).
 */
function overProject(root: string, paths: string[], roomId = "room-1"): ToolContext {
  const core = fakeCore()
  return callContext(core, {
    roomId,
    services: {
      ...core.services,
      paths: { ...requireLocalPaths(core.services), dataDir: join(root, ".data") },
      watch: {
        ...core.services.watch,
        lists: async () => [{ roomId, watch: { roomId, paths } }],
      },
    },
  })
}

test("files.read refuses a host without local paths before querying the watch list", async () => {
  const core = fakeCore()
  const { paths: _paths, ...services } = core.services
  const ctx = callContext(core, { services })
  await expect(readFile.execute({ path: "/tmp/main.c" }, ctx)).rejects.toMatchObject({ code: "unavailable" })
  await expect(searchFiles.execute({ pattern: "a" }, ctx)).rejects.toMatchObject({ code: "unavailable" })
  await expect(listFiles.execute({}, ctx)).rejects.toMatchObject({ code: "unavailable" })
})

describe("read_file", () => {
  test("returns a watched file's text", async () => {
    const root = await project({ "src/a.ts": "export const a = 1\n" })
    const file = join(root, "src/a.ts")
    const result = await readFile.execute({ path: file }, overProject(root, [file]))
    expect(result.output).toBe("export const a = 1\n")
  })

  test("allows a file inside a watched folder", async () => {
    const root = await project({ "src/a.ts": "export const a = 1\n" })
    const result = await readFile.execute(
      { path: join(root, "src/a.ts") },
      overProject(root, [root]),
    )
    expect(result.output).toBe("export const a = 1\n")
  })

  test("refuses a watched file that sits in the app's own data folder", async () => {
    const root = await project({ ".data/duck.db": "sqlite" })
    const database = join(root, ".data", "duck.db")
    const result = await readFile.execute({ path: database }, overProject(root, [database]))
    expect(result.output).toBe(
      `\`${database}\` is inside the app's own data folder, which nothing here reads or saves.`,
    )
  })

  test("refuses an absolute path the room does not watch, even when the file exists", async () => {
    const base = await project({})
    const root = join(base, "project")
    await mkdir(root)
    await writeFile(join(base, "outside.txt"), "not watched\n", "utf8")

    const outside = join(base, "outside.txt")
    const result = await readFile.execute({ path: outside }, overProject(root, []))
    expect(result.output).toBe(`\`${outside}\` is not watched here, so nothing reads or saves it.`)
  })

  test("says there is no file at an unknown watched path", async () => {
    const root = await project({ "src/a.ts": "export const a = 1\n" })
    const missing = join(root, "src/missing.ts")
    const result = await readFile.execute({ path: missing }, overProject(root, [missing]))
    expect(result.output).toBe(`There is no file at \`${missing}\`.`)
  })

  test("returns a file past the tool's 64 KB output budget whole, up to the read cap", async () => {
    const text = "a".repeat(100_000)
    const root = await project({ "src/big.ts": text })
    const file = join(root, "src/big.ts")
    const result = await readFile.execute({ path: file }, overProject(root, [file]))
    expect(result.output).toBe(text)
  })

  test("refuses a folder instead of reading it", async () => {
    const root = await project({ "src/a.ts": "export const a = 1\n" })
    const folder = join(root, "src")
    const result = await readFile.execute({ path: folder }, overProject(root, [root]))
    expect(result.output).toBe(
      `\`${folder}\` is a folder; read_file reads one file, so name one inside it.`,
    )
  })
})

describe("list_files", () => {
  test("names the watched paths, one per line, in the order the room set them", async () => {
    const root = await project({ "src/a.ts": "a\n", "docs/notes.md": "# notes\n" })
    const paths = [join(root, "docs/notes.md"), join(root, "src/a.ts")]
    const result = await listFiles.execute({}, overProject(root, paths))
    expect(result.output).toBe(paths.join("\n"))
  })

  test("reads only this room's list", async () => {
    const root = await project({ "src/a.ts": "a\n" })
    const ctx = overProject(root, [join(root, "src/a.ts")])
    const other = {
      ...ctx,
      services: {
        ...ctx.services,
        watch: {
          ...ctx.services.watch,
          lists: async () => [
            { roomId: "room-1", watch: { roomId: "room-1", paths: [join(root, "src/a.ts")] } },
            { roomId: "room-2", watch: { roomId: "room-2", paths: [join(root, "src/other.ts")] } },
          ],
        },
      },
    }

    const result = await listFiles.execute({}, other)
    expect(result.output).toBe(join(root, "src/a.ts"))
  })

  test("names at most the entry cap of watched paths, and says it stopped", async () => {
    const root = await project({ "src/a.ts": "a\n" })
    const paths = Array.from({ length: MAX_TOOL_LIST_ENTRIES + 1 }, (_, index) =>
      join(root, "src", `${index}.ts`),
    )
    const result = await listFiles.execute({}, overProject(root, paths))
    const lines = result.output.split("\n")
    expect(lines.length).toBe(MAX_TOOL_LIST_ENTRIES + 1)
    expect(lines.at(-1)).toBe(`[stopped after ${MAX_TOOL_LIST_ENTRIES} entries]`)
  })

  test("says so when the room watches nothing", async () => {
    const root = await project({ "src/a.ts": "a\n" })
    const result = await listFiles.execute({}, overProject(root, []))
    expect(result.output).toBe("This room watches no files.")
  })
})

describe("search_files", () => {
  test("a loose file grant is a literal filename, even when it contains glob characters", async () => {
    const root = await project({ "[ab].c": "needle yes\n", "a.c": "needle no\n" })
    const path = join(root, "[ab].c")
    const ctx = overProject(root, [])
    ctx.services.workspaces = {
      forDuck: async (roomId, duckId) => [{
        root: path, name: "[ab].c", id: "file", roomId, kind: "file", watches: [],
        grants: [{ duckId, access: "read", context: false, wake: false }],
      }],
    }
    const found = await searchFiles.execute({ pattern: "needle" }, ctx)
    expect(found.output).toBe(path + ":1: needle yes")
    const sibling = await readFile.execute({ path: join(root, "a.c") }, ctx)
    expect(sibling.output).not.toContain("needle no")
  })

  test("finds a match with its full path and line", async () => {
    const root = await project({ "src/a.ts": "const a = 1\nconst b = 2\n" })
    const file = join(root, "src/a.ts")
    const result = await searchFiles.execute({ pattern: "const b" }, overProject(root, [file]))
    expect(result.output).toBe(`${file}:2: const b = 2`)
  })

  test("searches a watched folder through its files", async () => {
    const root = await project({ "src/a.ts": "needle\n", "src/deep/b.ts": "needle too\n" })
    const result = await searchFiles.execute(
      { pattern: "needle" },
      overProject(root, [join(root, "src")]),
    )
    expect(result.output.split("\n").sort()).toEqual([
      `${join(root, "src/a.ts")}:1: needle`,
      `${join(root, "src/deep/b.ts")}:1: needle too`,
    ])
  })

  test("stays inside the watched files", async () => {
    const root = await project({ "src/a.ts": "const a = 1\n", "src/other.ts": "needle\n" })
    const result = await searchFiles.execute(
      { pattern: "needle" },
      overProject(root, [join(root, "src/a.ts")]),
    )
    expect(result.output).toBe("No watched file matches `needle`.")
  })

  test("skips a watch entry that names no readable file", async () => {
    const root = await project({ "src/a.ts": "needle\n" })
    const result = await searchFiles.execute(
      { pattern: "needle" },
      overProject(root, [join(root, "src/missing.ts"), join(root, "src/a.ts")]),
    )
    expect(result.output).toBe(`${join(root, "src/a.ts")}:1: needle`)
  })

  test("says so when no watch entry names a readable file", async () => {
    const root = await project({ "src/a.ts": "needle\n" })
    const result = await searchFiles.execute(
      { pattern: "needle" },
      overProject(root, [join(root, "src/missing.ts")]),
    )
    expect(result.output).toBe("The watched entries name no file this capability can read.")
  })

  test("stops at the match cap, and the answer says it did", async () => {
    const text = Array.from({ length: MAX_TOOL_SEARCH_MATCHES + 20 }, () => "needle").join("\n")
    const root = await project({ "src/a.ts": text })
    const result = await searchFiles.execute(
      { pattern: "needle" },
      overProject(root, [join(root, "src/a.ts")]),
    )
    const lines = result.output.split("\n")
    expect(lines.length).toBe(MAX_TOOL_SEARCH_MATCHES + 1)
    expect(lines.at(-1)).toContain(`stopped after ${MAX_TOOL_SEARCH_MATCHES} matches`)
  })

  test("answers an invalid regular expression in words", async () => {
    const root = await project({ "src/a.ts": "a\n" })
    const result = await searchFiles.execute(
      { pattern: "(" },
      overProject(root, [join(root, "src/a.ts")]),
    )
    expect(result.output).toContain("`(` is not a valid regular expression:")
  })

  test("says so when the room watches nothing", async () => {
    const root = await project({ "src/a.ts": "a\n" })
    const result = await searchFiles.execute({ pattern: "a" }, overProject(root, []))
    expect(result.output).toBe("This room watches no files, so there is nothing to search.")
  })
})

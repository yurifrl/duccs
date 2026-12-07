import { describe, expect, test } from "bun:test"
import {
  MAX_TOOL_LIST_ENTRIES,
  MAX_TOOL_SEARCH_MATCHES,
  type ToolContext,
} from "@duck/contracts"
import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { callContext, fakeCore } from "../test-support"
import { listFiles, readFile, searchFiles } from "./tools"

/** A throwaway project folder holding `{ "src/a.ts": "text" }` entries. */
async function project(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "duck-files-read-"))
  for (const [path, text] of Object.entries(files)) {
    const absolute = join(root, path)
    await mkdir(dirname(absolute), { recursive: true })
    await writeFile(absolute, text, "utf8")
  }
  return root
}

/**
 * The context a call gets over the fake core's watch port, pointed at a real folder: the core's
 * watch table is the room's list, so seeding it here is how these tools see a project (§4, §12).
 */
function overProject(root: string, paths: string[], roomId = "room-1"): ToolContext {
  const core = fakeCore()
  return callContext(core, {
    roomId,
    services: {
      ...core.services,
      watch: {
        ...core.services.watch,
        projectRoot: root,
        lists: async () => [{ roomId, watch: { roomId, paths } }],
      },
    },
  })
}

describe("read_file", () => {
  test("returns a file's text", async () => {
    const root = await project({ "src/a.ts": "export const a = 1\n" })
    const result = await readFile.execute({ path: "src/a.ts" }, overProject(root, ["src/a.ts"]))
    expect(result.output).toBe("export const a = 1\n")
  })

  test("accepts the /watch mount as a prefix for the same file", async () => {
    const root = await project({ "src/a.ts": "export const a = 1\n" })
    const result = await readFile.execute(
      { path: "/watch/src/a.ts" },
      overProject(root, ["src/a.ts"]),
    )
    expect(result.output).toBe("export const a = 1\n")
  })

  test("refuses a path that leaves the project, even when the file exists", async () => {
    const base = await mkdtemp(join(tmpdir(), "duck-files-read-"))
    const root = join(base, "project")
    await mkdir(root)
    await writeFile(join(base, "outside.txt"), "not the project\n", "utf8")

    const result = await readFile.execute({ path: "../outside.txt" }, overProject(root, []))
    expect(result.output).toBe(
      "`../outside.txt` is outside the room's project, and this capability reads only inside it.",
    )
  })

  test("says the project has no file at an unknown path", async () => {
    const root = await project({ "src/a.ts": "export const a = 1\n" })
    const result = await readFile.execute({ path: "src/missing.ts" }, overProject(root, []))
    expect(result.output).toBe("The room's project has no file at `src/missing.ts`.")
  })

  test("returns a file past the tool's 64 KB output budget whole, up to the read cap", async () => {
    const text = "a".repeat(100_000)
    const root = await project({ "src/big.ts": text })
    const result = await readFile.execute({ path: "src/big.ts" }, overProject(root, ["src/big.ts"]))
    expect(result.output).toBe(text)
  })

  test("refuses a folder instead of reading it", async () => {
    const root = await project({ "src/a.ts": "export const a = 1\n" })
    const result = await readFile.execute({ path: "src" }, overProject(root, []))
    expect(result.output).toBe("`src` is a folder; read_file reads one file, so name one inside it.")
  })
})

describe("list_files", () => {
  test("names the watched paths, one per line, in the order the room set them", async () => {
    const root = await project({ "src/a.ts": "a\n", "docs/notes.md": "# notes\n" })
    const result = await listFiles.execute(
      {},
      overProject(root, ["docs/notes.md", "src/a.ts"]),
    )
    expect(result.output).toBe("docs/notes.md\nsrc/a.ts")
  })

  test("reads only this room's list", async () => {
    const root = await project({ "src/a.ts": "a\n" })
    const ctx = overProject(root, ["src/a.ts"])
    const other = {
      ...ctx,
      services: {
        ...ctx.services,
        watch: {
          ...ctx.services.watch,
          lists: async () => [
            { roomId: "room-1", watch: { roomId: "room-1", paths: ["src/a.ts"] } },
            { roomId: "room-2", watch: { roomId: "room-2", paths: ["src/other.ts"] } },
          ],
        },
      },
    }

    const result = await listFiles.execute({}, other)
    expect(result.output).toBe("src/a.ts")
  })

  test("names at most the entry cap of watched paths, and says it stopped", async () => {
    const root = await project({ "src/a.ts": "a\n" })
    const paths = Array.from({ length: MAX_TOOL_LIST_ENTRIES + 1 }, (_, index) => `src/${index}.ts`)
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
  test("finds a match with its path and line", async () => {
    const root = await project({ "src/a.ts": "const a = 1\nconst b = 2\n" })
    const result = await searchFiles.execute(
      { pattern: "const b" },
      overProject(root, ["src/a.ts"]),
    )
    expect(result.output).toBe("src/a.ts:2: const b = 2")
  })

  test("stays inside the watched files", async () => {
    const root = await project({ "src/a.ts": "const a = 1\n", "src/other.ts": "needle\n" })
    const result = await searchFiles.execute({ pattern: "needle" }, overProject(root, ["src/a.ts"]))
    expect(result.output).toBe("No watched file matches `needle`.")
  })

  test("skips a watch entry that names no readable file", async () => {
    const root = await project({ "src/a.ts": "needle\n" })
    const result = await searchFiles.execute(
      { pattern: "needle" },
      overProject(root, ["src/missing.ts", "src/a.ts"]),
    )
    expect(result.output).toBe("src/a.ts:1: needle")
  })

  test("says so when no watch entry names a readable file", async () => {
    const root = await project({ "src/a.ts": "needle\n" })
    const result = await searchFiles.execute(
      { pattern: "needle" },
      overProject(root, ["src/missing.ts"]),
    )
    expect(result.output).toBe("The watched entries name no file this capability can read.")
  })

  test("stops at the match cap, and the answer says it did", async () => {
    const text = Array.from({ length: MAX_TOOL_SEARCH_MATCHES + 20 }, () => "needle").join("\n")
    const root = await project({ "src/a.ts": text })
    const result = await searchFiles.execute(
      { pattern: "needle" },
      overProject(root, ["src/a.ts"]),
    )
    const lines = result.output.split("\n")
    expect(lines.length).toBe(MAX_TOOL_SEARCH_MATCHES + 1)
    expect(lines.at(-1)).toContain(`stopped after ${MAX_TOOL_SEARCH_MATCHES} matches`)
  })

  test("answers an invalid regular expression in words", async () => {
    const root = await project({ "src/a.ts": "a\n" })
    const result = await searchFiles.execute({ pattern: "(" }, overProject(root, ["src/a.ts"]))
    expect(result.output).toContain("`(` is not a valid regular expression:")
  })

  test("says so when the room watches nothing", async () => {
    const root = await project({ "src/a.ts": "a\n" })
    const result = await searchFiles.execute({ pattern: "a" }, overProject(root, []))
    expect(result.output).toBe("This room watches no files, so there is nothing to search.")
  })
})

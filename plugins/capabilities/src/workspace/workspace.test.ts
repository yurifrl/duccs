import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { MAX_TOOL_READ_BYTES, MAX_TOOL_SEARCH_MATCHES, type ToolContext } from "@duck/contracts"
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { callContext, fakeCore } from "../test-support"
import { edit, editParameters } from "./edit"
import { list, runList } from "./list"
import { read } from "./read"
import { runSearch, search } from "./search"
import { write, writeParameters } from "./write"

let root: string
let work: string
let skills: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "duck-workspace-"))
  work = join(root, "work")
  skills = join(root, "skills")
  await mkdir(work, { recursive: true })
  await mkdir(skills, { recursive: true })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})


/** A call's context with the two mounts these tests use; the rest is the fake core's defaults. */
function context(): ToolContext {
  return callContext(fakeCore(), { mounts: { "/work": work, "/skills": skills } })
}

describe("write, read and edit", () => {
  test("writes a file and its folders, reads it back, then edits a piece of it", async () => {
    const ctx = context()
    const wrote = await write.execute(
      { path: "/work/notes/day-1.md", content: "first draft\n" },
      ctx,
    )
    expect(wrote.output).toContain("wrote")
    expect(wrote.output).toContain("/work/notes/day-1.md")
    expect(await readFile(join(work, "notes/day-1.md"), "utf8")).toBe("first draft\n")

    const readBack = await read.execute({ path: "/work/notes/day-1.md" }, ctx)
    expect(readBack.output).toBe("first draft\n")

    const edited = await edit.execute(
      { path: "/work/notes/day-1.md", old: "draft", new: "final" },
      ctx,
    )
    expect(edited.output).toContain("edited /work/notes/day-1.md")
    expect(await readFile(join(work, "notes/day-1.md"), "utf8")).toBe("first final\n")
  })

  test("a write replaces the whole file, an empty one included", async () => {
    const ctx = context()
    await write.execute({ path: "/work/a.md", content: "one\ntwo\n" }, ctx)
    await write.execute({ path: "/work/a.md", content: "" }, ctx)
    const readBack = await read.execute({ path: "/work/a.md" }, ctx)
    expect(readBack.output).toBe("/work/a.md is empty.")
  })

  test("refuses an edit whose text appears twice unless replaceAll says every one", async () => {
    const ctx = context()
    await write.execute({ path: "/work/a.md", content: "a\na\n" }, ctx)

    const refused = await edit.execute({ path: "/work/a.md", old: "a", new: "b" }, ctx)
    expect(refused.output).toContain("more than once")
    expect(await readFile(join(work, "a.md"), "utf8")).toBe("a\na\n")

    const all = await edit.execute(
      { path: "/work/a.md", old: "a", new: "b", replaceAll: true },
      ctx,
    )
    expect(all.output).toContain("2 replacements")
    expect(await readFile(join(work, "a.md"), "utf8")).toBe("b\nb\n")
  })

  test("an edit whose text is absent changes nothing and says so", async () => {
    const ctx = context()
    await write.execute({ path: "/work/a.md", content: "kept\n" }, ctx)
    const missed = await edit.execute({ path: "/work/a.md", old: "gone", new: "new" }, ctx)
    expect(missed.output).toContain("does not contain")
    expect(await readFile(join(work, "a.md"), "utf8")).toBe("kept\n")
  })

  test("putting a $ in the new text does not expand a capture", async () => {
    const ctx = context()
    await write.execute({ path: "/work/a.md", content: "cost: X\n" }, ctx)
    await edit.execute({ path: "/work/a.md", old: "X", new: "$1.50" }, ctx)
    expect(await readFile(join(work, "a.md"), "utf8")).toBe("cost: $1.50\n")
  })

  test("edits nothing in a file it cannot write, and writes nothing either", async () => {
    const ctx = context()
    const wrote = await write.execute({ path: "/skills/notes.md", content: "x" }, ctx)
    expect(wrote.output).toContain("read-only")
    expect(wrote.output).toContain("/skills")

    const readBack = await read.execute({ path: "/skills/notes.md" }, ctx)
    expect(readBack.output).toContain("There is no /skills/notes.md")
  })
})

describe("mounts and paths", () => {
  test("refuses a write into a read-only mount and says why", async () => {
    const ctx = context()
    const refused = await write.execute({ path: "/skills/skill.md", content: "x" }, ctx)
    expect(refused.output).toBe("/skills is read-only.")
  })

  test("refuses a path that climbs out of its mount", async () => {
    const ctx = context()
    const refused = await write.execute(
      { path: "/work/../skills/escape.md", content: "x" },
      ctx,
    )
    expect(refused.output).toContain("leaves /work")

    const readBack = await read.execute({ path: "/work/../skills/escape.md" }, ctx)
    expect(readBack.output).toContain("leaves /work")
  })

  test("refuses a path that leaves its mount through a symlink", async () => {
    const ctx = context()
    // A project may carry links of its own; one pointing out of the mount is not an exit (§7).
    await symlink(skills, join(work, "door"))
    const refused = await write.execute({ path: "/work/door/escape.md", content: "x" }, ctx)
    expect(refused.output).toContain("leaves /work")
    expect(await readdir(skills)).toEqual([])
  })

  test("refuses a folder the duck was not given", async () => {
    const ctx = context()
    const refused = await read.execute({ path: "/etc/passwd" }, ctx)
    expect(refused.output).toContain("not inside a folder this duck has")
  })

  test("says so when no folder is mounted at all", async () => {
    const ctx = callContext(fakeCore())
    const refused = await read.execute({ path: "/work/a.md" }, ctx)
    expect(refused.output).toBe("This duck has no folders mounted.")
  })

  test("names a missing file in the line it returns", async () => {
    const ctx = context()
    const missing = await read.execute({ path: "/work/nope.md" }, ctx)
    expect(missing.output).toBe("There is no /work/nope.md.")
  })

  test("refuses a file above the read cap, naming the limit", async () => {
    await writeFile(join(work, "big.md"), "a".repeat(MAX_TOOL_READ_BYTES + 1))
    const refused = await read.execute({ path: "/work/big.md" }, context())
    expect(refused.output).toContain(`above the ${MAX_TOOL_READ_BYTES}`)
  })

  test("refuses a read of a folder, pointing at list", async () => {
    const ctx = context()
    const refused = await read.execute({ path: "/work" }, ctx)
    expect(refused.output).toBe("/work is a folder, not a file.")
  })
})

describe("list", () => {
  test("lists a folder's entries in name order, subfolders ending in /", async () => {
    const ctx = context()
    await mkdir(join(work, "docs"))
    await write.execute({ path: "/work/notes.md", content: "x" }, ctx)

    const listed = await list.execute({ path: "/work" }, ctx)
    expect(listed.output.split("\n")).toEqual(["docs/", "notes.md"])
  })

  test("lists the duck's folders when called with no path", async () => {
    const listed = await list.execute({}, context())
    expect(listed.output.split("\n")).toEqual(["/skills/", "/work/"])
  })

  test("stops a long folder at the entry cap, and the cut line says so", async () => {
    const ctx = context()
    for (const name of ["a.md", "b.md", "c.md"]) {
      await writeFile(join(work, name), "x")
    }

    const listed = await runList("/work", ctx.mounts, 2)
    expect(listed.output.split("\n")).toEqual([
      "a.md",
      "b.md",
      "[stopped after 2 entries; list a folder inside this one]",
    ])
  })

  test("says a folder is empty, and refuses one that is not there", async () => {
    const ctx = context()
    const empty = await list.execute({ path: "/work" }, ctx)
    expect(empty.output).toBe("/work is empty.")

    const missing = await list.execute({ path: "/work/nope" }, ctx)
    expect(missing.output).toBe("There is no /work/nope.")
  })
})

describe("search", () => {
  test("finds a line and answers with the file, the line number and the text", async () => {
    const ctx = context()
    await write.execute(
      { path: "/work/notes.md", content: "alpha\nTODO: fix the parser\nbeta\n" },
      ctx,
    )

    const found = await search.execute({ pattern: "TODO", path: "/work" }, ctx)
    expect(found.output.split("\n")).toEqual(["/work/notes.md:2: TODO: fix the parser"])
  })

  test("walks subfolders and answers line numbers from the file each matched", async () => {
    const ctx = context()
    await write.execute({ path: "/work/a.md", content: "one\nmatch\n" }, ctx)
    await write.execute({ path: "/work/deep/b.md", content: "match\nthree\n" }, ctx)

    const found = await search.execute({ pattern: "^match$", path: "/work" }, ctx)
    expect(found.output.split("\n")).toEqual(["/work/a.md:2: match", "/work/deep/b.md:1: match"])
  })

  test("says when nothing matches, and refuses a pattern that is not a regex", async () => {
    const ctx = context()
    await write.execute({ path: "/work/a.md", content: "nothing here\n" }, ctx)

    const none = await search.execute({ pattern: "zebra", path: "/work" }, ctx)
    expect(none.output).toBe("no line in /work matches zebra")

    const broken = await search.execute({ pattern: "(", path: "/work" }, ctx)
    expect(broken.output).toContain("regular expression")
  })

  test("stops at the match cap, and the answer says it did", async () => {
    const ctx = context()
    const text = Array.from({ length: MAX_TOOL_SEARCH_MATCHES + 50 }, () => "needle").join("\n")
    await write.execute({ path: "/work/a.md", content: text }, ctx)

    const found = await search.execute({ pattern: "needle", path: "/work" }, ctx)
    const lines = found.output.split("\n")
    expect(lines.length).toBe(MAX_TOOL_SEARCH_MATCHES + 1)
    expect(lines.at(-1)).toContain(`stopped after ${MAX_TOOL_SEARCH_MATCHES} matches`)
  })

  test("stops a scan at the file cap, so one huge folder cannot cost the turn", async () => {
    const ctx = context()
    await writeFile(join(work, "a.md"), "nothing\n")
    await writeFile(join(work, "b.md"), "nothing\n")
    await writeFile(join(work, "zz.md"), "needle\n")

    const found = await runSearch({ pattern: "needle", path: "/work" }, ctx.mounts, 2)
    expect(found.output).toContain("stopped after 2 files")
    expect(found.output).not.toContain("zz.md:1")
  })

  test("reads a binary file as not text instead of matching its bytes", async () => {
    const ctx = context()
    await write.execute({ path: "/work/a.bin", content: "TODO\u0000TODO" }, ctx)
    const found = await search.execute({ pattern: "TODO", path: "/work/a.bin" }, ctx)
    expect(found.output).toContain("is binary")
  })
})

describe("parameters", () => {
  test("want a path, and an edit wants text to match", () => {
    expect(writeParameters.safeParse({ path: "", content: "" }).success).toBe(false)
    expect(writeParameters.safeParse({ path: "/work/a.md", content: "" }).success).toBe(true)
    expect(editParameters.safeParse({ path: "/work/a.md", old: "", new: "x" }).success).toBe(false)
    expect(editParameters.safeParse({ path: "/work/a.md", old: "a", new: "b" }).success).toBe(true)
  })
})

test("workspace tools recheck read, write and revocation on every call", async () => {
  // A real /home/user/project sits under the virtual /home mount on Linux.
  // Use the test directory's parent to exercise the same overlap on any machine.
  const ctx = callContext(fakeCore(), { mounts: { [tmpdir()]: work } })
  const file = join(root, "example.zig")
  await writeFile(file, "original")
  const grant = { duckId: ctx.duckId, access: "read" as "read" | "write", context: false, wake: false }
  const project = { id: "zig", name: "zig", root, kind: "dir" as const, roomId: ctx.roomId, grants: [grant], watches: [] }
  const roots = [project]
  ctx.services.workspaces = { forDuck: async () => roots }
  expect((await read.execute({ path: file }, ctx)).output).toBe("original")
  expect((await write.execute({ path: file, content: "no" }, ctx)).output).toContain("read-only")
  expect(await readFile(file, "utf8")).toBe("original")
  grant.access = "write"
  await edit.execute({ path: file, old: "original", new: "edited" }, ctx)
  expect(await readFile(file, "utf8")).toBe("edited")
  roots.length = 0
  expect((await read.execute({ path: file }, ctx)).output).not.toContain("edited")
})

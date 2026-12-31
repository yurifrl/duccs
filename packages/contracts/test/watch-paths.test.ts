import { describe, expect, test } from "bun:test"
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"

import {
  isInternal,
  normalizeWatchPath,
  overlapsWorkspace,
  realOfDeepest,
  roomRules,
  roomsMatching,
  scanFiles,
  watchedPath,
  watchRules,
  workspacePath,
} from "../src/watch-paths"

/** A throwaway folder, removed when the test ends. */
function folder(tree: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "duck-paths-"))
  for (const [path, text] of Object.entries(tree)) {
    const absolute = join(root, path)
    mkdirSync(join(absolute, ".."), { recursive: true })
    writeFileSync(absolute, text)
  }
  return root
}

describe("normalizeWatchPath", () => {
  test("keeps an absolute path, flattening `..` and trimming trailing slashes", () => {
    expect(normalizeWatchPath("/work/notes/")).toBe("/work/notes")
    expect(normalizeWatchPath("/work/a/../b")).toBe("/work/b")
  })

  test("expands `~` to the home folder", () => {
    expect(normalizeWatchPath("~/notes.md")).toBe(join(homedir(), "notes.md"))
    expect(normalizeWatchPath("~")).toBe(homedir())
  })

  test("refuses an entry that names nothing on this computer", () => {
    expect(normalizeWatchPath("   ")).toBeUndefined()
    expect(normalizeWatchPath("/")).toBeUndefined()
    expect(normalizeWatchPath("src/a.ts")).toBeUndefined()
    expect(normalizeWatchPath("./src/")).toBeUndefined()
  })
})

describe("overlapsWorkspace", () => {
  function overlaps(rule: string, root: string, kind: "dir" | "file") {
    return overlapsWorkspace("/demo/" + rule, [{
      id: "w", root: "/demo/" + root, kind, roomId: "r", name: "demo", watches: [], grants: [],
    }])
  }

  test("a loose file uses the same exact glob and dot rules as the watcher", () => {
    expect(overlaps("*.zig", "main.zig", "file")).toBe(true)
    expect(overlaps("*.zig", "sub/main.zig", "file")).toBe(false)
    expect(overlaps("*.zig", ".secret.zig", "file")).toBe(false)
    expect(overlaps(".*.zig", ".secret.zig", "file")).toBe(true)
    expect(overlaps("**/*.{zig,h}", "src/[ab].c", "file")).toBe(false)
    expect(overlaps("**/*.{zig,h}", "src/[ab].zig", "file")).toBe(true)
  })

  test("a directory must admit a matching descendant, including files created later", () => {
    expect(overlaps("lib-*/**/*.zig", "app", "dir")).toBe(false)
    expect(overlaps("lib-*/**/*.zig", "lib-core", "dir")).toBe(true)
    expect(overlaps("lib-*/**/*.zig", "lib-core/deep/src", "dir")).toBe(true)
    expect(overlaps("lib-*/*.zig", "lib-core/deep", "dir")).toBe(false)
    expect(overlaps("src/*.zig", "src", "dir")).toBe(true)
    expect(overlaps("src/deep/file.c", "src", "dir")).toBe(true)
    expect(overlaps("**/lib-*/**", "app", "dir")).toBe(true)
    expect(overlaps("**/*", ".private", "dir")).toBe(false)
    expect(overlaps("{app,lib-*/src}/**/*.zig", "lib-c", "dir")).toBe(true)
    expect(overlaps("{app,lib-*/src}/**/*.zig", "test", "dir")).toBe(false)
  })
})

describe("watchRules", () => {
  test("a file entry matches that file and nothing beside it", () => {
    const rules = watchRules(["/work/a.md"])
    expect(rules.matches("/work/a.md")).toBe(true)
    expect(rules.matches("/work/b.md")).toBe(false)
    expect(rules.matches("/work/deep/a.md")).toBe(false)
  })

  test("identifies the original rule even when another glob shares its base", () => {
    const rules = watchRules(["/work/*.ts", "/work/*"])
    expect(rules.entry("/work/a.ts")).toBe("/work/*.ts")
    expect(rules.entry("/work/notes")).toBe("/work/*")
    expect(rules.entry("/elsewhere/a.ts")).toBeUndefined()
  })

  test("a folder entry matches its whole subtree, so a file inside it is watched", () => {
    const root = folder({ "notes/a.md": "a\n", "notes/deep/b.md": "b\n" })
    try {
      const rules = watchRules([join(root, "notes")])
      expect(rules.matches(join(root, "notes", "a.md"))).toBe(true)
      expect(rules.matches(join(root, "notes", "deep", "b.md"))).toBe(true)
      expect(rules.matches(join(root, "other.md"))).toBe(false)
      expect(rules.enclosing(join(root, "notes", "deep", "b.md"))).toBe(join(root, "notes"))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a folder entry does not match the folder itself, only what is inside it", () => {
    const root = folder({ "notes/a.md": "a\n" })
    try {
      const rules = watchRules([join(root, "notes")])
      expect(rules.matches(join(root, "notes"))).toBe(false)
      expect(rules.enclosing(join(root, "notes"))).toBeUndefined()
      expect(rules.matches(join(root, "notes", "a.md"))).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a glob entry matches what it names, and a read is contained in the glob's folder", () => {
    const rules = watchRules(["/work/**/*.md"])
    expect(rules.matches("/work/a.md")).toBe(true)
    expect(rules.matches("/work/deep/b.md")).toBe(true)
    expect(rules.matches("/work/deep/b.bin")).toBe(false)
    expect(rules.enclosing("/work/deep/b.md")).toBe("/work")
    expect(rules.enclosing("/work/deep/b.bin")).toBeUndefined()
  })

  test("a relative entry names nothing, because the core stores paths already absolute", () => {
    const rules = watchRules(["src/a.ts"])
    expect(rules.matches("/project/src/a.ts")).toBe(false)
    expect(rules.folders.size).toBe(0)
  })

  test("the folders a watcher is wanted on merge their recursion", () => {
    const root = folder({ "notes/a.md": "a\n" })
    try {
      const rules = watchRules([join(root, "*.md"), join(root, "notes")])
      expect([...rules.folders]).toEqual([
        [root, false],
        [join(root, "notes"), true],
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("roomRules", () => {
  test("an event names every room that watches it, in room order", () => {
    const root = folder({ "work/a.md": "a\n", "work/b.md": "b\n", "elsewhere/c.md": "c\n" })
    try {
      const work = join(root, "work")
      const elsewhere = join(root, "elsewhere")
      const rooms = roomRules([
        { roomId: "room", watch: { roomId: "room", paths: [`${work}/**`] } },
        { roomId: "other", watch: { roomId: "other", paths: [join(work, "a.md"), elsewhere] } },
      ])
      expect(roomsMatching(rooms, join(work, "a.md"))).toEqual(["room", "other"])
      expect(roomsMatching(rooms, join(work, "b.md"))).toEqual(["room"])
      expect(roomsMatching(rooms, join(elsewhere, "c.md"))).toEqual(["other"])
      expect(roomsMatching(rooms, join(root, "nothing"))).toEqual([])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("scanFiles", () => {
  test("walks a folder entry's subtree and a glob entry's matches, absolute and sorted", async () => {
    const root = folder({ "notes/a.md": "a\n", "notes/deep/b.md": "b\n", "other/c.md": "c\n" })
    try {
      const rules = watchRules([join(root, "notes"), join(root, "other/*.md")])
      expect(await scanFiles(rules, join(root, ".data"), 100)).toEqual([
        join(root, "notes", "a.md"),
        join(root, "notes", "deep", "b.md"),
        join(root, "other", "c.md"),
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("stops at the limit", async () => {
    const root = folder({ "notes/a.md": "a\n", "notes/b.md": "b\n", "notes/c.md": "c\n" })
    try {
      const rules = watchRules([join(root, "notes")])
      expect(await scanFiles(rules, join(root, ".data"), 2)).toHaveLength(2)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a folder that is not there yet names no file instead of failing", async () => {
    const rules = watchRules(["/tmp/duck-paths-does-not-exist-xyz/notes/**"])
    expect(await scanFiles(rules, "/tmp/duck-paths-data", 100)).toEqual([])
  })
})

describe("dot-named entries", () => {
  test("a folder entry skips what a scan skips, so a match and a scan agree", async () => {
    const root = folder({ "notes/.env": "A=1\n", "notes/deep/.keep": "", "notes/a.md": "a\n" })
    try {
      const rules = watchRules([join(root, "notes")])
      const rooms = roomRules([
        { roomId: "r", watch: { roomId: "r", paths: [join(root, "notes")] } },
      ])

      expect(await scanFiles(rules, join(root, ".data"), 100)).toEqual([
        join(root, "notes", "a.md"),
      ])
      expect(roomsMatching(rooms, join(root, "notes", ".env"))).toEqual([])
      expect(rules.matches(join(root, "notes", "deep", ".keep"))).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("an entry that spells out the dot it wants is watched", async () => {
    const root = folder({ "notes/.env": "A=1\n", "notes/.config/x.md": "x\n" })
    try {
      const rules = watchRules([join(root, "notes/.env"), join(root, "notes/.config/*.md")])
      expect(await scanFiles(rules, join(root, ".data"), 100)).toEqual([
        join(root, "notes", ".config", "x.md"),
        join(root, "notes", ".env"),
      ])
      expect(rules.matches(join(root, "notes", ".env"))).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("scanFiles and the data folder", () => {
  test("a folder entry that covers the data folder records nothing inside it", async () => {
    const root = folder({ "notes/a.md": "a\n", "notes/.data/duck.db": "sqlite" })
    try {
      const dataDir = join(root, "notes", ".data")
      expect(await scanFiles(watchRules([join(root, "notes")]), dataDir, 100)).toEqual([
        join(root, "notes", "a.md"),
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("watchedPath", () => {
  test("workspace hard links stay direct, while a symlink to either name is refused", async () => {
    const root = realpathSync(folder({ "src/a": "before" }))
    try {
      const first = join(root, "src/a")
      const second = join(root, "b")
      const data = join(root, ".data")
      linkSync(first, second)
      symlinkSync(first, join(root, "link"))
      symlinkSync(join(root, "src"), join(root, "alias"))
      const check = (path: string) => workspacePath({ kind: "dir", root }, path, data)
      expect(await Promise.all([check(first), check(second)])).toEqual([
        { absolute: first }, { absolute: second },
      ])
      expect(await check(join(root, "link"))).toHaveProperty("refusal")
      expect(await check(join(root, "alias/a"))).toHaveProperty("refusal")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a regular file appearing during lookup is allowed, a dangling link is refused", async () => {
    const root = realpathSync(folder())
    try {
      const path = join(root, "new.ts")
      const link = join(root, "link.ts")
      symlinkSync(join(root, "absent.ts"), link)
      const check = (name: string) => workspacePath({ kind: "dir", root }, name, join(root, ".data"))
      const pending = check(path)
      writeFileSync(path, "created")
      expect(await pending).toEqual({ absolute: path })
      expect(await check(link)).toHaveProperty("refusal")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("resolves the real ancestor of a missing path through a folder alias", async () => {
    const root = realpathSync(folder({ "source/a": "" }))
    try {
      const alias = join(root, "alias")
      const source = join(root, "source")
      symlinkSync(source, alias)
      expect(await realOfDeepest(join(alias, "new", "a.ts"))).toEqual({ path: alias, real: source })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("opens a file inside a folder entry that exists", async () => {
    const root = folder({ "notes/a.md": "a\n" })
    try {
      const rules = watchRules([join(root, "notes")])
      expect(await watchedPath(rules, join(root, ".data"), join(root, "notes", "a.md"))).toEqual({
        absolute: join(root, "notes", "a.md"),
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("refuses `..` that walks out of the entry, because the path is resolved first", async () => {
    const root = folder({ "notes/a.md": "a\n", "secret.txt": "SECRET" })
    try {
      const rules = watchRules([join(root, "notes")])
      const opened = await watchedPath(
        rules,
        join(root, ".data"),
        `${root}/notes/../secret.txt`,
      )
      expect("refusal" in opened && opened.refusal).toContain("is not watched here")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("refuses the app's own data folder even when a parent folder is watched", async () => {
    const root = folder({ "notes/a.md": "a\n", "notes/.data/duck.db": "sqlite" })
    try {
      const dataDir = join(root, "notes", ".data")
      const rules = watchRules([join(root, "notes")])
      const opened = await watchedPath(rules, dataDir, join(dataDir, "duck.db"))
      expect("refusal" in opened && opened.refusal).toContain("app's own data folder")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("refuses a link inside the entry that leads out of it", async () => {
    const root = folder({ "notes/a.md": "a\n", "secret.txt": "SECRET" })
    try {
      symlinkSync(join(root, "secret.txt"), join(root, "notes", "link.txt"))
      const rules = watchRules([join(root, "notes")])
      const opened = await watchedPath(
        rules,
        join(root, ".data"),
        join(root, "notes", "link.txt"),
      )
      expect("refusal" in opened && opened.refusal).toContain("through a link")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("refuses a path that is not full", async () => {
    const root = folder({ "notes/a.md": "a\n" })
    try {
      const rules = watchRules([join(root, "notes")])
      const opened = await watchedPath(rules, join(root, ".data"), "notes/a.md")
      expect("refusal" in opened && opened.refusal).toContain("is not a full path")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("isInternal", () => {
  test("names the app's own data folder and what is under it, and nothing else", () => {
    const dataDir = join(homedir(), "Library", "Application Support", "DUCC")
    expect(isInternal(dataDir, dataDir)).toBe(true)
    expect(isInternal(dataDir, join(dataDir, "duck.db"))).toBe(true)
    expect(isInternal(dataDir, join(dataDir, "rooms", "a.json"))).toBe(true)
    expect(isInternal(dataDir, `${dataDir}-old/duck.db`)).toBe(false)
    expect(isInternal(dataDir, join(homedir(), "notes.md"))).toBe(false)
  })
})

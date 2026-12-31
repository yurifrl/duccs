import { describe, expect, spyOn, test } from "bun:test"
import {
  existsSync, linkSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync,
  symlinkSync, writeFileSync,
} from "node:fs"
import { type FileHandle, open } from "node:fs/promises"
import { join } from "node:path"

import { MAX_EDIT_FILE_BYTES } from "@duck/contracts"
import { fileAccess, watchRules } from "@duck/contracts/watch-paths"

import { CommandRefusedError } from "./client/commands"
import { openFileWriter, readWatchedFile } from "./files"
import { createWriteOrder } from "./storage/write-order"
import { tempProject, waitFor } from "./testing"

/** One throwaway tree with a watched folder, a file beside it, and the app's own data folder. */
function tree() {
  const project = tempProject()
  const work = join(project.root, "work")
  mkdirSync(join(work, "src"), { recursive: true })
  writeFileSync(join(work, "src/a.ts"), "export const a = 1\n")
  writeFileSync(join(project.root, "secret.txt"), "SECRET\n")
  mkdirSync(join(project.root, ".data"))
  writeFileSync(join(project.root, ".data/duck.db"), "sqlite")
  const dataDir = join(project.root, ".data")
  return { root: project.root, work, dataDir, save: openFileWriter(dataDir), done: project.done }
}

function expectSaves(results: readonly PromiseSettledResult<unknown>[], count: number) {
  for (const result of results) {
    if (result.status === "rejected") expect(result.reason.message).toContain("Changed on disk")
  }
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(count)
}

describe("the editor's file commands (§10)", () => {
  test("create and save both protect changes already on disk", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const path = join(place.work, "pool.zig")
      const save = (text: string, expected: string | null) =>
        place.save(path, text, rules, expected)
      await save("original", null)
      await expect(save("", null)).rejects.toThrow()
      await save("draft", "original")
      writeFileSync(path, "external")
      await expect(save("replacement", "draft")).rejects.toThrow("Changed on disk")
      expect(readFileSync(path, "utf8")).toBe("external")
    } finally {
      place.done()
    }
  })

  test("a second name waits for the compared write and then sees its new bytes", async () => {
    const place = tree()
    const release = Promise.withResolvers<void>()
    try {
      const rules = watchRules([place.work])
      const path = join(place.work, "src/a.ts")
      const alias = join(place.work, "alias.ts")
      linkSync(path, alias)
      const expected = readFileSync(path, "utf8")
      const turn = createWriteOrder()
      let admitted = 0
      let writing = false
      const save = openFileWriter(place.dataDir, (keys, write) => {
        const result = turn(keys, write)
        admitted++
        return result
      }, async (...args) => {
        const handle = await open(...args)
        const write = handle.writeFile.bind(handle)
        handle.writeFile = async (...input) => {
          writing = true
          await release.promise
          await write(...input)
        }
        return handle
      })

      const first = save(path, "π", rules, expected)
      await waitFor(() => writing, "the write after comparing the base")
      const second = save(alias, "second", rules, expected)
      await waitFor(() => admitted === 2, "the other hard link to queue")
      release.resolve()
      const [one, two] = await Promise.allSettled([first, second])
      expect(one).toEqual({ status: "fulfilled", value: { path, bytes: 2 } })
      expect(two).toMatchObject({
        status: "rejected",
        reason: expect.objectContaining({ message: expect.stringContaining("Changed on disk") }),
      })
      expect(readFileSync(alias, "utf8")).toBe("π")
    } finally {
      release.resolve()
      place.done()
    }
  })

  test("exclusive creates through two names for a missing path have one winner", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const alias = join(place.work, "alias")
      symlinkSync(join(place.work, "src"), alias)
      const path = join(place.work, "src/new/name.ts")
      const results = await Promise.allSettled([
        place.save(path, "one", rules, null),
        place.save(join(alias, "new/name.ts"), "other", rules, null),
      ])
      expectSaves(results, 1)
      expect(readFileSync(path, "utf8")).toBe(results[0].status === "fulfilled" ? "one" : "other")
    } finally {
      place.done()
    }
  })

  test("empty files can be created, filled and cleared through their original base", async () => {
    const place = tree()
    try {
      const path = join(place.work, "empty.ts")
      const rules = watchRules([place.work])
      await place.save(path, "", rules, null)
      await place.save(path, "filled", rules, "")
      expect(readFileSync(path, "utf8")).toBe("filled")
      await place.save(path, "", rules, "filled")
      expect(readFileSync(path, "utf8")).toBe("")
      await expect(place.save(path, "duplicate", rules, null)).rejects.toThrow("Changed on disk")
    } finally {
      place.done()
    }
  })

  test("a dangling alias never sees an empty file during an exclusive create", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const path = join(place.work, "new.ts")
      const alias = join(place.work, "alias.ts")
      symlinkSync(path, alias)
      const order = createWriteOrder()
      const byAlias = openFileWriter(place.dataDir, order)
      const save = openFileWriter(place.dataDir, (keys, write) => order(keys, async () => {
        const result = await write()
        // The next writer can start resolving the name once this turn ends.
        expect(readdirSync(place.work).sort()).toEqual(["alias.ts", "new.ts", "src"])
        return result
      }), async (...args) => {
        const handle = await open(...args)
        const write = handle.writeFile.bind(handle)
        handle.writeFile = async (...input) => {
          await expect(byAlias(alias, "other", rules, "")).rejects.toThrow(CommandRefusedError)
          await write(...input)
        }
        return handle
      })
      await save(path, "created", rules, null)
      expect(readFileSync(alias, "utf8")).toBe("created")
      await expect(byAlias(alias, "other", rules, "")).rejects.toThrow("Changed on disk")
    } finally {
      place.done()
    }
  })

  test.each(["revoked", "failed", "occupied"])("exclusive create (%s) leaves no partial file", async (reason) => {
    const place = tree()
    try {
      const path = join(place.work, "new.ts")
      const grant = new AbortController()
      const rules = watchRules([place.work])
      const save = openFileWriter(place.dataDir, createWriteOrder(), async (...args) => {
        const handle = await open(...args)
        if (reason === "revoked") grant.abort(new CommandRefusedError("revoked"))
        if (reason === "failed") handle.writeFile = async () => { throw new Error("failed") }
        if (reason === "occupied") {
          const write = handle.writeFile.bind(handle)
          handle.writeFile = async (...input) => {
            await write(...input)
            writeFileSync(path, "outside", { flag: "wx" })
          }
        }
        return handle
      })
      const request = save(path, "draft", rules, null, async () => grant.signal)
      await expect(request).rejects.toThrow(reason === "occupied" ? "Changed on disk" : reason)
      if (reason === "occupied") {
        expect(readFileSync(path, "utf8")).toBe("outside")
      } else {
        expect(readdirSync(place.work)).toEqual(["src"])
        await place.save(path, "fresh", rules, null)
        expect(readFileSync(path, "utf8")).toBe("fresh")
      }
      expect(readdirSync(place.work).sort()).toEqual(["new.ts", "src"])
    } finally {
      place.done()
    }
  })

  test.each(["replace", "modify"])("temporary file change (%s) cannot publish other bytes", async (change) => {
    const place = tree()
    try {
      const path = join(place.work, "new.ts")
      const rules = watchRules([place.work])
      let staged = ""
      const save = openFileWriter(place.dataDir, createWriteOrder(), async (...args) => {
        const handle = await open(...args)
        staged = String(args[0])
        const write = handle.writeFile.bind(handle)
        handle.writeFile = async (...input) => {
          await write(...input)
          if (change === "replace") renameSync(staged, path + ".moved")
          writeFileSync(staged, "outside")
        }
        return handle
      })
      await expect(save(path, "draft", rules, null)).rejects.toThrow("Changed on disk")
      expect(readdirSync(place.work)).not.toContain("new.ts")
      if (change === "replace") expect(readFileSync(staged, "utf8")).toBe("outside")
      else expect(readdirSync(place.work)).toEqual(["src"])
    } finally {
      place.done()
    }
  })

  test("names differing only by case share a key exactly when the volume does", async () => {
    const place = tree()
    try {
      const root = realpathSync(place.work)
      const rules = fileAccess([], [{
        roomId: "r", id: "w", name: "work", root, kind: "dir", watches: [], grants: [],
      }])
      const folder = join(root, "a")
      mkdirSync(folder)
      const other = join(root, "A")
      const independent = !existsSync(other)
      // Both spellings resolve to the same folder on either volume.
      if (independent) symlinkSync("a", other)
      const names = ["New.ts", "new.ts"].map((name) => join(folder, name))
      const keys = new Set<string>()
      const order = createWriteOrder()
      let completed = false
      const save = openFileWriter(place.dataDir, (reserved, write) => {
        const first = keys.size === 0
        keys.add(reserved[0]!)
        return order(reserved, async () => {
          if (independent && first) await waitFor(() => completed, "the independent save")
          const result = await write()
          completed = true
          return result
        })
      })
      const results = await Promise.allSettled(names.map((name) => save(name, name, rules, null)))
      const count = independent ? 2 : 1
      expectSaves(results, count)
      expect(keys.size).toBe(count)
      expect(new Set(names.map((name) => statSync(name, { bigint: true }).ino)).size).toBe(count)

      const updates = await Promise.allSettled(names.map((name) =>
        place.save(name, "updated " + name, rules, readFileSync(name, "utf8")),
      ))
      expectSaves(updates, count)
    } finally {
      place.done()
    }
  })

  test("a file removed while waiting reports a conflict and is not recreated", async () => {
    const place = tree()
    try {
      const path = join(place.work, "src/a.ts")
      const rules = watchRules([place.work])
      const original = readFileSync(path, "utf8")
      const save = openFileWriter(place.dataDir, (_keys, write) => {
        renameSync(path, path + ".moved")
        return write()
      })
      await expect(save(path, "draft", rules, original)).rejects.toThrow("Changed on disk")
      expect(readdirSync(join(place.work, "src"))).toEqual(["a.ts.moved"])
      expect(readFileSync(path + ".moved", "utf8")).toBe(original)
    } finally {
      place.done()
    }
  })

  test("replacement while waiting releases the old identity and checks the new one", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const path = join(place.work, "src/a.ts")
      const original = readFileSync(path, "utf8")
      const keys: string[][] = []
      const order = createWriteOrder()
      const save = openFileWriter(place.dataDir, (reserved, write) => order(reserved, async () => {
        keys.push([...reserved])
        if (keys.length === 1) {
          renameSync(path, path + ".old")
          writeFileSync(path, original)
        }
        return write()
      }))
      await save(path, "on the replacement", rules, original)
      expect(keys).toHaveLength(2)
      expect(keys[0]).not.toEqual(keys[1])
      expect(readFileSync(path + ".old", "utf8")).toBe(original)
      expect(readFileSync(path, "utf8")).toBe("on the replacement")
    } finally {
      place.done()
    }
  })

  for (const change of ["modification", "replacement"]) {
    test(`an external ${change} before completion prevents a false success`, async () => {
      const place = tree()
      try {
        const path = join(place.work, "src/a.ts")
        const rules = watchRules([place.work])
        const save = openFileWriter(place.dataDir, createWriteOrder(), async (...args) => {
          const handle = await open(...args)
          const truncate = handle.truncate.bind(handle)
          handle.truncate = async (length) => {
            await truncate(length)
            if (change === "replacement") renameSync(path, path + ".old")
            writeFileSync(path, "external")
          }
          return handle
        })
        const result = save(path, "draft", rules, readFileSync(path, "utf8"))
        await expect(result).rejects.toThrow("Changed on disk")
        expect(readFileSync(path, "utf8")).toBe("external")
      } finally {
        place.done()
      }
    })
  }

  test("revocation during the base read closes the handle without starting a write", async () => {
    const place = tree()
    const release = Promise.withResolvers<void>()
    try {
      const path = join(place.work, "src/a.ts")
      const rules = watchRules([place.work])
      const before = readFileSync(path, "utf8")
      const grant = new AbortController()
      let reading = false
      const handles: FileHandle[] = []
      const save = openFileWriter(place.dataDir, createWriteOrder(), async (...args) => {
        const handle = await open(...args)
        handles.push(handle)
        const read = handle.read
        spyOn(handle, "read").mockImplementationOnce(async (...input) => {
          reading = true
          await release.promise
          return Reflect.apply(read, handle, input)
        })
        return handle
      })

      const request = save(path, "denied", rules, before, async () => grant.signal)
      await waitFor(() => reading, "the editor's base read")
      grant.abort(new CommandRefusedError("access revoked"))
      release.resolve()
      await expect(request).rejects.toThrow("access revoked")
      expect(handles[0]!.fd).toBe(-1)
      expect(readFileSync(path, "utf8")).toBe(before)
    } finally {
      release.resolve()
      place.done()
    }
  })

  for (const failure of ["writeFile", "truncate", "replacement"] as const) {
    test(`${failure} failure releases all handles and reservations`, async () => {
      const place = tree()
      try {
        const path = join(place.work, "src/a.ts")
        const rules = watchRules([place.work])
        const before = readFileSync(path, "utf8")
        const handles: FileHandle[] = []
        let failing = true
        const save = openFileWriter(place.dataDir, createWriteOrder(), async (...args) => {
          if (failing && failure === "replacement") {
            if (handles.length > 3) throw new Error("unbounded retry")
            renameSync(path, path + "." + handles.length)
            writeFileSync(path, before)
          }
          const handle = await open(...args)
          handles.push(handle)
          if (failing && failure !== "replacement") {
            handle[failure] = async () => { throw new Error("disk failure") }
          }
          return handle
        })

        const expected = failure === "replacement" ? "Changed on disk" : "disk failure"
        await expect(save(path, "new", rules, before)).rejects.toThrow(expected)
        expect(handles).toHaveLength(failure === "replacement" ? 3 : 1)
        expect(handles.every((handle) => handle.fd === -1)).toBe(true)
        failing = false
        await save(path, "recovered", rules, readFileSync(path, "utf8"))
        expect(readFileSync(path, "utf8")).toBe("recovered")
      } finally {
        place.done()
      }
    })
  }

  test("a truncated base, oversized save or invalid text cannot modify the target", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const path = join(place.work, "src/a.ts")
      const base = "a".repeat(MAX_EDIT_FILE_BYTES)
      writeFileSync(path, base + "b")
      await expect(place.save(path, "draft", rules, base)).rejects.toThrow("Changed on disk")
      await expect(place.save(path, base + "π", rules)).rejects.toThrow("at most")
      await expect(place.save(path, "\0", rules)).rejects.toThrow("UTF-8")
      expect(readFileSync(path, "utf8")).toBe(base + "b")
    } finally {
      place.done()
    }
  })

  test("refuses binary content instead of decoding it into a draft", async () => {
    const place = tree()
    try {
      const path = join(place.work, "binary")
      writeFileSync(path, Buffer.from([0, 255]))
      await expect(readWatchedFile(path, watchRules([place.work]), place.dataDir)).rejects.toThrow("UTF-8")
    } finally {
      place.done()
    }
  })

  test("saves and reads back a file inside a watched folder", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const path = join(place.work, "notes/day-1.md")
      const saved = await place.save(path, "hello\n", rules)
      expect(saved).toEqual({ path, bytes: 6 })
      expect(readFileSync(path, "utf8")).toBe("hello\n")
      expect(await readWatchedFile(path, rules, place.dataDir)).toEqual({
        path,
        fileId: expect.stringMatching(/^file:\d+:\d+$/),
        text: "hello\n",
        truncated: false,
      })
    } finally {
      place.done()
    }
  })

  test("refuses a save whose path walks out of the watched folder with `..`", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const escaped = `${place.work}/src/../../escaped.txt`
      await expect(place.save(escaped, "pwned\n", rules)).rejects.toThrow(
        CommandRefusedError,
      )
      expect(() => readFileSync(join(place.root, "escaped.txt"))).toThrow()
    } finally {
      place.done()
    }
  })

  test("refuses a read whose path walks out of the watched folder with `..`", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const escaped = `${place.work}/src/../../secret.txt`
      await expect(readWatchedFile(escaped, rules, place.dataDir)).rejects.toThrow(
        "is not watched here, so nothing reads or saves it",
      )
    } finally {
      place.done()
    }
  })

  test("refuses a save into the app's own data folder, watched or not", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.root])
      const database = join(place.dataDir, "duck.db")
      await expect(place.save(database, "clobbered\n", rules)).rejects.toThrow(
        "is inside the app's own data folder, which nothing here reads or saves",
      )
      expect(readFileSync(database, "utf8")).toBe("sqlite")
      await expect(readWatchedFile(database, rules, place.dataDir)).rejects.toThrow(
        CommandRefusedError,
      )
    } finally {
      place.done()
    }
  })

  test("refuses a watched path that reaches a file outside through a link", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const link = join(place.work, "escape.txt")
      symlinkSync(join(place.root, "secret.txt"), link)
      await expect(readWatchedFile(link, rules, place.dataDir)).rejects.toThrow(
        "through a link",
      )
    } finally {
      place.done()
    }
  })

  test("refuses a path that is not absolute", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      await expect(readWatchedFile("src/a.ts", rules, place.dataDir)).rejects.toThrow(
        "is not a full path",
      )
    } finally {
      place.done()
    }
  })
})

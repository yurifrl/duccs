import { describe, expect, test } from "bun:test"

import type { WatchEntry } from "@duck/contracts"

import { keyPlanOf, watchRowsOf } from "./watch-tree"

const HOME = "/Users/you"

/** One entry as the core answers it: what it names, its kind, and the files it covers (§4, §6). */
function entry(overrides: Partial<WatchEntry> & Pick<WatchEntry, "path">): WatchEntry {
  const folder = overrides.path.split("/").slice(0, -1).join("/")
  const kind = overrides.kind ?? "file"
  const files = kind === "file" ? [{ path: overrides.path }] : []
  return { kind, folder, files, total: files.length, ...overrides }
}

/** The labels the panel draws, in the order it draws them, with how deep each one sits (§6). */
function drawn(entries: readonly WatchEntry[], closed: readonly string[] = []): string[] {
  return watchRowsOf(entries, closed, HOME).map((row) => `${row.level}:${row.label}`)
}

describe("the files panel's tree", () => {
  test("the top row is the deepest folder the entries share, and every row below it is a level deeper (§6)", () => {
    expect(
      drawn([
        entry({ path: `${HOME}/src/duck/main.go` }),
        entry({
          path: `${HOME}/src/duck/internal`,
          kind: "folder",
          files: [{ path: `${HOME}/src/duck/internal/limits.go` }],
          total: 5,
        }),
        entry({ path: `${HOME}/src/duck/cmd/**`, kind: "glob" }),
      ]),
    ).toEqual([
      "1:~/src/duck",
      "2:cmd/",
      "3:**",
      "2:internal/",
      "3:limits.go",
      "3:+ 4 more",
      "2:main.go",
    ])
  })

  test("a folder on the path that is not watched is a label row with an arrow, and its chains collapse (§6)", () => {
    const rows = watchRowsOf(
      [entry({ path: `${HOME}/a/b/c/x.go` }), entry({ path: `${HOME}/a/d/y.go` })],
      [],
      HOME,
    )

    expect(rows.map((row) => [row.level, row.label, row.remove === undefined])).toEqual([
      [1, "~/a", true],
      [2, "b/c/", true],
      [3, "x.go", false],
      [2, "d/", true],
      [3, "y.go", false],
    ])
    expect(rows.every((row) => row.opens === (row.level < 3))).toBe(true)
  })

  test("a row shows its own name only: no path is printed twice (§6)", () => {
    const rows = watchRowsOf(
      [
        entry({ path: `${HOME}/src/duck/main.go` }),
        entry({
          path: `${HOME}/src/duck/internal`,
          kind: "folder",
          files: [{ path: `${HOME}/src/duck/internal/a.go` }],
          total: 5,
        }),
        entry({ path: `${HOME}/src/duck/cmd/**`, kind: "glob" }),
      ],
      [],
      HOME,
    )

    const labels = rows.map((row) => row.label)
    // The one row that carries a `~/` path is the top one; below it, a row names itself only.
    expect(labels[0]).toBe("~/src/duck")
    expect(labels.filter((label) => label.includes("/")).slice(1)).toEqual(["cmd/", "internal/"])
    expect(labels).toContain("main.go")
    expect(labels).toContain("+ 4 more")
  })

  test("a closed row draws no children, and its arrow says so (§6)", () => {
    expect(
      drawn(
        [entry({ path: `${HOME}/src/duck/main.go` }), entry({ path: `${HOME}/src/duck/internal` })],
        [`${HOME}/src/duck`],
      ),
    ).toEqual(["1:~/src/duck"])

    const [root] = watchRowsOf([entry({ path: `${HOME}/src/duck/main.go` })], [`${HOME}/src/duck`], HOME)
    expect(root?.open).toBe(false)
    expect(root?.opens).toBe(true)
  })

  test("the keys walk the tree, open and close it, and remove what they land on (§6)", () => {
    const rows = watchRowsOf(
      [
        entry({ path: `${HOME}/a/b/c/x.go` }),
        entry({ path: `${HOME}/a/d/y.go` }),
        entry({ path: `${HOME}/a/d`, kind: "folder", files: [], total: 2 }),
      ],
      [],
      HOME,
    )
    const at = (label: string): string => {
      const row = rows.find((one) => one.label === label)
      if (row === undefined) throw new Error(`no row ${label}`)
      return row.key
    }

    expect(keyPlanOf(rows, at("~/a"), "ArrowDown")).toEqual({ focus: at("b/c/") })
    expect(keyPlanOf(rows, at("b/c/"), "ArrowUp")).toEqual({ focus: at("~/a") })
    expect(keyPlanOf(rows, at("b/c/"), "ArrowRight")).toEqual({ focus: at("x.go") })
    expect(keyPlanOf(rows, at("b/c/"), "ArrowLeft")).toEqual({ toggle: `${HOME}/a/b/c` })
    expect(keyPlanOf(rows, at("x.go"), "ArrowLeft")).toEqual({ focus: at("b/c/") })
    expect(keyPlanOf(rows, at("x.go"), "Delete")).toEqual({ remove: `${HOME}/a/b/c/x.go` })
    expect(keyPlanOf(rows, at("x.go"), "Backspace")).toEqual({ remove: `${HOME}/a/b/c/x.go` })
    // A folder that is watched and holds files is one row: it opens, and it removes.
    expect(keyPlanOf(rows, at("d/"), "ArrowRight")).toEqual({ focus: at("y.go") })
    expect(keyPlanOf(rows, at("d/"), "Delete")).toEqual({ remove: `${HOME}/a/d` })
    expect(keyPlanOf(rows, at("d/"), "ArrowLeft")).toEqual({ toggle: `${HOME}/a/d` })
    // A label row has nothing to remove; Left on the open top row closes it, as any tree does.
    expect(keyPlanOf(rows, at("~/a"), "Delete")).toEqual({})
    expect(keyPlanOf(rows, at("~/a"), "ArrowLeft")).toEqual({ toggle: `${HOME}/a` })
    expect(keyPlanOf(rows, undefined, "ArrowDown")).toEqual({})
  })

  test("a folder that is watched takes the folder's own row, not one beside it (§6)", () => {
    const rows = watchRowsOf(
      [
        entry({ path: `${HOME}/a/b/c/x.go` }),
        entry({
          path: `${HOME}/a/b/c`,
          kind: "folder",
          files: [{ path: `${HOME}/a/b/c/x.go` }],
          total: 1,
        }),
      ],
      [],
      HOME,
    )

    expect(rows.map((row) => [row.level, row.label, row.remove?.path])).toEqual([
      [1, "~/a/b", undefined],
      [2, "c/", `${HOME}/a/b/c`],
      [3, "x.go", `${HOME}/a/b/c/x.go`],
    ])
  })
})

import { describe, expect, test } from "bun:test"
import { renderToString } from "react-dom/server"
import type { WatchEntry } from "@duck/contracts"

import { UiProvider } from "../provider"
import { FilesTree } from "./FilesTree"

const HOME = "/Users/you"
const NOOP = () => undefined

function markup(entries: readonly WatchEntry[]): string {
  return renderToString(
    <UiProvider>
      <FilesTree entries={entries} home={HOME} onRemove={NOOP} />
    </UiProvider>,
  )
}

const ENTRIES: WatchEntry[] = [
  {
    path: `${HOME}/src/duck/main.go`,
    kind: "file",
    folder: `${HOME}/src/duck`,
    files: [{ path: `${HOME}/src/duck/main.go` }],
    total: 1,
  },
  {
    path: `${HOME}/src/duck/notes`,
    kind: "folder",
    folder: `${HOME}/src/duck`,
    files: [{ path: `${HOME}/src/duck/notes/loop.md` }],
    total: 4,
  },
]

describe("the files tab", () => {
  test("heads the card with the shared folder and how many entries are watched (§6)", () => {
    const drawn = markup(ENTRIES)
    expect(drawn).toContain("~/src/duck")
    expect(drawn).toContain("2 watched")
  })

  test("draws one tree row per entry and per file it covers, each with its level (§6)", () => {
    const drawn = markup(ENTRIES)
    expect(drawn.match(/role="treeitem"/g)).toHaveLength(4)
    expect(drawn.match(/aria-level="1"/g)).toHaveLength(2)
    expect(drawn.match(/aria-level="2"/g)).toHaveLength(2)
    expect(drawn).toContain("4 files")
    expect(drawn).toContain("+ 3 more")
  })

  test("gives a remove control to what is watched and to nothing inside it (§6)", () => {
    const drawn = markup(ENTRIES)
    expect(drawn.match(/aria-label="stop watching [^"]+"/g)).toEqual([
      `aria-label="stop watching ${HOME}/src/duck/notes"`,
      `aria-label="stop watching ${HOME}/src/duck/main.go"`,
    ])
  })

  test("distinguishes a missing path from an available file", () => {
    expect(markup([{ path: "/gone.cpp", kind: "file", folder: "/", total: 0, files: [] }])).toContain("Missing")
  })

  test("says in one line that nothing is watched (§6)", () => {
    const drawn = markup([])
    expect(drawn).toContain("No watched files")
    expect(drawn).not.toContain('role="tree"')
  })
})

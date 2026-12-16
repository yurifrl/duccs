import { describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import { renderToString as renderReact } from "react-dom/server"

import type { WatchEntry } from "@duck/contracts"

import { UiProvider } from "../provider"
import { WatchPanel, type WatchPanelProps } from "./WatchPanel"

const HOME = "/Users/you"

/** One entry as the core answers it: what it names, its kind, and the files it covers (§4, §6). */
function entry(overrides: Partial<WatchEntry> & Pick<WatchEntry, "path">): WatchEntry {
  const folder = overrides.path.split("/").slice(0, -1).join("/")
  const kind = overrides.kind ?? "file"
  const files = kind === "file" ? [{ path: overrides.path }] : []
  return { kind, folder, files, total: files.length, ...overrides }
}

const ENTRIES: WatchEntry[] = [
  entry({ path: `${HOME}/src/duck/main.go`, folder: `${HOME}/src/duck` }),
  entry({
    path: `${HOME}/src/duck/internal`,
    folder: `${HOME}/src/duck`,
    kind: "folder",
    files: [{ path: `${HOME}/src/duck/internal/limits.go` }],
    total: 5,
  }),
  entry({
    path: `${HOME}/src/duck/cmd/**`,
    folder: `${HOME}/src/duck/cmd`,
    kind: "glob",
    files: [{ path: `${HOME}/src/duck/cmd/duck/main.go` }],
    total: 1,
  }),
]

function props(overrides: Partial<WatchPanelProps> = {}): WatchPanelProps {
  return {
    roomName: "one-pass",
    entries: ENTRIES,
    home: HOME,
    picking: false,
    onComplete: async () => [],
    onAdd: () => {},
    onRemove: () => {},
    onPick: () => {},
    onClose: () => {},
    ...overrides,
  }
}

function render(node: ReactNode): string {
  return renderReact(<UiProvider>{node}</UiProvider>)
}

describe("the files panel's tree", () => {
  test("it is a tree: one top row for the folder the entries share, and rows one level lower inside it (§6)", () => {
    const markup = render(<WatchPanel {...props()} />)

    expect(markup).toContain('role="tree"')
    expect(markup).toContain('aria-label="watched files"')
    expect(markup).toContain('role="treeitem"')
    expect(markup).toContain('aria-level="1"')
    expect(markup).toContain("~/src/duck")
    expect(markup).toContain('aria-expanded="true"')
  })

  test("a row names itself only, so no path is printed twice (§6)", () => {
    const markup = render(<WatchPanel {...props()} />)

    // The shared folder is the one row that carries a path; every row under it names one segment.
    expect(markup.split("~/src/duck").length - 1).toBe(1)
    expect(markup).toContain("main.go")
    expect(markup).toContain("internal/")
  })

  test("an entry row carries one small remove control, and a label folder carries none (§6)", () => {
    const markup = render(<WatchPanel {...props()} />)

    expect(markup).toContain(`aria-label="stop watching ${HOME}/src/duck/main.go"`)
    expect(markup).toContain(`aria-label="stop watching ${HOME}/src/duck/internal"`)
    expect(markup).toContain(`aria-label="stop watching ${HOME}/src/duck/cmd/**"`)
    // The folder above the entries is a label: nothing to stop watching there, and no switch.
    expect(markup).not.toContain('role="switch"')
  })

  test("a folder and a glob say how many files they cover, and an entry that lists part of them counts the rest (§6)", () => {
    const markup = render(<WatchPanel {...props()} />)

    expect(markup).toContain("5 files")
    expect(markup).toContain("1 file")
    expect(markup).toContain("+ 4 more")
    expect(markup).not.toContain("folder ·")
    expect(markup).not.toContain("glob ·")
  })

  test("an empty watch list says so on one line, and how to fill it (§6)", () => {
    const markup = render(<WatchPanel {...props({ entries: [] })} />)

    expect(markup).toContain("nothing watched. add a path below.")
    expect(markup).toContain('aria-label="path to watch"')
  })

  test("the header is the channel, the title files, and one close control (§6)", () => {
    const markup = render(<WatchPanel {...props()} />)

    expect(markup).toContain("#one-pass")
    expect(markup).toContain("files")
    expect(markup).toContain('aria-label="close the files panel"')
  })
})

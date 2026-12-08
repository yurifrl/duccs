import { describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import { renderToString as renderReact } from "react-dom/server"

import { UiProvider } from "../provider"
import { DuckSheet, type DuckDraft, type DuckSheetProps } from "./DuckSheet"

const draft: DuckDraft = {
  id: "syntax-helper",
  name: "Syntax Helper Duck",
  title: "syntax helper",
  description: "explains one grammar move per message",
  color: "duck",
  origin: "installed",
  driver: "model",
  instructions: "Explain one grammar move per message.",
  replyStyle: "",
  blind: false,
  model: undefined,
  skills: [],
  capabilities: [],
  tabNames: {},
  caresAbout: [],
  routines: [],
  limits: {
    maxTurns: 12,
    duckCallDepth: 0,
    turnTimeoutMs: 120_000,
    budgetUsd: 1,
    compaction: { reserveTokens: 1_000, keepRecentTokens: 2_000 },
  },
}

const props: DuckSheetProps = {
  draft,
  capabilities: [],
  skills: [],
  tabTypes: [],
  models: [],
  versions: [],
  memories: [],
  onMemories: () => {},
  busy: false,
  onChange: () => {},
  onSave: () => {},
  onCancel: () => {},
  onExport: () => {},
  onRollback: () => {},
}

/** The sheet's sections in the order it draws them, which is the order a dialog lists them. */
const SECTIONS = [
  "identity",
  "instruction",
  "what runs it",
  "skills",
  "capabilities",
  "when it wakes",
  "limits",
  "versions",
]

function render(node: ReactNode): string {
  return renderReact(<UiProvider>{node}</UiProvider>)
}

/** Where a dialog's section list names a section; the cards themselves carry no such label. */
const listed = (name: string): string => `aria-label="${name}"`

describe("the duck sheet's dialog", () => {
  test("it is a dialog whose list names every section, in the sheet's order", () => {
    const markup = render(<DuckSheet {...props} layout="dialog" />)
    const at = SECTIONS.map((name) => markup.indexOf(listed(name)))

    expect(markup).toContain('role="dialog"')
    expect(at.every((index) => index >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  test("it shows the first section's fields and none of the others", () => {
    const markup = render(<DuckSheet {...props} layout="dialog" />)

    expect(markup).toContain(listed("duck name"))
    expect(markup.indexOf(listed("duck name"))).toBeGreaterThan(markup.indexOf(listed("versions")))
    expect(markup).not.toContain(listed("duck instructions"))
    expect(markup).not.toContain("a limit bounds a loop; it grants nothing")
    expect(markup).not.toContain("no version saved yet")
  })

  test("the sheet keeps every section and lists none of them", () => {
    const markup = render(<DuckSheet {...props} />)

    expect(markup).toContain('role="region"')
    expect(markup).toContain(listed("duck name"))
    expect(markup).toContain(listed("duck instructions"))
    expect(markup).toContain("a limit bounds a loop; it grants nothing")
    expect(markup).not.toContain(listed("sheet sections"))
    expect(markup).not.toContain(listed("identity"))
  })
})

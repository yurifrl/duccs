import { describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import { renderToString as renderReact } from "react-dom/server"

import { UiProvider } from "../provider"
import { DiagramBlock } from "./Diagram"
import { figureCss } from "./Figure"

function render(node: ReactNode): string {
  return renderReact(<UiProvider>{node}</UiProvider>)
}

/** The parts a duck-drawn figure names in its markup, as the figures in use draw them. */
const drawnParts = [
  "box",
  "chipbox",
  "chipval",
  "dcap",
  "dot",
  "drawer",
  "lbl",
  "lnk",
  "note",
  "pill",
  "rail",
  "slotno",
  "tick",
  "val",
  "valchip",
]

describe("figure", () => {
  test("diagram draws its svg on the figure surface", () => {
    const html = render(
      <DiagramBlock
        kind="flow"
        nodes={[]}
        edges={[]}
        svg={'<svg viewBox="0 0 10 10"><rect class="box"/></svg>'}
      />,
    )
    expect(html).toContain('class="duck-fig"')
    expect(html).toContain('<rect class="box"/>')
  })

  test("every part a figure draws has a rule", () => {
    for (const part of drawnParts) expect(figureCss).toContain(`.duck-fig .${part}{`)
  })

  test("rules reach only inside a figure and take their color from the palette", () => {
    const selectors = figureCss.match(/[^{}]+(?=\{)/g) ?? []

    expect(selectors.length).toBeGreaterThan(drawnParts.length)
    for (const selector of selectors) expect(selector.startsWith(".duck-fig ")).toBe(true)
    expect(figureCss).not.toContain("#")
  })
})

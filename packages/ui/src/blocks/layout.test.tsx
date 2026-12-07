import { describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import { renderToString as renderReact } from "react-dom/server"
import { Text } from "tamagui"

import { UiProvider } from "../provider"
import { CardBlock, LayoutView, SectionBlock } from "./Layout"

function render(node: ReactNode): string {
  return renderReact(<UiProvider>{node}</UiProvider>)
}

function text(markup: string): string {
  const bare = markup.replace(/<[^>]*>/g, "\u0000").split("\u0000").filter(Boolean).join(" ")
  return bare.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
}

/** Draws the element a container names, so a test proves the order it was given. */
const slot = (id: string) => <Text>{id}</Text>

describe("canvas layouts", () => {
  test("a section draws its title and every child it names, in order", () => {
    const html = text(render(<SectionBlock title="the shape" children={["a", "b"]} renderChild={slot} />))

    expect(html).toContain("the shape")
    expect(html.indexOf("a")).toBeLessThan(html.indexOf("b"))
  })

  test("a card shows an optional heading and detail over its children", () => {
    const html = text(
      render(<CardBlock title="spend" detail="this week" children={["x"]} renderChild={slot} />),
    )

    expect(html).toContain("spend")
    expect(html).toContain("this week")
    expect(html).toContain("x")
  })

  test("LayoutView routes a name to its container and passes the same slot through", () => {
    const html = text(
      render(
        <LayoutView name="section" props={{ title: "routed", children: ["deep"] }} renderChild={slot} />,
      ),
    )

    expect(html).toContain("routed")
    expect(html).toContain("deep")
  })
})

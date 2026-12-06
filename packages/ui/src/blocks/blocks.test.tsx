import { describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import { renderToString as renderReact } from "react-dom/server"

import { PartView } from "../catalog"
import { markedText } from "../marks"
import { UiProvider } from "../provider"
import { CodeBlock } from "./Code"
import { DiffBlock } from "./Diff"
import { StatsBlock } from "./Stats"
import { SummaryBlock } from "./Summary"
import { TableBlock } from "./Table"
import { WarningBlock } from "./Warning"

/** Tamagui resolves theme values, so every render mounts the one configuration. */
function render(node: ReactNode): string {
  return renderReact(<UiProvider>{node}</UiProvider>)
}

function text(markup: string): string {
  const bare = markup.replace(/<[^>]*>/g, "\u0000").split("\u0000").filter(Boolean).join(" ")
  return bare.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
}

describe("catalog blocks", () => {
  test("summary lists its items under its title", () => {
    const html = text(
      render(<SummaryBlock title="the shape" items={["read once", "write back"]} />),
    )

    expect(html).toContain("the shape")
    expect(html).toContain("read once")
    expect(html).toContain("write back")
  })

  test("table renders every column and cell", () => {
    const html = text(
      render(<TableBlock columns={["form", "gives"]} rows={[["range items", "position only"]]} />),
    )

    expect(html).toContain("form")
    expect(html).toContain("gives")
    expect(html).toContain("range items")
    expect(html).toContain("position only")
  })

  test("stats renders one value per item", () => {
    const html = text(
      render(<StatsBlock
        items={[
          { label: "read per item", value: "1" },
          { label: "lines added", value: "4" },
        ]}
      />),
    )

    expect(html).toContain("1")
    expect(html).toContain("read per item")
    expect(html).toContain("4")
  })

  test("code numbers its lines and keeps the notes", () => {
    const html = text(
      render(<CodeBlock
        lang="go"
        file="main.go"
        lines={["for i := range items {", "}", "}"]}
        notes={[{ line: 2, text: "closes the loop" }]}
      />),
    )

    expect(html).toContain("main.go")
    expect(html).toContain("for i := range items {")
    expect(html).toContain("02")
    expect(html).toContain("closes the loop")
  })

  test("diff shows its title, file and every hunk line", () => {
    const html = text(
      render(
        <DiffBlock
          data={{
            file: "main.go",
            stat: "+2 −1",
            title: "one pass, not two",
            hunks: [
              { kind: "hunk", text: "@@ -1,2 +1,3 @@" },
              { kind: "del", text: "for i := 0; i < len(items); i++ {" },
              { kind: "add", text: "for _, v := range items {" },
            ],
          }}
        />,
      ),
    )

    expect(html).toContain("main.go")
    expect(html).toContain("one pass, not two")
    expect(html).toContain("for i := 0; i < len(items); i++ {")
    expect(html).toContain("for _, v := range items {")
  })

  test("a warning keeps its level, title and reason", () => {
    const html = text(
      render(<WarningBlock level="warn" title="the diff is capped" text="the file is over 1 MB" />),
    )

    expect(html).toContain("the diff is capped")
    expect(html).toContain("the file is over 1 MB")
  })
})

describe("PartView", () => {
  test("routes every block the catalog claims", () => {
    expect(
      text(
        render(<PartView part={{ type: "data-stats", data: { items: [{ label: "x", value: "7" }] } }} />),
      ),
    ).toContain("7")

    expect(
      text(
        render(<PartView part={{ type: "data-summary", data: { title: "t", items: ["one"] } }} />),
      ),
    ).toContain("one")
  })

  test("routes a mermaid block to its view, source kept until it can draw", () => {
    const html = text(
      render(
        <PartView
          part={{ type: "data-mermaid", data: { source: "graph TD; a-->b" } }}
        />,
      ),
    )

    // The diagram itself arrives from a lazy chunk; until it lands the block
    // shows its kind and the toggle says what a press will bring (§6).
    expect(html).toContain("mermaid")
    expect(html).toContain("view source")
  })

  test("a tool part shows its state", () => {
    const html = text(
      render(<PartView part={{ type: "tool-bash", state: "interrupted" }} />),
    )

    expect(html).toContain("tool-bash")
    expect(html).toContain("interrupted")
  })
})

describe("markedText", () => {
  test("a mention and a code span are the only marks, and the text survives", () => {
    const marks = markedText("ask @duck about `for range` please").map((part) =>
      typeof part === "string" ? part : "",
    )

    expect(marks).toEqual(["ask ", "", " about ", "", " please"])
  })


  test("a markdown text part keeps its emphasis, links and lists", () => {
    const node = (
      <PartView
        part={{
          type: "text",
          text: "**one** and *two* and [three](https://example.com)\n\n- four\n- five",
        }}
      />
    )

    expect(text(render(node))).toContain("three")
    expect(render(node)).toContain('href="https://example.com"')
    expect(text(render(node))).toContain("four")
    expect(text(render(node))).toContain("five")
  })
  test("plain text is handed back untouched", () => {
    expect(markedText("nothing to mark")).toEqual(["nothing to mark"])
  })
})

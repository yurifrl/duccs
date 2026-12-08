import { describe, expect, test } from "bun:test"
import { renderToString } from "react-dom/server"

import { UiProvider } from "../provider"
import type { MarketListKind } from "./market"
import { Sidebar } from "./Sidebar"

/** The opening tag of the one row a label names, so its pressed state can be read. */
function row(markup: string, label: string): string {
  const found = markup.match(new RegExp(`<[^>]*aria-label="${label}"[^>]*>`))
  if (found === null) throw new Error(`no row labelled ${label}`)
  return found[0]
}

const NOOP = () => undefined

function sidebar(kind: MarketListKind, counts: Record<MarketListKind, number>): string {
  return renderToString(
    <UiProvider>
      <Sidebar
        section="market"
        rooms={[]}
        ducks={[]}
        onOpenRoom={NOOP}
        onCreateRoom={NOOP}
        onOpenDuck={NOOP}
        onCreateDuck={NOOP}
        onToggleDuck={NOOP}
        marketKind={kind}
        marketCounts={counts}
        onMarketKind={NOOP}
      />
    </UiProvider>,
  )
}


describe("the marketplace section of the sidebar", () => {
  test("lists every kind the screen can show, with its count", () => {
    // Counts no style number can fake, so a match is the count itself.
    const markup = sidebar("duck", { duck: 1234, skill: 9876 })
    const ducks = markup.slice(markup.indexOf('aria-label="list ducks"'), markup.indexOf('aria-label="list skills"'))
    const skills = markup.slice(markup.indexOf('aria-label="list skills"'))

    expect(row(markup, "list ducks")).toBeDefined()
    expect(row(markup, "list skills")).toBeDefined()
    expect(ducks).toContain("1234")
    expect(skills).toContain("9876")
  })

  test("reports which kind is picked, so the pane and the sidebar agree", () => {
    const ducks = sidebar("duck", { duck: 4, skill: 7 })
    expect(row(ducks, "list ducks")).toContain('aria-pressed="true"')
    expect(row(ducks, "list skills")).toContain('aria-pressed="false"')

    const skills = sidebar("skill", { duck: 4, skill: 7 })
    expect(row(skills, "list ducks")).toContain('aria-pressed="false"')
    expect(row(skills, "list skills")).toContain('aria-pressed="true"')
  })
})

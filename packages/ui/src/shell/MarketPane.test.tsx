import { describe, expect, test } from "bun:test"
import type { MarketEntry } from "@duck/contracts"
import type { ReactNode } from "react"
import { renderToString } from "react-dom/server"

import { UiProvider } from "../provider"
import { MarketPane } from "./MarketPane"
import type { MarketTierFilter } from "./market"

/** The rendered markup, so an assertion reads the page the person sees. */
function html(node: ReactNode): string {
  return renderToString(<UiProvider>{node}</UiProvider>)
}

/** A catalog entry with only the fields the layout reads: a name, a kind, a tier. */
function entry(overrides: Partial<MarketEntry> & Pick<MarketEntry, "id" | "kind" | "name">): MarketEntry {
  return {
    tagline: `${overrides.name} in a line`,
    description: `${overrides.name} says what it is for.`,
    author: "duck-labs",
    license: "MIT",
    tags: [],
    source: { git: "github.com/duck-labs/market", ref: "4f1c9a2" },
    tier: "community",
    ...overrides,
  }
}

const ENTRIES: readonly MarketEntry[] = [
  entry({ id: "atlas", kind: "duck", name: "Atlas", tier: "featured", featured: { rank: 0, blurb: "maps the repo", preview: { source: "page", path: "preview/atlas.html" } } }),
  entry({ id: "chisel", kind: "skill", name: "Chisel" }),
  entry({ id: "beacon", kind: "duck", name: "Beacon" }),
  entry({ id: "anvil", kind: "skill", name: "Anvil" }),
  entry({ id: "cinder", kind: "duck", name: "Cinder", tier: "verified" }),
]

function pane(
  kind: "duck" | "skill",
  overrides: { installedDuckIds?: readonly string[]; initialTier?: MarketTierFilter } = {},
): string {
  return html(
    <MarketPane
      entries={ENTRIES}
      kind={kind}
      installedDuckIds={overrides.installedDuckIds ?? []}
      initialTier={overrides.initialTier}
      skills={[]}
      busy={false}
      error={undefined}
      inspection={undefined}
      onList={() => undefined}
      onLook={() => undefined}
      onInspect={() => undefined}
      onInstall={() => undefined}
      onUninstall={() => undefined}
      onUpdate={() => undefined}
    />,
  )
}

describe("the marketplace pane", () => {
  test("lists only the kind the sidebar picked", () => {
    const ducks = pane("duck")
    expect(ducks).toContain("Ducks, ready to join.")
    expect(ducks).toContain("Atlas")
    expect(ducks).toContain("Beacon")
    expect(ducks).not.toContain("Chisel")
    expect(ducks).not.toContain("Anvil")
    expect(ducks).not.toContain("Skills teach one thing.")
  })

  test("the other kind swaps the rows and asks for skills", () => {
    const skills = pane("skill")
    expect(skills).toContain("Skills teach one thing.")
    expect(skills).toContain("Chisel")
    expect(skills).toContain("Anvil")
    expect(skills).not.toContain("Atlas")
    expect(skills).not.toContain("Beacon")
  })

  test("an added duck moves out of the shelf and into the library", () => {
    const html = pane("duck", { installedDuckIds: ["beacon"] })
    expect(html).toContain("in your library")
    expect(html).toContain('aria-label="already added"')
    expect(html).toContain("Beacon")
  })

  test("the tier filter narrows the rows and leaves the featured shelf alone", () => {
    const html = pane("duck", { initialTier: "verified" })
    expect(html).toContain('aria-label="filter by tier"')
    expect(html).toContain('aria-label="featured"')
    expect(html).toContain("Atlas")
    expect(html).toContain("Cinder")
    expect(html).not.toContain("Beacon")
  })

  test("a duck's name opens its document, and a skill's does not", () => {
    const ducks = pane("duck")
    expect(ducks).toContain('aria-label="look at Atlas"')
    expect(ducks).toContain('aria-label="look at Beacon"')

    expect(pane("skill")).not.toContain("look at ")
  })
})

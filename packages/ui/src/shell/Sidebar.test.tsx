import { describe, expect, test } from "bun:test"
import { act, useState } from "react"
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
        channels={[]}
        directs={[]}
        ducks={[]}
        onOpenRoom={NOOP}
        onCreateRoom={NOOP}
        onOpenDuck={NOOP}
        onCreateDuck={NOOP} onImportDuck={async () => undefined}
        onToggleDuck={NOOP}
        marketKind={kind}
        marketCounts={counts}
        onMarketKind={NOOP}
      />
    </UiProvider>,
  )
}


describe("the two lists of rooms", () => {
  const draw = (props: Partial<Parameters<typeof Sidebar>[0]> = {}) => renderToString(
    <UiProvider>
      <Sidebar section="channels" ducks={[]} activeRoomId="dm"
        channels={[{ id: "one", name: "duck", count: 1, preview: "hello", unread: false }]}
        directs={[{ id: "dm", name: "duck", count: 2, preview: "quack", unread: true, tint: "syn" }]}
        marketCounts={{ duck: 0, skill: 0 }} marketKind="duck" onOpenRoom={NOOP} onCreateRoom={NOOP}
        onOpenDuck={NOOP} onCreateDuck={NOOP} onImportDuck={async () => undefined} onToggleDuck={NOOP}
        onMarketKind={NOOP} {...props} />
    </UiProvider>,
  )

  // A narrow drawer keeps both lists; only their shape changes.
  for (const drawer of [false, true]) {
    test(`a direct message has its own list and name${drawer ? " in a drawer" : ""}`, () => {
      const markup = draw({ drawer })
      const at = markup.indexOf('aria-label="direct messages"')
      const channels = markup.slice(markup.indexOf('aria-label="channels"'), at)
      const directs = markup.slice(at)
      expect(row(channels, "open duck")).toContain('aria-pressed="false"')
      expect(channels).not.toContain("quack")
      expect(row(directs, "open direct message with duck, unread")).toContain('aria-pressed="true"')
      expect(directs).toContain("quack")
      expect(directs).not.toContain("hello")
    })
  }

  test("an empty list says how a direct message starts", () => {
    expect(draw({ directs: [] })).toContain("open a duck and press Message")
  })

  test("the direct messages have a + only when something answers it", () => {
    expect(draw()).not.toContain('aria-label="start a direct message"')
    expect(draw({ onCreateDirect: NOOP })).toContain('aria-label="start a direct message"')
  })

  test("the collapsed strip holds both, each told apart by name", () => {
    const markup = draw({ collapsed: true })
    const strip = markup.slice(0, markup.indexOf('id="channel-library"'))
    const at = strip.indexOf('<nav aria-label="direct messages"')
    expect(strip.indexOf('<nav aria-label="channels"')).toBeLessThan(strip.indexOf('aria-label="Go to duck"'))
    expect(strip.indexOf('aria-label="Go to duck"')).toBeLessThan(at)
    expect(strip.indexOf('aria-label="Go to direct message with duck, unread"')).toBeGreaterThan(at)
    expect(row(markup, "Go to duck")).not.toContain("aria-current")
    expect(row(markup, "Go to direct message with duck, unread")).toContain('aria-current="page"')
  })
})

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

test("a collapsed sidebar exposes named channel icons and restores the previous focus", async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  const { createRoot } = await import("react-dom/client")
  const { PanelToggle } = await import("./RoomHeader")
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  const opened: string[] = []
  function Navigation() {
    const [open, setOpen] = useState(true)
    return <UiProvider>
      <PanelToggle controls="channel-library" expanded={open} label="Toggle navigation" onClick={() => setOpen(!open)} />
      <input aria-label="Editor" />
      <Sidebar section="channels" collapsed={!open} channels={[
        { id: "one", name: "One", count: 1, preview: "hello", unread: false },
        { id: "two", name: "Two", count: 1, preview: "world", unread: true },
      ]} directs={[]} ducks={[]} activeRoomId="one" marketCounts={{ duck: 0, skill: 0 }} marketKind="duck"
        onOpenRoom={(id) => opened.push(id)} onCreateRoom={NOOP} onOpenDuck={NOOP}
        onCreateDuck={NOOP} onImportDuck={async () => undefined} onToggleDuck={NOOP} onMarketKind={NOOP} />
    </UiProvider>
  }
  const find = (name: string) => container.querySelector<HTMLElement>(`[aria-label="${name}"]`)!
  try {
    await act(async () => root.render(<Navigation />))
    const toggle = find("Toggle navigation")
    const room = find("open One")
    room.focus()
    await act(async () => toggle.click())
    expect(document.activeElement === toggle).toBe(true)
    expect(find("Go to One").getAttribute("aria-current")).toBe("page")
    find("Go to Two, unread").click()
    expect(opened).toEqual(["two"])
    await act(async () => toggle.click())
    expect(document.activeElement === room).toBe(true)
    const editor = find("Editor")
    editor.focus()
    await act(async () => toggle.click())
    expect(document.activeElement === editor).toBe(true)
    await act(async () => toggle.click())
    expect(document.activeElement === editor).toBe(true)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    await GlobalRegistrator.unregister()
  }
})

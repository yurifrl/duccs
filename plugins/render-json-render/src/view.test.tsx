import { describe, expect, test } from "bun:test"
import { join } from "node:path"
import { isValidElement, type ReactNode } from "react"
import { renderToString as renderReact } from "react-dom/server"

import type {
  CommandName,
  CommandPayloads,
  EventName,
  EventPayloads,
  PluginView,
  SurfaceAction,
} from "@duck/contracts"
import { UiProvider } from "@duck/ui"

import { CANVAS_SPEC } from "./fixtures"
import type { JsonSpec } from "./spec"
import register, { Canvas, clickAction, versionMark, type SurfaceSend } from "./view"

const root = join(import.meta.dir, "..")
const PLACE = { surfaceId: "surface-1", version: 7 }

/** A reply nobody reads: the canvas only posts, and a test has no core to answer it. */
const NO_REPLY = undefined as never

/** Tamagui resolves theme values, so every render mounts the one configuration. */
function render(node: ReactNode): string {
  return renderReact(<UiProvider>{node}</UiProvider>)
}

/** What the room receives: the command, its payload, and the reply the view ignores. */
function recording(): { sent: { type: string; payload: unknown }[]; send: SurfaceSend } {
  const sent: { type: string; payload: unknown }[] = []
  const send: SurfaceSend = async <K extends CommandName>(type: K, payload: CommandPayloads[K]) => {
    sent.push({ type, payload })
    return NO_REPLY
  }
  return { sent, send }
}

/** The duck's tab, before anything has been drawn on its surface. */
function tabView(overrides: Partial<PluginView> = {}): PluginView {
  return {
    pluginId: "render-json-render",
    room: { id: "room-1", name: "DUCCS", duckIds: ["scout"], fanOutPerSave: 1 },
    tab: {
      id: "tab_surface-1",
      roomId: "room-1",
      duckId: "scout",
      type: "canvas.json-render",
      renderer: "json-render",
      title: "Release 2.4",
    },
    ducks: [],
    pagesOrigin: "http://127.0.0.1:1",
    send: async () => NO_REPLY,
    subscribe: <K extends EventName>(_event: K, _handler: (payload: EventPayloads[K]) => void) =>
      () => undefined,
    ...overrides,
  }
}

describe("a drawn canvas", () => {
  test("draws the root and every element the root reaches", () => {
    const markup = render(<Canvas spec={CANVAS_SPEC} {...PLACE} send={async () => NO_REPLY} />)
    for (const id of ["brief", "release", "pair", "numbers", "snippet"]) {
      expect(markup).toContain(`data-element-id="${id}"`)
    }
    expect(markup).toContain("Release 2.4")
    expect(markup).toContain("180 ms")
    expect(markup).toContain("bun test")
  })

  test("arranges the figure beside the code, under the band that frames them", () => {
    const markup = render(<Canvas spec={CANVAS_SPEC} {...PLACE} send={async () => NO_REPLY} />)
    const at = (id: string): number => markup.indexOf(`data-element-id="${id}"`)
    expect(at("brief")).toBeGreaterThan(-1)
    // The band frames the section, the section frames the columns, and the
    // columns draw the figure before the code.
    expect(at("brief")).toBeLessThan(at("release"))
    expect(at("release")).toBeLessThan(at("pair"))
    expect(markup.indexOf("cold boot")).toBeLessThan(markup.indexOf("bun test"))
  })

  test("draws each element once, so a click has one place to come from", () => {
    const markup = render(<Canvas spec={CANVAS_SPEC} {...PLACE} send={async () => NO_REPLY} />)
    for (const id of ["brief", "release", "pair", "numbers", "snippet"]) {
      expect(markup.split(`data-element-id="${id}"`).length - 1).toBe(1)
    }
  })

  test("does not draw an element the root does not reach", () => {
    const orphaned: JsonSpec = {
      root: "brief",
      elements: { ...CANVAS_SPEC.elements, extra: { type: "text", props: { text: "never drawn" } } },
    }
    const markup = render(<Canvas spec={orphaned} {...PLACE} send={async () => NO_REPLY} />)
    expect(markup).not.toContain("never drawn")
  })

  test("draws a canvas that is still growing, and asks for nothing it cannot reach", () => {
    // A duck adds the element in one call and the container that draws it in the
    // next, so the version in between is a valid canvas with one drawn element.
    const partial: JsonSpec = {
      root: "brief",
      elements: { brief: { type: "text", props: { text: "reading the release…" } } },
    }
    expect(render(<Canvas spec={partial} {...PLACE} send={async () => NO_REPLY} />)).toContain(
      "reading the release…",
    )
  })
})

describe("a canvas header", () => {
  test("marks the promoted version once it lands", () => {
    expect(versionMark(7, false)).toBe("v7")
  })

  test("says the body is still growing while a call drafts it", () => {
    expect(versionMark(8, true)).toContain("building…")
    expect(versionMark(8, true)).toContain("v8")
  })
})

describe("an element's click", () => {
  test("reports the action, its params and the element it came from", () => {
    const { sent, send } = recording()
    clickAction(send, PLACE, "snippet", { action: "copy", params: { shell: "bash" } })()
    expect(sent).toEqual([
      {
        type: "surface.action",
        payload: {
          surfaceId: "surface-1",
          version: 7,
          elementId: "snippet",
          name: "copy",
          params: { shell: "bash" },
        } satisfies SurfaceAction,
      },
    ])
  })

  test("reports an empty params object when the binding carries none", () => {
    const { sent, send } = recording()
    clickAction(send, PLACE, "snippet", { action: "copy" })()
    expect(sent).toHaveLength(1)
    expect(sent[0]?.payload).toMatchObject({ name: "copy", params: {} })
  })

  test("a bound element is a button and an unbound one is not", () => {
    const markup = render(<Canvas spec={CANVAS_SPEC} {...PLACE} send={async () => NO_REPLY} />)
    expect(markup).toContain('aria-label="copy from snippet"')
    expect(markup).not.toContain('aria-label="copy from numbers"')
  })
})

describe("the canvas tab module", () => {
  test("returns something the client can render, and says when nothing was drawn yet", () => {
    const drawn = register(tabView())
    expect(isValidElement(drawn)).toBe(true)
    // No surface has arrived on the wire, so the tab says so rather than
    // drawing a blank the reader would take for an empty canvas.
    expect(render(drawn as ReactNode)).toContain("has not drawn a canvas yet")
  })

  test("the manifest's view builds and exports the module the client maps", async () => {
    const build = Bun.spawnSync(["bun", "run", "build"], { cwd: root })
    expect(build.exitCode).toBe(0)

    const manifest = (await Bun.file(join(root, "plugin.json")).json()) as { view?: string }
    const view = manifest.view
    if (view === undefined) throw new Error("plugin.json names no view")
    expect(view).toBe("dist/view.js")

    // Dynamic on purpose: the build above writes the file and the manifest names its
    // path, so there is no specifier to import statically.
    const module = (await import(join(root, view))) as {
      default?: unknown
      Canvas?: unknown
      clickAction?: unknown
    }

    // The contract's shape is the default; `Canvas` is what a message hands a
    // body to, so a build that dropped it would still load and draw nothing.
    expect(typeof module.default).toBe("function")
    expect(typeof module.Canvas).toBe("function")
    expect(typeof module.clickAction).toBe("function")
  })
})

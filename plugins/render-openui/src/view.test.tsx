import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { SurfaceSchema, type DocumentEnvelope, type PluginView, type Surface } from "@duck/contracts"
import { UiProvider } from "@duck/ui"
import { act, createElement } from "react"

import mount from "./view"

const root = join(import.meta.dir, "..")

/**
 * The composition the prompt teaches: two columns side by side, a card in each,
 * and a band under them. Its parsed tree is what the drawn structure must show.
 */
const PROGRAM = [
  'root = Section("Latency", [split, check])',
  "split = Columns([median, tail], [2, 1])",
  'median = Card([p50], "p50", "the middle request")',
  'tail = Card([p99], "p99", "the slow ones")',
  'p50 = Stats([{"label": "p50", "value": "38 ms"}])',
  'p99 = Stats([{"label": "p99", "value": "412 ms"}])',
  'check = Band([note], "accent")',
  'note = Text("the tail is where to look")',
].join("\n")

/** One published canvas version, as the wire ships it in a snapshot. */
const SURFACE: Surface = {
  id: "surface-1",
  roomId: "room-1",
  ownerDuckId: "duck-1",
  renderer: "openui",
  placement: "tab",
  title: "Latency",
  version: 3,
  sourceHash: "hash-1",
}

/** The document envelope the wire uses for one surface body. */
function documentOf(surface: Surface): DocumentEnvelope {
  return { kind: "surface", id: surface.id, version: surface.version, body: surface }
}

/**
 * The window's side of the contract: a room, a tab, a wire that records what was
 * asked, and a `send` that answers each read with the next program.
 */
interface Harness {
  view: PluginView
  /** What `surface.read` asked for, one entry per read. */
  reads: string[]
  /** Pushes one wire event at the view, the way the host does. */
  emit: (event: "snapshot" | "patch", payload: unknown) => void
}

function canvas(programs: readonly string[]): Harness {
  const handlers: Record<string, ((payload: never) => void)[]> = {}
  const reads: string[] = []
  // The body the wire last shipped, which is what a read of it answers.
  let shipped: Surface = SURFACE
  const view = {
    pluginId: "render-openui",
    room: { id: "room-1" },
    tab: {
      id: "tab-1",
      roomId: "room-1",
      duckId: "duck-1",
      type: "canvas.openui",
      renderer: "openui",
      title: "Latency",
    },
    ducks: [],
    send: (_type: string, payload: { surfaceId: string }) => {
      reads.push(payload.surfaceId)
      const program = programs[Math.min(reads.length - 1, programs.length - 1)]
      return Promise.resolve({ surface: shipped, source: program, elementIds: [] })
    },
    subscribe: (event: string, handler: (payload: never) => void) => {
      ;(handlers[event] ??= []).push(handler)
      return () => {}
    },
  } as unknown as PluginView

  return {
    view,
    reads,
    emit: (event, payload) => {
      const shippedNow = payload as { documents?: DocumentEnvelope[]; changes?: DocumentEnvelope[] }
      for (const document of shippedNow.documents ?? shippedNow.changes ?? []) {
        if (document.kind !== "surface") continue
        const body = SurfaceSchema.safeParse(document.body)
        if (body.success && body.data.id === SURFACE.id) shipped = body.data
      }
      for (const handler of handlers[event] ?? []) handler(payload as never)
    },
  }
}

/** One drawing session: the view mounted in a real window, and its container. */
interface Drawn {
  container: HTMLElement
  done: () => Promise<void>
}

let unregister: () => Promise<void>

async function draw(harness: Harness, documents: DocumentEnvelope[]): Promise<Drawn> {
  // Loaded after the registration below, because `react-dom/client` reads the
  // document once at load.
  const { createRoot } = await import("react-dom/client")
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)

  await act(async () => {
    // The host renders the module's default export as the component that draws
    // one tab, so the view's hooks run where React can see them.
    reactRoot.render(<UiProvider>{createElement(mount, harness.view)}</UiProvider>)
  })
  await act(async () => {
    harness.emit("snapshot", { project: {}, documents, views: [] })
    await Promise.resolve()
  })
  await act(async () => {
    await Promise.resolve()
  })

  return {
    container,
    done: async () => {
      await act(async () => {
        reactRoot.unmount()
      })
      container.remove()
    },
  }
}

describe("the built view module", () => {
  test("is the module the manifest names, and exports the contract's mount", async () => {
    const build = Bun.spawn(["bun", "run", "build"], { cwd: root, stdout: "pipe", stderr: "pipe" })
    expect(await build.exited).toBe(0)

    const manifest = (await Bun.file(join(root, "plugin.json")).json()) as { view?: string }
    const path = manifest.view ?? ""
    expect(path).toBe("dist/view.js")

    // The built module is only named once the build above writes it, so it is not a
    // specifier known at author time.
    const module = (await import(join(root, path))) as { default?: unknown }
    expect(typeof module.default).toBe("function")
  })
})

describe("drawing a canvas", () => {
  // The registrar installs the window every later module reads, and `react-dom/client`
  // decides at load time whether a document exists: both load where they are because a
  // static import would hoist above the registration that makes them work.
  beforeAll(async () => {
    const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
    await GlobalRegistrator.register()
    unregister = () => GlobalRegistrator.unregister()
    // React only reports act() scopes when this flag is set; with a window installed it is
    // the test's job to say so.
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterAll(async () => {
    await unregister()
  })

  test("draws the program's columns side by side, each card inside its column", async () => {
    const harness = canvas([PROGRAM])
    const drawn = await draw(harness, [documentOf(SURFACE)])

    expect(harness.reads).toEqual(["surface-1"])

    const columns = drawn.container.querySelector('[data-layout="columns"]')
    expect(columns).not.toBeNull()
    const row = columns as HTMLElement
    expect(row.style.flexDirection).toBe("row")

    // One slot per weight, and each slot holds the card its column was given.
    const slots = [...row.children]
    expect(slots.length).toBe(2)
    expect(slots.map((slot) => slot.firstElementChild?.getAttribute("data-layout"))).toEqual([
      "card",
      "card",
    ])

    // The band is drawn under the columns, not beside them.
    const drawnOrder = [...drawn.container.querySelectorAll("[data-layout]")].map((node) =>
      node.getAttribute("data-layout"),
    )
    expect(drawnOrder).toContain("band")
    expect(drawnOrder.indexOf("band")).toBeGreaterThan(drawnOrder.indexOf("columns"))

    const text = drawn.container.textContent ?? ""
    expect(text).toContain("Latency")
    expect(text).toContain("v3")
    expect(text).toContain("38 ms")
    expect(text).toContain("412 ms")
    expect(text).toContain("the tail is where to look")

    await drawn.done()
  })

  test("a v1 message keeps its program while a v2 tab and draft arrive", async () => {
    const harness = canvas([PROGRAM.replace("38 ms", "41 ms")])
    const pinned = { ...SURFACE, version: 1 }
    const published = { ...SURFACE, version: 2 }
    harness.view = {
      ...harness.view,
      surfaceId: pinned.id,
      inline: { surface: pinned, source: PROGRAM, elementIds: [] },
    }
    const drawn = await draw(harness, [documentOf(published)])
    try {
      const draft = { ...published, draft: { sourceHash: "draft", at: 1 } }
      await act(async () => harness.emit("patch", { changes: [documentOf(draft)] }))
      expect(harness.reads).toEqual([])
      expect(drawn.container.textContent).toContain("v1")
      expect(drawn.container.textContent).toContain("38 ms")
      expect(drawn.container.textContent).not.toContain("41 ms")
    } finally {
      await drawn.done()
    }
  })

  test("reads the canvas again when a draft lands, and draws what it wrote", async () => {
    const harness = canvas([PROGRAM, PROGRAM.replace("38 ms", "41 ms")])
    const drawn = await draw(harness, [documentOf(SURFACE)])
    expect(drawn.container.textContent).toContain("38 ms")

    const drafted: Surface = { ...SURFACE, draft: { sourceHash: "hash-2", at: 1 } }
    await act(async () => {
      harness.emit("patch", { changes: [documentOf(drafted)] })
      await Promise.resolve()
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(harness.reads).toEqual(["surface-1", "surface-1"])
    const text = drawn.container.textContent ?? ""
    expect(text).toContain("41 ms")
    expect(text).toContain("draft")

    await drawn.done()
  })
})

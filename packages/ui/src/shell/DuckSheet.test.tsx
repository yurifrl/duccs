import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { act, type ReactNode } from "react"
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
  /** A model duck carries no driver; the model's provider names the loop (§3). */
  driver: undefined,
  instructions: "Explain one grammar move per message.",
  replyStyle: "",
  blind: false,
  model: undefined,
  skills: [],
  capabilities: [],
  tabNames: {},
  caresAbout: [],
  wakesOnDucks: false,
  wakesDucks: false,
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
  providers: [],
  capabilityDefaults: {},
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
  "brain",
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

/**
 * The element a label names, from the tag that opens it: what its attributes say, so a test reads
 * the control the person sees rather than the component that drew it.
 */
function fieldOf(markup: string, name: string): string {
  const at = markup.indexOf(listed(name))
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at))
}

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

/** The same duck, as the marketplace looks at it before anything is added (§9). */
const look: DuckSheetProps = {
  readOnly: true,
  draft,
  capabilities: [],
  skills: [],
  tabTypes: [],
  providers: [],
  capabilityDefaults: {},
  busy: false,
  onCancel: () => {},
  onAdd: () => {},
}

describe("the duck sheet as a look", () => {
  test("offers the add in place of the save, and nothing to restore", () => {
    const markup = render(<DuckSheet {...look} layout="dialog" />)

    expect(markup).toContain(">add<")
    expect(markup).toContain(">cancel<")
    expect(markup).not.toContain("save duck")
    expect(markup).not.toContain("save writes a new version")
    expect(markup).not.toContain(listed("versions"))
    expect(markup).not.toContain("export duck")
  })

  test("shows each field as it stands and refuses to change it", () => {
    const markup = render(<DuckSheet {...look} />)

    expect(markup).toContain("Explain one grammar move per message.")
    expect(fieldOf(markup, "duck name")).toContain("disabled")
    expect(fieldOf(markup, "duck instructions")).toContain("disabled")
  })

  test("does not call a duck it has not added installed", () => {
    const markup = render(<DuckSheet {...look} layout="dialog" />)

    expect(markup).not.toContain("installed duck")
    expect(markup).toContain("model")
  })
})

describe("a capability switched on", () => {
  let unregister: () => Promise<void>

  beforeAll(async () => {
    // Registered before `react-dom/client`, which reads the document once when it loads.
    const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
    await GlobalRegistrator.register()
    unregister = () => GlobalRegistrator.unregister()
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterAll(async () => {
    await unregister()
  })

  test("starts its config from the settings defaults, never undefined (§3, §11)", async () => {
    const { createRoot } = await import("react-dom/client")
    const defaults = { canvas: { renderer: "mermaid" } }
    let granted: DuckDraft["capabilities"] | undefined
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <UiProvider>
          <DuckSheet
            {...props}
            capabilities={[
              { id: "canvas", description: "draws", configSchema: { type: "object" }, tabTypes: [] },
            ]}
            capabilityDefaults={defaults}
            onChange={(patch) => {
              if (patch.capabilities !== undefined) granted = patch.capabilities
            }}
          />
        </UiProvider>,
      )
    })
    const control = container.querySelector<HTMLElement>(
      '[role="switch"][aria-label="capability canvas"]',
    )
    if (control === null) throw new Error("the sheet drew no capability canvas switch")
    await act(async () => {
      control.click()
      await Promise.resolve()
    })

    expect(granted).toEqual([{ id: "canvas", config: { renderer: "mermaid" } }])
    await act(async () => root.unmount())
    container.remove()
  })

  test("falls back to an empty config when the settings set no default", async () => {
    const { createRoot } = await import("react-dom/client")
    let granted: DuckDraft["capabilities"] | undefined
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <UiProvider>
          <DuckSheet
            {...props}
            capabilities={[
              { id: "memory", description: "remembers", configSchema: { type: "object" }, tabTypes: [] },
            ]}
            onChange={(patch) => {
              if (patch.capabilities !== undefined) granted = patch.capabilities
            }}
          />
        </UiProvider>,
      )
    })
    const control = container.querySelector<HTMLElement>(
      '[role="switch"][aria-label="capability memory"]',
    )
    if (control === null) throw new Error("the sheet drew no capability memory switch")
    await act(async () => {
      control.click()
      await Promise.resolve()
    })

    expect(granted).toEqual([{ id: "memory", config: {} }])
    await act(async () => root.unmount())
    container.remove()
  })
})

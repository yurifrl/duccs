import { afterAll, beforeAll, expect, mock, test } from "bun:test"
import type { RegisteredCapability, SettingsView } from "@duck/contracts"
import { act, useState } from "react"
import { UiProvider } from "../provider"
import { CapabilitySettings, fieldErrors, resetFields } from "./CapabilitySettings"
import { PluginViews, viewModuleUrl } from "./PluginTab"

const schema = {
  type: "object",
  properties: {
    titles: { type: "object", properties: { first: { type: "string", minLength: 2 } } },
    enabled: { type: "boolean" },
  },
}
const capability: RegisteredCapability = {
  id: "sample", pluginId: "sample", description: "Example", configSchema: schema, tabTypes: [],
  actions: ["peek"], groups: [{ id: "one", title: "Naming", fields: ["titles"] }],
  pageTitles: [{ type: "html", path: ["titles", "first"] }],
}
const view = { pluginId: "sample", path: "settings-test.js", tabTypes: [], generation: 34 }
const current = { titles: { first: "notes", future: 2 }, extra: [1, 2] }
const defaults = { sample: { titles: { first: "book" } } }

let unregister: () => Promise<void>
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
})
afterAll(async () => { await unregister() })

test("the schema reports nested paths and Reset spares unknown keys", () => {
  expect(fieldErrors(schema, { titles: { first: "x" } })["titles.first"]).toBeTruthy()
  expect(resetFields(schema, current, defaults.sample)).toEqual({ ...current, titles: { first: "book", future: 2 } })
  expect(current.titles.first).toBe("notes")
})

function Form({ scope, custom, available }: { scope: "grant" | "defaults"; custom: boolean; available: boolean }) {
  const [value, setValue] = useState<unknown>(current)
  const [legacy, setLegacy] = useState({ names: { html: "notes" } } as { names: Record<string, string> })
  const capabilities = !available ? [] : [custom ? { ...capability, settingsEditor: "edit" } : capability]
  return (
    <PluginViews.Provider value={{ views: available ? [view] : [], capabilities }}>
      {scope === "grant"
        ? <CapabilitySettings scope="grant" capabilities={capabilities} defaults={defaults} disabled={false}
            duckId="test" grants={[{id: capability.id, config: value}]} legacy={legacy}
            onChange={(grants, names) => { setValue(grants[0]?.config); setLegacy(names) }} />
        : <CapabilitySettings scope="defaults" capabilities={capabilities} defaults={{sample: value}}
            disabled={false} onChange={(next) => setValue(next.sample)} />}
      <output>{JSON.stringify({ value, legacy })}</output>
    </PluginViews.Provider>
  )
}

test("both scopes share groups and a custom editor, preserving a dirty draft across unload", async () => {
  const { createRoot } = await import("react-dom/client")
  mock.module(viewModuleUrl(view), () => ({
    settings: {
      edit: ({ scope, onChange }: SettingsView) =>
        <button onClick={() => onChange({ titles: { first: "changed" } })}>{scope} editor</button>,
    },
  }))
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  async function click(label: string) {
    const button = container.querySelector<HTMLElement>('[aria-label="' + label + '"]') ?? container.querySelector("button")
    if (!button) throw new Error("Missing " + label)
    await act(async () => button.click())
  }
  try {
    for (const scope of ["grant", "defaults"] as const) {
      const show = async (custom: boolean, available = true) => {
        await act(async () => {
          root.render(<UiProvider><Form key={scope} scope={scope} custom={custom} available={available} /></UiProvider>)
        })
      }
      await show(false)
      await click("configure")
      expect(container.textContent).toContain("Naming")
      expect(container.textContent).toContain("peek")
      await click("reset")
      const reset = JSON.parse(container.querySelector("output")!.textContent!)
      expect(reset.value.titles.future).toBe(2)
      expect(reset.value.titles.first).toBe(scope === "grant" ? "book" : undefined)
      if (scope === "grant") expect(reset.legacy.names.html).toBeUndefined()
      await show(true)
      expect(container.textContent).toContain(scope + " editor")
      await click("change")
      await show(true, false)
      expect(container.querySelector("output")?.textContent).toContain("changed")
      await show(true)
      expect(container.textContent).toContain(scope + " editor")
      expect(container.querySelector("output")?.textContent).toContain("changed")
    }
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

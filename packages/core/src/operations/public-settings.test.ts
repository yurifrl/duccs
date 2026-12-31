import { expect, test } from "bun:test"
import { emptySettings } from "@duck/contracts/settings-file"
import { z } from "zod"
import { publicSettings } from "./public-settings"

function pageDefaults() {
  const settings = emptySettings()
  settings.capabilityDefaults = {
    page: { titles: { main: "Old", legacy: "hidden" }, token: "private" },
    other: { preserved: true },
  }
  const { snapshot, apply } = publicSettings(settings, [], {
    page: {
      id: "page", description: "Page", tools: [], replay: "recorded", promptSection: "",
      publicSettings: ["titles"],
      configSchema: z.object({ titles: z.object({ main: z.string().trim() }), token: z.string() }),
    },
    other: {
      id: "other", description: "private", tools: [], replay: "recorded", promptSection: "",
      configSchema: z.object({ preserved: z.boolean() }),
    },
  })
  return { snapshot, update: (page: unknown) => apply({ revision: snapshot.revision, capabilityDefaults: { page } }) }
}

test("public settings normalize submitted fields and preserve hidden siblings", () => {
  const { snapshot, update } = pageDefaults()
  expect(snapshot.capabilityIds).toEqual(["page", "other"])
  expect(snapshot.capabilities.map(capability => capability.id)).toEqual(["page"])
  expect(JSON.stringify(snapshot)).not.toContain("private")
  expect(snapshot.capabilityDefaults).toEqual({ page: { titles: { main: "Old" } } })
  expect(update({ titles: { main: "  Notes  " } }).capabilityDefaults).toEqual({
    page: { titles: { main: "Notes", legacy: "hidden" }, token: "private" },
    other: { preserved: true },
  })
})

test("normalization cannot smuggle an unpublished field at any depth", () => {
  const { update } = pageDefaults()
  expect(() => update({ titles: { main: " Notes " }, token: "replacement" })).toThrow("Only published")
  expect(() => update({ titles: { main: " Notes ", legacy: "replacement" } })).toThrow("Only published")
})

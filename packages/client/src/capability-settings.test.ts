import { expect, test } from "bun:test"
import { settingAt, withSetting } from "@duck/contracts"
import { editFieldText, fieldErrors, fieldText, resetFields, settingsForm, toggleChoice } from "./capability-settings"

const schema = {
  title: "Sample",
  type: "object",
  properties: {
    titles: { type: "object", properties: { first: { type: "string", minLength: 2 } } },
    enabled: { type: "boolean" },
  },
}

test("the schema reports nested paths and Reset spares unknown keys", () => {
  const current = { titles: { first: "notes", future: 2 }, extra: [1, 2] }
  expect(fieldErrors(schema, { titles: { first: "x" } })["titles.first"]).toBeTruthy()
  expect(resetFields(schema, current, { titles: { first: "book" } })).toEqual({
    ...current, titles: { first: "book", future: 2 },
  })
  expect(resetFields(schema, current, undefined)).toEqual({ titles: { future: 2 }, extra: [1, 2] })
  expect(resetFields(schema, { titles: { first: "book" } }, undefined)).toBeUndefined()
  expect(current.titles.first).toBe("notes")
})

test("reset preserves an opaque object without declared fields", () => {
  const opaque = { hidden: { plugin: true } }
  expect(resetFields({ type: "object" }, opaque, undefined)).toBe(opaque)
  expect(resetFields({ type: "object" }, undefined, opaque)).toBe(opaque)
})

test("group order comes from registration and ungrouped fields keep schema order", () => {
  const form = settingsForm(schema, [{ id: "general", title: "General", fields: ["obsolete", "enabled"] }])
  expect(form.heading).toBe("Sample")
  expect(form.groups[0]).toMatchObject({ id: "general", title: "General", fields: [{ name: "enabled", kind: "boolean" }] })
  expect(form.fields.map(field => field.name)).toEqual(["titles"])
  expect(settingsForm(undefined).fields).toEqual([])
})

test("nested labels and paths keep literal dots, required marks and nullable types", () => {
  const { fields } = settingsForm({
    properties: {
      "page.titles": {
        properties: { "by-id": { type: ["null", "integer"], title: "Limit", description: "Per page" } },
        required: ["by-id"],
      },
    },
  })
  const parent = fields[0]
  if (parent.kind !== "object") throw new Error("Expected a nested field")
  const child = parent.fields[0]
  expect(child).toMatchObject({ label: "Limit *", description: "Per page", kind: "integer" })
  expect(child.path).toEqual(["page.titles", "by-id"])
  const updated = withSetting({ future: true }, child.path, 2)
  expect(updated).toEqual({ "page.titles": { "by-id": 2 }, future: true })
  expect(settingAt(updated, child.path)).toBe(2)
})

test("choices preserve primitives and multiselect edits retain unknown entries", () => {
  const { fields } = settingsForm({
    properties: {
      choice: { anyOf: [{ const: false }, { enum: [1, "1", 1] }, { type: "null" }] },
      multi: { type: "array", items: { oneOf: [{ const: 2 }, { const: true }] } },
    },
  })
  expect(fields[0]).toMatchObject({ kind: "choice", multiple: false, options: [false, 1, "1"] })
  expect(fields[1]).toMatchObject({ kind: "choice", multiple: true, options: [2, true] })
  expect(toggleChoice([2, "2", { future: true }], 2)).toEqual(["2", { future: true }])
  expect(toggleChoice(undefined, true)).toEqual([true])
  expect(toggleChoice([true], true)).toBeUndefined()
})

test("blank controls clear values, invalid numbers don't commit, and lines trim independently", () => {
  const edits: unknown[] = []
  const change = (next: unknown) => { edits.push(next) }
  editFieldText("number", "invalid", change)
  editFieldText("number", "Infinity", change)
  expect(edits).toHaveLength(0)
  editFieldText("integer", "-2.6", change)
  editFieldText("number", " 2.6 ", change)
  editFieldText("text", " name ", change)
  editFieldText("lines", " one \n \n two ", change)
  expect(edits).toEqual([-2, 2.6, " name ", ["one", "two"]])
  for (const kind of ["number", "integer", "text", "lines"] as const) editFieldText(kind, "", change)
  expect(edits.slice(4)).toEqual([undefined, undefined, undefined, undefined])
  expect(fieldText("number", Infinity)).toBe("")
  expect(fieldText("lines", ["one", 2])).toBe("one\n2")
  expect(fieldText("text", null)).toBe("")
})

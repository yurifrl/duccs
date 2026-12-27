import { expect, test } from "bun:test"
import { duckForImport } from "@duck/contracts"
import { duckIdForSave, existingDuck, hasUnsavedChanges, newDuck, specOf } from "./duck-draft"

const definition = { name: "Reviewer", id: "reviewer", instructions: "Review this.", enabled: false }
const personal = duckForImport(definition)
const builtIn = { ...personal, origin: "installed" as const, bundled: true as const }

test("a customized copy has its own name, ID, version and membership target", () => {
  const ducks = [builtIn, { ...personal, id: "reviewer-copy", name: "My reviewer" }]
  const editor = newDuck(ducks, builtIn, "room")
  expect(editor).toMatchObject({ duckId: "", expectedVersion: 0, addToRoom: "room" })
  expect(editor.draft.id).toBe("")
  expect(editor.draft.name).toBe("Reviewer copy 2")
  editor.draft.name = "Renamed reviewer"
  expect(hasUnsavedChanges(editor)).toBe(true)
  const saved = specOf(editor.draft, duckIdForSave(editor, ducks))
  expect(saved).toMatchObject({ id: "reviewer-copy-2", name: "Renamed reviewer", origin: "custom", enabled: false })
  expect(saved.bundled).toBeUndefined()
  expect(builtIn.name).toBe("Reviewer")
})

test("an unused imported ID stays intact even after another window updates the library", () => {
  const editor = newDuck([], personal)
  expect(duckIdForSave(editor, [personal])).toBe("reviewer")
  expect(editor.expectedVersion).toBe(0)
})

test("new names always get a free ID and editing a switched-off duck preserves its switch", () => {
  const blank = newDuck([builtIn])
  blank.draft.name = "Reviewer"
  expect(duckIdForSave(blank, [builtIn])).toBe("reviewer-2")
  blank.draft.name = "解説"
  expect(duckIdForSave(blank, [])).toBe("解説")
  const old = existingDuck(personal, 3)
  old.draft.name = "Changed"
  expect(specOf(old.draft, duckIdForSave(old, []))).toMatchObject({ id: "reviewer", enabled: false })
  expect(old.expectedVersion).toBe(3)
})

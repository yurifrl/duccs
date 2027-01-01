import { expect, test } from "bun:test"

import { applyPatch, applySnapshot } from "./store"

test("the header holds whether the core keeps pictures, and an older host's snapshot says nothing", () => {
  const store = applySnapshot({ documents: [], pictures: true })
  expect(store.header.pictures).toBe(true)
  expect(applySnapshot({ documents: [], roomId: "r" }, store).header.pictures).toBe(true)
  const registrations = { generation: 1, views: [], capabilities: [], tabTypes: [], renderers: [] }
  expect(applyPatch(store, [], registrations).header.pictures).toBe(true)
  expect(applySnapshot({ documents: [], pictures: false }, store).header.pictures).toBe(false)
  expect(applySnapshot({ documents: [] }, store).header.pictures).toBeUndefined()
})

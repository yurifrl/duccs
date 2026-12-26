import { describe, expect, test } from "bun:test"

import { callContext, fakeCore } from "../test-support"
import { explainWrite } from "./explain-write"

/** The duck's markdown tab, as the core writes one for a spec whose tab types name it. */
const TAB = {
  kind: "tab" as const,
  id: "tab_notes",
  body: { id: "tab_notes", roomId: "room-1", duckId: "dana", type: "markdown", title: "Notes" },
}

describe("explain_write", () => {
  test("each call writes the whole text as the next version of the tab", async () => {
    const core = fakeCore([TAB])
    const ctx = callContext(core)

    const first = await explainWrite.execute({ tabId: TAB.id, text: "# one" }, ctx)
    const second = await explainWrite.execute({ tabId: TAB.id, text: "# one\n\nand two" }, ctx)

    // The seeded tab is the document's version 1, so each call is the one after it.
    expect(first.output).toContain("version 2")
    expect(second.output).toContain("version 3")
    const written = await core.services.engine.reader.document("tab", "tab_notes")
    expect(written?.version).toBe(3)
    expect(written?.body).toEqual({ ...TAB.body, text: "# one\n\nand two" })
  })

  test("refuses an unknown page id", async () => {
    const core = fakeCore()
    const result = await explainWrite.execute({ tabId: TAB.id, text: "# one" }, callContext(core))

    expect(result.output).toContain("No matching markdown page")
    expect(core.commits.length).toBe(0)
  })

  test("an empty write is refused before anything is committed", async () => {
    const core = fakeCore([TAB])
    await expect(explainWrite.execute({ text: "" }, callContext(core))).rejects.toThrow()
    expect(core.commits.length).toBe(0)
  })
})

test("markdown pages can share a title and only their owner can edit them in this chat", async () => {
  const core = fakeCore()
  const ctx = callContext(core)
  const create = (text: string) => explainWrite.execute({ title: "Notes", text }, ctx)
  await Promise.all([create("one"), create("two")])
  const { items } = await core.services.engine.reader.documents("tab")
  expect(items).toHaveLength(2)
  const first = items[0]
  if (!first) throw new Error("missing page")
  const edit = { tabId: first.id, text: "edited" }
  await Promise.all([
    explainWrite.execute(edit, { ...ctx, roomId: "elsewhere" }),
    explainWrite.execute(edit, { ...ctx, duckId: "another" }),
  ])
  expect(core.commits).toHaveLength(2)
  await explainWrite.execute(edit, ctx)
  expect((await core.services.engine.reader.document("tab", first.id))?.body)
    .toMatchObject({ title: "Notes", text: "edited", pinned: false })
})

test("the producing Markdown grant names a new page only", async () => {
  const core = fakeCore()
  const ctx = callContext(core, { capabilityId: "markdown", config: { pageTitle: " notes " } })
  const result = await explainWrite.execute({ text: "# one" }, ctx)
  expect(result.output).toContain('"notes"')
  const first = core.commits[0].documents?.[0]
  expect(first?.body).toMatchObject({ producerId: "markdown", title: "notes", titleOrigin: "grant", pinned: false })
  const next = await explainWrite.execute({ text: "# second", tabId: first?.id, title: "replacement" }, ctx)
  expect(next.output).toContain('"notes"')
})

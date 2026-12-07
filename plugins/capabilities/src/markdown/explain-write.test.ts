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

    const first = await explainWrite.execute({ text: "# one" }, ctx)
    const second = await explainWrite.execute({ text: "# one\n\nand two" }, ctx)

    // The seeded tab is the document's version 1, so each call is the one after it.
    expect(first.output).toContain("version 2")
    expect(second.output).toContain("version 3")
    const written = await core.services.engine.reader.document("tab", "tab_notes")
    expect(written?.version).toBe(3)
    expect(written?.body).toEqual({ ...TAB.body, text: "# one\n\nand two" })
  })

  test("refuses a duck with no markdown tab, naming what its spec is missing", async () => {
    const core = fakeCore()
    const result = await explainWrite.execute({ text: "# one" }, callContext(core))

    expect(result.output).toContain("no markdown tab")
    expect(core.commits.length).toBe(0)
  })

  test("an empty write is refused before anything is committed", async () => {
    const core = fakeCore([TAB])
    await expect(explainWrite.execute({ text: "" }, callContext(core))).rejects.toThrow()
    expect(core.commits.length).toBe(0)
  })
})

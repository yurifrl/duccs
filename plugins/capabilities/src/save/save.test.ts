import { describe, expect, test } from "bun:test"
import type { CoreServices } from "@duck/contracts"

import { callContext, fakeCore } from "../test-support"
import { saveCapability } from "./index"
import { saveTool } from "./tool"

/** A core whose save targets are the named ones, so a run has something to land in (§10). */
const coreWithTargets = (...targets: string[]) => fakeCore([], { saveTargets: targets })

describe("save", () => {
  test("hands the call to the port and answers the path it wrote", async () => {
    const core = coreWithTargets("notes")
    const result = await saveTool.execute(
      { target: "notes", kind: "message", id: "msg-1" },
      callContext(core),
    )

    // The tool names what to write; the core resolves the entry and hands it to the target.
    expect(core.saved).toEqual([{ target: "notes", kind: "message", id: "msg-1", version: undefined }])
    expect(result.output).toBe("Saved msg-1 through notes to /saved/notes/msg-1.md.")
  })

  test("passes the surface version through unresolved", async () => {
    const core = coreWithTargets("notes")
    const result = await saveTool.execute(
      { target: "notes", kind: "surface", id: "surface-1", version: 3 },
      callContext(core),
    )

    expect(core.saved).toEqual([
      { target: "notes", kind: "surface", id: "surface-1", version: 3 },
    ])
    expect(result.output).toBe("Saved surface-1 through notes to /saved/notes/surface-1.md.")
  })

  test("answers a target the app does not have with the port's one line", async () => {
    const core = coreWithTargets("notes")
    const result = await saveTool.execute(
      { target: "notion", kind: "message", id: "msg-1" },
      callContext(core),
    )

    expect(result.output).toContain("notion")
    expect(result.output).toStartWith("Could not save msg-1 through notion:")
    expect(core.saved).toEqual([])
  })

  test("refuses a version named for a message, without calling the port", async () => {
    const core = coreWithTargets("notes")
    const result = await saveTool.execute(
      { target: "notes", kind: "message", id: "msg-1", version: 2 },
      callContext(core),
    )

    expect(result.output).toContain("no versions")
    expect(core.saved).toEqual([])
  })

  test("reports a folder that refuses the write as one line, never a throw", async () => {
    const core = coreWithTargets("notes")
    const refusing: CoreServices = {
      ...core.services,
      save: {
        targets: () => [{ id: "notes", name: "Notes" }],
        async run() {
          throw new Error("the folder is read-only")
        },
      },
    }
    const result = await saveTool.execute(
      { target: "notes", kind: "message", id: "msg-1" },
      callContext(core, { services: refusing }),
    )

    expect(result.output).toBe("Could not save msg-1 through notes: the folder is read-only")
  })

  test("ships the tool on the capability, with no targets of its own", () => {
    expect(saveCapability.tools.map((tool) => tool.name)).toEqual(["save"])
    expect(saveCapability.replay).toBe("recorded")
  })
})

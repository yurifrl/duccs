import { describe, expect, test } from "bun:test"
import { CommandError } from "../src/command-error"

class Refused extends CommandError {
  constructor(message: string) {
    super("refused", message)
  }
}

describe("a command's own error", () => {
  test("is recognised when another copy of the class made it, as a packaged plugin's does", async () => {
    // A second evaluation of the module, which is what a plugin bundled by itself carries.
    const again = "../src/command-error.ts?copy"
    const copy = (await import(again)) as typeof import("../src/command-error")
    expect(copy.CommandError).not.toBe(CommandError)
    const thrown = new copy.CommandError("refused", "This is the newest build.")
    expect(thrown instanceof CommandError).toBe(true)
    expect(new CommandError("stale", "Changed.") instanceof copy.CommandError).toBe(true)
    expect(thrown.code).toBe("refused")
    expect(thrown.message).toBe("This is the newest build.")
  })

  test("is still told apart from other errors and from its own subclasses", () => {
    expect(new Error("no") instanceof CommandError).toBe(false)
    expect({ code: "refused", message: "no", name: "CommandError" } instanceof CommandError).toBe(false)
    const nothing: unknown = null
    expect(nothing instanceof CommandError).toBe(false)
    const refused = new Refused("no")
    expect(refused instanceof CommandError).toBe(true)
    expect(refused instanceof Refused).toBe(true)
    expect(new CommandError("refused", "no") instanceof Refused).toBe(false)
  })
})

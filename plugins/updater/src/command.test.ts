import { afterEach, describe, expect, spyOn, test } from "bun:test"

import { type AppUpdate, CommandError } from "@duck/contracts"

import { main } from "./command"
import type { Updater } from "./install"

/** A copy of DUCCS that answers a check with `update`, and an install with `installed`. */
function copy(parts: Partial<Updater> & { update?: AppUpdate | null } = {}): Updater {
  return {
    running: "0.3.0",
    owned: true,
    check: async () => parts.update ?? null,
    install: async () => "0.3.1",
    ...parts,
  }
}

const said = spyOn(console, "log").mockImplementation(() => {})
const warned = spyOn(console, "error").mockImplementation(() => {})
afterEach(() => {
  said.mockClear()
  warned.mockClear()
})
const printed = () => said.mock.calls.map(([line]) => line).join("\n")

describe("ducc update", () => {
  test("anything but check or install is a misuse", async () => {
    expect(await main([], copy())).toBe(2)
    expect(await main(["check", "now"], copy())).toBe(2)
    expect(await main(["upgrade"], copy())).toBe(2)
    expect(warned.mock.calls[0]?.[0]).toContain("ducc update check")
    expect(said).not.toHaveBeenCalled()
  })

  test("a check names the build that replaces this copy and how to install it", async () => {
    const update = { version: "0.3.1", current: "0.3.0", notes: "### Fixes\n\n- one\n" }
    expect(await main(["check"], copy({ update }))).toBe(0)
    expect(printed()).toBe(
      "DUCCS 0.3.1 is available. You have 0.3.0.\n\n### Fixes\n\n- one\n\nInstall it with: ducc update install",
    )
  })

  test("a check says when this is the newest build", async () => {
    expect(await main(["check"], copy())).toBe(0)
    expect(printed()).toBe("DUCCS 0.3.0 is the newest build.")
  })

  test("a check says when the copy is somebody else's to replace", async () => {
    expect(await main(["check"], copy({ owned: false }))).toBe(0)
    expect(printed()).toBe("DUCCS 0.3.0. This copy is updated by whatever installed it.")
  })

  test("a check says when a build is installed and waits for the next start", async () => {
    const update = { version: "0.3.1", current: "0.3.0", notes: "", blocked: "It is installed and starts the next time DUCCS does." }
    expect(await main(["check"], copy({ update }))).toBe(0)
    expect(printed()).toBe("DUCCS 0.3.1. It is installed and starts the next time DUCCS does.")
  })

  test("an install says what it installed", async () => {
    expect(await main(["install"], copy())).toBe(0)
    expect(printed()).toBe("DUCCS 0.3.1 is installed. It starts the next time DUCCS does.")
  })

  test("a refused install says why and exits as a refusal", async () => {
    const install = async () => {
      throw new CommandError("refused", "This is the newest build.")
    }
    expect(await main(["install"], copy({ install }))).toBe(3)
    expect(warned.mock.calls[0]?.[0]).toBe("This is the newest build.")
  })

  test("a feed that cannot be reached is a failure", async () => {
    const check = async () => {
      throw new CommandError("unavailable", "The update feed answered 404.")
    }
    expect(await main(["check"], copy({ check }))).toBe(1)
    expect(warned.mock.calls[0]?.[0]).toBe("The update feed answered 404.")
  })
})

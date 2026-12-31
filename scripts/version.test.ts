import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, test } from "bun:test"
import { buildVersion } from "./version"

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function rootWith(version: string) {
  const root = mkdtempSync(join(tmpdir(), "ducc-version-"))
  roots.push(root)
  writeFileSync(join(root, "VERSION"), version)
  return root
}

const at = new Date("2026-12-31T15:30:59Z")

describe("the version a build carries", () => {
  test("a release carries the file's version and a nightly is named after it", () => {
    const root = rootWith("0.3.0\n")
    expect(buildVersion(root, "stable", at)).toBe("0.3.0")
    expect(buildVersion(root, "nightly", at)).toBe("0.3.0-nightly.202612311530")
  })

  test("a release is refused a nightly's name and a number with a leading zero", () => {
    expect(() => buildVersion(rootWith("0.3.0-nightly.202612311530"), "stable", at)).toThrow(/not a nightly's/)
    expect(() => buildVersion(rootWith("0.03.0"), "stable", at)).toThrow(/must hold X\.Y\.Z/)
  })
})

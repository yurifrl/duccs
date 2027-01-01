import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { VERSION_FILE, channelOf, isRelease, nightlyVersion, readVersion, releaseOf } from "../src/version"

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function rootWith(version: string): string {
  const root = mkdtempSync(join(tmpdir(), "ducc-version-"))
  roots.push(root)
  writeFileSync(join(root, VERSION_FILE), version)
  return root
}

describe("the version a build carries", () => {
  test("a release is three numbers, read without the line ending", () => {
    expect(readVersion(rootWith("0.3.0\n"))).toBe("0.3.0")
  })

  test("only three plain numbers name a release", () => {
    expect(["0.3.0", "1.0.0", "10.20.30"].every(isRelease)).toBe(true)
    expect(["1.0", "v1.0.0", "1.0.0-nightly.202612311530", "01.0.0", "1.0.0 ", "minor"].some(isRelease)).toBe(false)
  })

  test("a build of main is named after its release and its minute", () => {
    const nightly = nightlyVersion("0.3.0", new Date("2026-12-31T15:30:59Z"))
    expect(nightly).toBe("0.3.0-nightly.202612311530")
    expect(readVersion(rootWith(nightly))).toBe(nightly)
  })

  test("a later build of main sorts after an earlier one, and after its base changes", () => {
    const first = nightlyVersion("0.3.0", new Date("2026-12-31T15:30:00Z"))
    const second = nightlyVersion("0.3.0", new Date("2027-01-01T00:00:00Z"))
    const next = nightlyVersion("0.4.0", new Date("2027-01-01T00:01:00Z"))
    expect(Bun.semver.order(second, first)).toBe(1)
    expect(Bun.semver.order(next, second)).toBe(1)
  })

  test("anything else is refused where it is read", () => {
    for (const bad of ["", "v0.3.0", "0.3", "0.3.0-rc.1", "0.3.0-nightly.today", "01.2.3"]) {
      expect(() => readVersion(rootWith(bad))).toThrow(/must hold X\.Y\.Z/)
    }
    expect(() => nightlyVersion("0.3.0-nightly.202612311530", new Date())).toThrow(/named after a release/)
  })

  test("the channel and the release follow from the name", () => {
    expect(channelOf("0.3.0")).toBe("stable")
    expect(channelOf("0.3.0-nightly.202612311530")).toBe("nightly")
    expect(releaseOf("0.3.0")).toBe("0.3.0")
    expect(releaseOf("0.3.0-nightly.202612311530")).toBe("0.3.0")
  })
})

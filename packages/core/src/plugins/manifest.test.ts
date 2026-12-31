import { describe, expect, test } from "bun:test"
import { satisfiesBuildVersion } from "./manifest"

describe("the app version a plugin asks for (§2)", () => {
  test("a release meets the ranges it falls in", () => {
    expect(satisfiesBuildVersion("0.3.0", ">=0.1.0")).toBe(true)
    expect(satisfiesBuildVersion("0.3.0", ">=0.4.0")).toBe(false)
    expect(satisfiesBuildVersion("0.3.0", "*")).toBe(true)
  })

  test("a build between releases meets what its release meets", () => {
    const nightly = "0.3.0-nightly.202612311530"
    expect(satisfiesBuildVersion(nightly, ">=0.1.0")).toBe(true)
    expect(satisfiesBuildVersion(nightly, ">=0.3.0")).toBe(true)
    expect(satisfiesBuildVersion(nightly, ">=0.4.0")).toBe(false)
  })
})

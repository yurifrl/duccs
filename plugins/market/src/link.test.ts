import { afterEach, describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { linkIdentity, parseLink, pickKind } from "./link"
import { duckSpec, fixtures, skillFiles } from "./testing"
const fx = fixtures()
afterEach(() => fx.cleanup())

describe("a pasted address (§9)", () => {
  test("names the repository, the ref and the folder inside it", () => {
    expect(parseLink("https://github.com/our/skills/tree/main/duck-reading")).toEqual({
      git: "https://github.com/our/skills.git",
      ref: "main",
      path: "duck-reading",
    })
    expect(parseLink("https://github.com/our/skills")).toEqual({
      git: "https://github.com/our/skills.git",
      ref: "HEAD",
    })
  })

  test("reads a spec's blob URL as the file it points at", () => {
    expect(parseLink("https://github.com/our/ducks/blob/v1/quack.json")).toEqual({
      git: "https://github.com/our/ducks.git",
      ref: "v1",
      path: "quack.json",
    })
  })

  test("a folder that is not a repository is its own source", () => {
    const folder = fx.folder(skillFiles("reading"))
    expect(parseLink(`  ${folder}  `)).toEqual({ git: resolve(folder), ref: "HEAD" })
  })

  test("refuses what it cannot place", () => {
    expect(() => parseLink("")).toThrow("needs an address")
    expect(() => parseLink("--upload-pack=evil")).toThrow("never starts with a flag")
    expect(() => parseLink("just some words")).toThrow("needs a git address or a folder")
  })
})

describe("the kind a fetched tree is (§9)", () => {
  test("a skill folder holding SKILL.md, whatever else it holds", () => {
    const folder = fx.folder({ ...skillFiles("reading"), "reference/deep/notes.md": "x" })
    expect(pickKind(folder)).toBe("skill")
  })

  test("a plugin folder holding plugin.json", () => {
    const folder = fx.folder({
      "plugin.json": JSON.stringify({ id: "shelf", name: "Shelf", version: "1.0.0", appVersion: ">=0.0.0" }),
      "src/index.ts": "export default () => ({})",
    })
    expect(pickKind(folder)).toBe("plugin")
  })

  test("a duck spec, as a folder's JSON or as the file a link names", () => {
    const spec = JSON.stringify(duckSpec("quack"))
    expect(pickKind(fx.folder({ "quack.json": spec }))).toBe("duck")
    expect(pickKind(fx.folder({ "exported.json": spec, "quack.json": "unused" }))).toBe("duck")
  })

  test("refuses a tree that is none of the three", () => {
    expect(() => pickKind(fx.folder({ "README.md": "# nothing" }))).toThrow("is none of a skill")
  })

  test("refuses a tree that is more than one kind at once", () => {
    const folder = fx.folder({
      ...skillFiles("reading"),
      "plugin.json": JSON.stringify({ id: "shelf", name: "Shelf", version: "1.0.0", appVersion: ">=0.0.0" }),
    })
    expect(() => pickKind(folder)).toThrow("more than one kind at once: skill, plugin")
  })
})

describe("what a link's entry is called (§9)", () => {
  test("a skill installs under the name its own header states", () => {
    const folder = fx.folder(skillFiles("reading"))
    expect(linkIdentity(folder, "skill")).toEqual({ id: "reading", name: "reading" })
  })

  test("a plugin under the id and name its manifest states", () => {
    const folder = fx.folder({
      "plugin.json": JSON.stringify({ id: "shelf", name: "Shelf", version: "1.0.0", appVersion: ">=0.0.0" }),
    })
    expect(linkIdentity(folder, "plugin")).toEqual({ id: "shelf", name: "Shelf" })
  })

  test("a duck under the id and name its spec states", () => {
    const folder = fx.folder({ "quack.json": JSON.stringify(duckSpec("quack", "Quack")) })
    expect(linkIdentity(folder, "duck")).toEqual({ id: "quack", name: "Quack" })
  })
})

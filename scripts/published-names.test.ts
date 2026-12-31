import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { NIGHTLY_TAG, TARGETS, assetUrl, cliFile, desktopFile, feedUrl, tagOf } from "../packages/contracts/src/distribution"

/**
 * The names a release publishes are decided in distribution.ts, which a shell script, a Homebrew
 * cask and a workflow cannot import. Each of them writes the names out, so they are read here
 * and held to the ones the build produces: a rename on either side fails this test instead of
 * leaving an installer that downloads nothing.
 */
const repo = resolve(import.meta.dir, "..")
const read = (path: string) => readFileSync(join(repo, path), "utf8")

/** The releases address distribution.ts builds every other one from. */
const releases = feedUrl("stable").replace(/\/latest\/download\/[^/]+$/, "")

/** A text with each `name=value` substituted the way the shell or Ruby would. */
function filled(text: string, values: Record<string, string>): string {
  return Object.entries(values).reduce((out, [name, value]) => out.replaceAll(name, value), text)
}

describe("the names a release publishes", () => {
  test("install.sh downloads the command line archive of each platform from each channel", () => {
    const script = read("install.sh")
    for (const target of TARGETS.filter(target => target.platform !== "win32")) {
      const [os, arch] = target.id.split("-") as [string, string]
      const named = filled(script, { "$os": os, "$arch": arch })
      expect(named).toContain(`file="${cliFile(target)}"`)
    }
    const stable = feedUrl("stable").replace(/\/[^/]+$/, "")
    const nightly = assetUrl(NIGHTLY_TAG, "").replace(/\/$/, "")
    expect(script).toContain(`\nreleases="${releases}"\n`)
    const urls = filled(script, { "$releases": releases })
    expect(urls).toContain(`from="${nightly}"`)
    expect(urls).toContain(`from="${stable}"`)
  })

  test("the casks download the disk image of each Mac from the release they name", () => {
    const macs = TARGETS.filter(target => target.platform === "darwin")
    const arches = macs.map(target => target.id.split("-")[1]!)
    const pinned = read("packaging/homebrew/yurifrl-duccs.rb")
    const rolling = read("packaging/homebrew/yurifrl-duccs@nightly.rb")
    for (const cask of [pinned, rolling]) {
      for (const arch of arches) expect(cask).toContain(`"${arch}"`)
    }
    for (const target of macs) {
      const arch = target.id.split("-")[1]!
      const file = desktopFile("dmg", target)
      expect(filled(pinned, { "#{version}": "0.3.0", "#{arch}": arch })).toContain(`url "${assetUrl(tagOf("0.3.0"), file)}"`)
      expect(filled(rolling, { "#{arch}": arch })).toContain(`url "${assetUrl(NIGHTLY_TAG, file)}"`)
    }
  })

  test("the README links to the releases the build publishes to", () => {
    const linked = read("README.md").match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases/g) ?? []
    expect([...new Set(linked)]).toEqual([releases])
  })

  test("the release workflow reads the disk images it checksums by the names the build gives them", () => {
    const workflow = read(".github/workflows/release.yml")
    for (const target of TARGETS.filter(target => target.platform === "darwin")) {
      expect(workflow).toContain(`checksum ${desktopFile("dmg", target)}`)
    }
    const build = read(".github/workflows/build.yml")
    expect(filled(build, { "${{ matrix.target }}": "macos-arm64" })).toContain(
      `dist/release/${desktopFile("dmg", TARGETS[0])}`,
    )
    for (const { id } of TARGETS) expect(build).toContain(`target: ${id},`)
  })
})

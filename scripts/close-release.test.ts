import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tagOf } from "../packages/contracts/src/distribution"
import { readVersion, releaseOf } from "../packages/contracts/src/version"
import { QUOTING, bumped, nextVersion, partFor, quoted, requote } from "./close-release"

const commits = (...subjects: string[]) => subjects.map((subject, index) => ({ sha: `c${index}`, subject }))

describe("the version a release gets", () => {
  test("a fix moves the last number, a feature the middle one, a breaking change the first", () => {
    expect(partFor(commits("fix(web): stop a flicker", "docs: say more", "chore: tidy"))).toBe("patch")
    expect(partFor(commits("fix: one", "feat(desktop): add a menu"))).toBe("minor")
    expect(partFor(commits("feat: one", "refactor(core)!: drop the old lock"))).toBe("major")
    expect(partFor(commits("feat!: start over"))).toBe("major")
  })

  test("a commit that only mentions a feature or an exclamation mark moves nothing more", () => {
    expect(partFor(commits("fix: features are listed again", "docs: feat! is how a break is marked"))).toBe("patch")
  })

  test("moving a number sets the ones after it to zero", () => {
    expect(bumped("1.4.7", "patch")).toBe("1.4.8")
    expect(bumped("1.4.7", "minor")).toBe("1.5.0")
    expect(bumped("1.4.7", "major")).toBe("2.0.0")
  })

  test("the commits decide when nothing is asked, and what is asked wins", () => {
    const work = commits("feat: add a thing", "fix: mend another")
    expect(nextVersion("0.2.1", work)).toBe("0.3.0")
    expect(nextVersion("0.2.1", work, "patch")).toBe("0.2.2")
    expect(nextVersion("0.2.1", work, "major")).toBe("1.0.0")
    expect(nextVersion("0.2.1", work, "1.0.0")).toBe("1.0.0")
  })

  test("a version that is not one, or that does not come after the current one, is refused", () => {
    const work = commits("fix: one")
    expect(() => nextVersion("1.0.0", work, "v1.1.0")).toThrow(/is not a version/)
    expect(() => nextVersion("1.0.0", work, "1.1")).toThrow(/is not a version/)
    expect(() => nextVersion("1.0.0", work, "1.0.0")).toThrow(/does not come after/)
    expect(() => nextVersion("1.0.0", work, "0.9.9")).toThrow(/does not come after/)
  })
})

describe("where a release is quoted", () => {
  const line = "nix run github:yurifrl/duccs/v0.2.1 -- --version\nnix run github:yurifrl/duccs/v0.2.1#ducc -- --help\n"

  test("every quote of a release is moved to the new one, and nothing else is", () => {
    const text = `${line}See github:someone/else/v0.2.1 and https://github.com/yurifrl/duccs/releases/latest.\n`
    const moved = requote(text, "1.0.0")
    expect(quoted(moved)).toEqual(["v1.0.0", "v1.0.0"])
    expect(moved).toContain("github:someone/else/v0.2.1")
    expect(moved).toContain("https://github.com/yurifrl/duccs/releases/latest")
  })

  test("the files that quote the release name the one this checkout holds", () => {
    const repo = resolve(import.meta.dir, "..")
    const current = tagOf(releaseOf(readVersion(repo)))
    for (const file of QUOTING) {
      const tags = quoted(readFileSync(join(repo, file), "utf8"))
      // Each of them gives the line that runs a release with Nix, which is where the quote is.
      expect(`${file}: ${tags.length > 0 ? "quotes a release" : "quotes none"}`).toBe(`${file}: quotes a release`)
      for (const tag of tags) expect(`${file}: ${tag}`).toBe(`${file}: ${current}`)
    }
  })
})

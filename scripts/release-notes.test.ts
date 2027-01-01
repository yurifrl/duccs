import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { changesSince, previousRelease, releaseNotes } from "./release-notes"

describe("release notes from commits", () => {
  test("commits are grouped by their type, in a fixed order, under the release they follow", () => {
    const notes = releaseNotes([
      { sha: "a1", subject: "fix(web): keep the draft on reload" },
      { sha: "b2", subject: "feat(market): install plugins from remote sources" },
      { sha: "c3", subject: "chore(tests): move the duck cases" },
      { sha: "d4", subject: "feat!: drop the old socket" },
      { sha: "e5", subject: "style: format" },
      { sha: "f6", subject: "wip" },
      { sha: "07", subject: "banana(core): something" },
    ], "v0.2.1")
    expect(notes).toBe([
      "Since `v0.2.1`:",
      "",
      "**Features**",
      "- b2 market: install plugins from remote sources",
      "- d4 drop the old socket",
      "",
      "**Fixes**",
      "- a1 web: keep the draft on reload",
      "",
      "**Maintenance**",
      "- c3 tests: move the duck cases",
      "- e5 format",
      "",
      "**Other**",
      "- f6 wip",
      "- 07 core: something",
      "",
    ].join("\n"))
  })

  test("a first release has nothing to follow, and an empty range says so", () => {
    expect(releaseNotes([{ sha: "a1", subject: "docs: say what it does" }])).toBe("**Docs**\n- a1 say what it does\n")
    expect(releaseNotes([], "v0.2.1")).toBe("No changes since `v0.2.1`.\n")
    expect(releaseNotes([])).toBe("No changes.\n")
  })
})

describe("the release before", () => {
  let repo: string
  /** Each test here runs a few dozen git commands, which take seconds on a busy machine. */
  const PATIENCE_MS = 30_000

  beforeEach(async () => { repo = await mkdtemp(join(tmpdir(), "ducc-notes-")) })
  afterEach(() => rm(repo, { recursive: true, force: true }))

  function git(...args: string[]): string {
    const options = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false"]
    const run = Bun.spawnSync(["git", ...options, ...args], { cwd: repo })
    if (run.exitCode) throw new Error(run.stderr.toString())
    return run.stdout.toString().trim()
  }

  function commit(subject: string): string {
    git("commit", "--quiet", "--allow-empty", "-m", subject)
    return git("rev-parse", "HEAD")
  }

  /** Tags a release the way the workflow leaves it: one commit off the branch, holding its sources. */
  async function seal(version: string, source: string) {
    git("checkout", "--quiet", "--detach", source)
    await mkdir(join(repo, "packaging/nix"), { recursive: true })
    await writeFile(join(repo, "packaging/nix/sources.json"), JSON.stringify({ version, commit: source }))
    git("add", "packaging")
    git("commit", "--quiet", "-m", `chore(nix): package ${version}`)
    git("tag", "-a", `v${version}`, "-m", version)
    git("checkout", "--quiet", "main")
  }

  test("is found across its sealed tag, and its history starts at the commit that was built", async () => {
    git("init", "--quiet", "-b", "main")
    const first = commit("feat: one")
    await seal("1.0.0", first)
    const second = commit("feat: two")

    expect(previousRelease(repo, second, "v1.0.1")).toEqual({ name: "v1.0.0", commit: first })
    await seal("1.0.1", second)
    expect(previousRelease(repo, second, "v1.0.1")).toEqual({ name: "v1.0.0", commit: first })
    expect(previousRelease(repo, commit("feat: three"))).toEqual({ name: "v1.0.1", commit: second })
  }, PATIENCE_MS)

  test("may be a tag that is not sealed", () => {
    git("init", "--quiet", "-b", "main")
    const first = commit("feat: one")
    git("tag", "-a", "v0.9.0", "-m", "0.9.0")

    expect(previousRelease(repo, commit("feat: two"))).toEqual({ name: "v0.9.0", commit: first })
  }, PATIENCE_MS)

  test("says what changed since it, or since the build before while history still holds that", async () => {
    git("init", "--quiet", "-b", "main")
    const first = commit("feat: one")
    await seal("1.0.0", first)
    const second = commit("fix: two")
    const third = commit("feat: three")
    const short = (sha: string) => git("rev-parse", "--short", sha)
    const two = { sha: short(second), subject: "fix: two" }
    const three = { sha: short(third), subject: "feat: three" }

    expect(changesSince(repo, third, { releasing: "v1.1.0" })).toEqual({ previous: "v1.0.0", commits: [three, two] })
    expect(changesSince(repo, third, { since: second })).toEqual({ previous: short(second), commits: [three] })
    const gone = git("rev-parse", "v1.0.0^{commit}")
    expect(changesSince(repo, third, { since: gone })).toEqual({ previous: "v1.0.0", commits: [three, two] })
    expect(changesSince(repo, first, { releasing: "v1.0.0" })).toEqual({ commits: [{ sha: short(first), subject: "feat: one" }] })
  }, PATIENCE_MS)

  test("leaves out what the release machinery commits about a release itself", async () => {
    git("init", "--quiet", "-b", "main")
    const first = commit("feat: one")
    await seal("1.0.0", first)
    // What main holds after a release: the Nix sources the release recorded, then the next version.
    commit("chore(nix): package 1.0.0 [skip ci]")
    expect(changesSince(repo, "HEAD")).toEqual({ previous: "v1.0.0", commits: [] })
    const fix = commit("fix: two")
    const end = commit("chore(release): 1.0.1")
    commit("chore(deps): update a package")

    const subjects = (to: string) => changesSince(repo, to).commits.map(({ subject }) => subject)
    expect(subjects(end)).toEqual(["fix: two"])
    expect(subjects("HEAD")).toEqual(["chore(deps): update a package", "fix: two"])
    expect(fix).toHaveLength(40)
  }, PATIENCE_MS)
})

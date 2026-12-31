import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { createSkill } from "./commands"
import { readSkill } from "./inspect"
import { createCatalogSource } from "./source"
import { duckSpec, entry, fixtures, skillFiles } from "./testing"

const fx = fixtures()
afterEach(() => fx.cleanup())

describe("installing a skill at its pinned commit (§9)", () => {
  test("writes the folder where the app reads it and records the commit", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "duck-notes", kind: "skill", source: { git: dir, ref: commit } }),
    ])

    const report = await createCatalogSource(project.options).install({ entryId: "duck-notes" })

    expect(report.ok).toBe(true)
    expect(report.commit).toBe(commit)
    expect(report.previousCommit).toBeUndefined()
    expect(readFileSync(join(project.paths.skills, "duck-notes", "SKILL.md"), "utf8")).toContain(
      "name: duck-notes",
    )
    expect(existsSync(join(project.paths.skills, "duck-notes", ".git"))).toBe(false)
  })

  test("installing the same commit again names the commit it did not replace", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "duck-notes", kind: "skill", source: { git: dir, ref: commit } }),
    ])
    const source = createCatalogSource(project.options)

    await source.install({ entryId: "duck-notes" })
    const again = await source.install({ entryId: "duck-notes" })

    expect(again.ok).toBe(true)
    expect(again.commit).toBe(commit)
    expect(again.previousCommit).toBe(commit)
  })

  test("names the ids it holds when one is not among them", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "duck-notes", kind: "skill", source: { git: dir, ref: commit } }),
    ])

    await expect(
      createCatalogSource(project.options).install({ entryId: "duck-quills" }),
    ).rejects.toThrow("the catalog lists no duck-quills")
  })
})

describe("installing a plugin (§9)", () => {
  test("writes it under the id its manifest states", async () => {
    const { dir, commit } = fx.repo({
      "plugin.json": JSON.stringify({
        id: "shelf",
        name: "Shelf",
        version: "1.0.0",
        appVersion: ">=0.0.0",
      }),
      "src/index.ts": "export default () => ({})\n",
    })
    const project = fx.project([
      entry({ id: "shelf", kind: "plugin", source: { git: dir, ref: commit } }),
    ])

    const report = await createCatalogSource(project.options).install({ entryId: "shelf" })

    expect(report.ok).toBe(true)
    expect(report.kind).toBe("plugin")
    expect(existsSync(join(project.paths.plugins, "shelf", "plugin.json"))).toBe(true)
  })
})

describe("installing a duck (§9)", () => {
  test("writes the spec through the host's duck registry", async () => {
    const { dir, commit } = fx.repo({ "quack.json": JSON.stringify(duckSpec("quack", "Quack")) })
    const project = fx.project([
      entry({ id: "quack", kind: "duck", source: { git: dir, ref: commit } }),
    ])

    const bases: Array<number | undefined> = []
    project.options.host.ducks.save = async (_spec, expectedVersion) => {
      bases.push(expectedVersion)
    }
    const source = createCatalogSource(project.options)
    const report = await source.install({ entryId: "quack", expectedVersion: 2 })
    await source.update("quack", 3)
    expect(bases).toEqual([2, 3])
    expect(report.ok).toBe(true)
    expect(report.entryId).toBe("quack")
    expect(report.commit).toBe(commit)
  })
})

describe("looking at one entry before it is added (§9)", () => {
  test("a duck entry's inspection carries the document it would land as", async () => {
    const { dir, commit } = fx.repo({ "quack.json": JSON.stringify(duckSpec("quack", "Quack")) })
    const project = fx.project([
      entry({ id: "quack", kind: "duck", source: { git: dir, ref: commit } }),
    ])

    const inspection = await createCatalogSource(project.options).inspect({ entryId: "quack" })

    expect(inspection.kind).toBe("duck")
    expect(inspection.spec?.id).toBe("quack")
    expect(inspection.spec?.name).toBe("Quack")
  })

  test("a skill entry's inspection carries no document", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "duck-notes", kind: "skill", source: { git: dir, ref: commit } }),
    ])

    const inspection = await createCatalogSource(project.options).inspect({ entryId: "duck-notes" })

    expect(inspection.kind).toBe("skill")
    expect(inspection.spec).toBeUndefined()
  })

  test("a duck whose document does not read fails the inspection the way any invalid source does", async () => {
    const { dir, commit } = fx.repo({ "quack.json": "not json" })
    const project = fx.project([
      entry({ id: "quack", kind: "duck", source: { git: dir, ref: commit } }),
    ])

    await expect(createCatalogSource(project.options).inspect({ entryId: "quack" })).rejects.toThrow(
      "holds no duck spec",
    )
  })
})

describe("installing from a pasted address (§9)", () => {
  test("picks the kind from the tree and pins the commit it fetched", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project()
    const source = createCatalogSource(project.options)

    const report = await source.install({ source: dir })

    expect(report.entryId).toBeUndefined()
    expect(report.kind).toBe("skill")
    expect(report.name).toBe("duck-notes")
    expect(report.commit).toBe(commit)
    expect(readFileSync(join(project.paths.skills, "duck-notes", "SKILL.md"), "utf8")).toContain(
      "name: duck-notes",
    )
  })

  test("refuses a tree that is no entry at all", async () => {
    const folder = fx.folder({ "readme.md": "hi" })

    await expect(createCatalogSource(fx.project().options).install({ source: folder })).rejects.toThrow(
      "is none of a skill, a plugin or a duck",
    )
  })
})

describe("reviewed catalog changes", () => {
  test("changes check the inspected revision and uninstall checks the installed revision", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "notes", kind: "skill", source: { git: dir, ref: commit } }),
    ])
    const source = createCatalogSource(project.options)
    const target = { entryId: "notes" }
    const folder = join(project.paths.skills, "duck-notes")
    const review = await source.inspect(target)
    expect(review.reviewable).toBe(true)
    expect(review.installedCommit).toBeUndefined()
    await expect(source.install({ ...target, expectedCommit: "stale" })).rejects.toThrow("revision changed")
    expect(existsSync(folder)).toBe(false)
    const result = await source.install({ ...target, expectedCommit: review.commit })
    expect(result.commit).toBe(commit)
    expect((await source.inspect(target)).installedCommit).toBe(commit)
    await expect(source.update(target.entryId, undefined, "stale")).rejects.toThrow("revision changed")
    await expect(source.uninstall(target.entryId, "stale")).rejects.toThrow("revision changed")
    expect(existsSync(folder)).toBe(true)
    await source.uninstall(target.entryId, commit)
    expect(existsSync(folder)).toBe(false)
  })

  test("a local skill owns its folder and its header cannot rename it", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "catalog-notes", kind: "skill", source: { git: dir, ref: commit } }),
    ])
    const { paths, skills } = project.options.host
    await expect(createSkill(paths, skills, { name: "../outside", description: "text" })).rejects.toThrow()
    const local = { name: "duck-notes", description: "Local notes\nname: forged" }
    const created = await createSkill(paths, skills, local)
    expect(readSkill(created.path).name).toBe("duck-notes")
    await expect(createSkill(paths, skills, { ...local, description: "overwrite" })).rejects.toThrow()
    expect(readSkill(created.path).description).toContain("Local notes")
    const review = await createCatalogSource(project.options).inspect({ entryId: "catalog-notes" })
    expect(review.reviewable).toBe(false)
  })

  test("a reviewed update sees the latest commit on an installed branch", async () => {
    const first = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "duck-notes", kind: "skill", source: { git: first.dir, ref: "main" } }),
    ])
    const source = createCatalogSource(project.options)
    const target = { entryId: "duck-notes" }
    await source.install(target)
    const next = fx.commit(first.dir, { "notes.md": "updated" })
    const review = await source.inspect(target)
    expect(review.commit).toBe(next)
    expect(review.installedCommit).toBe(first.commit)
    expect((await source.update(target.entryId, undefined, review.commit)).commit).toBe(next)
  })

  test("a link-installed skill cannot masquerade as an inspected catalog ID", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "duck-notes", kind: "skill", source: { git: dir, ref: commit } }),
    ])
    const source = createCatalogSource(project.options)
    await source.install({ source: dir })
    const review = await source.inspect({ entryId: "duck-notes" })
    expect(review.reviewable).toBe(false)
    expect(review.installedCommit).toBeUndefined()
    await expect(source.uninstall("duck-notes", commit)).rejects.toThrow("revision changed")
    expect(existsSync(join(project.paths.skills, "duck-notes"))).toBe(true)
  })
})

describe("updating and uninstalling (§9)", () => {
  test("an update installs the commit the ref moved to and names the one it replaced", async () => {
    const first = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "duck-notes", kind: "skill", source: { git: first.dir, ref: "main" } }),
    ])
    const source = createCatalogSource(project.options)
    const installed = await source.install({ entryId: "duck-notes" })

    const moved = fx.commit(first.dir, {
      "SKILL.md": "---\nname: duck-notes\ndescription: Duck notes, revised\n---\n\nv2\n",
    })
    const updated = await source.update("duck-notes")

    expect(updated.commit).toBe(moved)
    expect(updated.previousCommit).toBe(installed.commit)
    expect(readFileSync(join(project.paths.skills, "duck-notes", "SKILL.md"), "utf8")).toContain(
      "revised",
    )
  })

  test("uninstall removes the folder it wrote and what named it", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "duck-notes", kind: "skill", source: { git: dir, ref: commit } }),
    ])
    const source = createCatalogSource(project.options)
    await source.install({ entryId: "duck-notes" })

    await source.uninstall("duck-notes")

    expect(existsSync(join(project.paths.skills, "duck-notes"))).toBe(false)
    await expect(source.update("duck-notes")).rejects.toThrow("nothing is installed as duck-notes")
  })
})

describe("the shelf this source lists (§9)", () => {
  test("lists the rows the options carry", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({
        id: "duck-notes",
        kind: "skill",
        name: "Duck Notes",
        tagline: "takes notes",
        description: "notes",
        author: "us",
        license: "MIT",
        tags: [],
        source: { git: dir, ref: commit },
        tier: "verified",
      }),
    ])
    const source = createCatalogSource(project.options)

    expect((await source.list()).map((row) => [row.id, row.tier])).toEqual([["duck-notes", "verified"]])
  })

  test("filters by kind and by what a row says", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({ id: "duck-notes", kind: "skill", source: { git: dir, ref: commit }, tags: ["notes"] }),
      entry({ id: "quack", kind: "duck", source: { git: dir, ref: commit } }),
    ])
    const source = createCatalogSource(project.options)

    expect((await source.list({ kind: "duck" })).map((row) => row.id)).toEqual(["quack"])
    expect((await source.list({ query: "NOTES" })).map((row) => row.id)).toEqual(["duck-notes"])
    expect(await source.list({ kind: "plugin", query: "notes" })).toEqual([])
  })
})

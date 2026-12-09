import { afterEach, describe, expect, test } from "bun:test"

import { pageHost } from "@duck/contracts"
import { createCatalogSource } from "./source"
import { entry, fixtures, skillFiles } from "./testing"
import { publishPreview } from "./preview"

const fx = fixtures()
afterEach(() => fx.cleanup())

describe("a featured entry's preview (§9)", () => {
  test("is fetched from the pinned commit into the market cache", async () => {
    const { dir, commit } = fx.repo({
      ...skillFiles("duck-notes"),
      "preview/index.html": "<title>Duck notes</title><h1>notes</h1>",
    })
    const project = fx.project([
      entry({
        id: "duck-notes",
        kind: "skill",
        source: { git: dir, ref: commit },
        tier: "featured",
        featured: { rank: 1, blurb: "the shelf's first", preview: { source: "page", path: "preview" } },
      }),
    ])

    const url = await publishPreview(
      (await createCatalogSource(project.options).list())[0]!,
      project.paths.market,
      project.options.host.pages,
    )

    expect(url).toBeDefined()
    expect(new URL(url!).origin).toBe(`http://${pageHost("preview", ["duck-notes"])}:9`)
    expect(new URL(url!).pathname).toBe("/preview/duck-notes/")
  })

  test("writes nothing under skills, so looking is not installing", async () => {
    const { dir, commit } = fx.repo({
      ...skillFiles("duck-notes"),
      "preview/cover.png": "not really a png",
    })
    const project = fx.project([
      entry({
        id: "duck-notes",
        kind: "skill",
        source: { git: dir, ref: commit },
        tier: "featured",
        featured: { rank: 2, blurb: "second", preview: { source: "image", path: "preview/cover.png" } },
      }),
    ])

    await expect(createCatalogSource(project.options).list()).rejects.toThrow(
      "image; this build publishes text pages only",
    )
  })

  test("says which path the commit does not hold", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([
      entry({
        id: "duck-notes",
        kind: "skill",
        source: { git: dir, ref: commit },
        tier: "featured",
        featured: { rank: 1, blurb: "gone", preview: { source: "page", path: "missing" } },
      }),
    ])

    await expect(createCatalogSource(project.options).list()).rejects.toThrow(
      "has no missing/index.html to preview",
    )
  })

  test("an entry that is not featured has none", async () => {
    const { dir, commit } = fx.repo(skillFiles("duck-notes"))
    const project = fx.project([entry({ id: "duck-notes", kind: "skill", source: { git: dir, ref: commit } })])

    const row = (await createCatalogSource(project.options).list())[0]!
    expect(await publishPreview(row, project.paths.market, project.options.host.pages)).toBeUndefined()
  })
})

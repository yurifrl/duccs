import { expect, test } from "bun:test"

import register from "./production"
import { callContext, fakeCore } from "./test-support"

test("production registers only portable duck tools and their prompts", () => {
  const { services } = fakeCore()
  delete services.paths
  const { capabilities = [], promptSections, tabTypes } = register(services)

  expect(capabilities.map(({ id }) => id)).toEqual([
    "blocks", "ask", "ducks", "memory", "website", "markdown", "docs", "canvas",
  ])
  const tools = capabilities.flatMap(({ tools }) => tools.map(({ name }) => name))
  for (const name of ["publish", "write_page", "read_file", "read", "write", "bash", "save", "mcp_call"]) {
    expect(tools).not.toContain(name)
  }
  expect(promptSections?.map(({ id }) => id)).toEqual(
    capabilities.filter(({ promptSection }) => typeof promptSection === "string")
      .map(({ id }) => `capability-${id}`),
  )
  expect(tabTypes).toContainEqual({ id: "markdown", title: "Notes" })
})

test("website frames live in the database without publishing pages or reading local URLs", async () => {
  const core = fakeCore()
  delete core.services.paths
  core.services.pages.publish = () => { throw new Error("Unexpected local page publication") }
  const website = register(core.services).capabilities!.find(({ id }) => id === "website")!
  const config = { site: "https://example.org" }
  for (const invalid of [{ site: "file:///local" }, { ...config, sitemap: "file:///local" }]) {
    expect(website.configSchema.safeParse(invalid).success).toBe(false)
  }
  const show = website.tools.find(({ name }) => name === "show_page")!
  const ctx = callContext(core, { config })
  const result = await show.execute({ path: "/guide" }, ctx)
  expect(result.part?.type).toBe("data-surface")
  const [page] = await core.services.surfaces.list(ctx.roomId)
  expect(page?.surface.frame).toEqual({ url: "https://example.org/guide", allow: config.site })
})

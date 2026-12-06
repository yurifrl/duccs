import { describe, expect, test } from "bun:test"
import { join } from "node:path"

/**
 * The manifest's `view` names the module the client loads with `import()`
 * (§2, §6). It is built, not shipped as source, so the check is the one the
 * client makes: build it, load the path the manifest names, and find a
 * component there.
 *
 * The import stays dynamic because the module does not exist until the build
 * above writes it, and the path it is loaded from is the manifest's.
 */

const root = join(import.meta.dir, "..")

describe("the files tab module", () => {
  test("the manifest's view builds and default-exports the tab", async () => {
    const build = Bun.spawnSync(["bun", "run", "build"], { cwd: root, stderr: "pipe" })
    expect(build.exitCode).toBe(0)

    const manifest = (await Bun.file(join(root, "plugin.json")).json()) as { view?: string }
    const view = manifest.view
    if (view === undefined) throw new Error("plugin.json names no view")
    expect(view).toBe("dist/files-tab.js")

    const module = (await import(join(root, view))) as { default?: unknown }
    expect(typeof module.default).toBe("function")
  })
})

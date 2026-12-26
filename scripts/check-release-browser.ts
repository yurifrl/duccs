import assert from "node:assert/strict"
import { cp, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { checkWatches, openCodingFixture, request } from "../packages/app/scripts/coding-fixture"
import { action, button, editor, loaded, selectField, visible } from "../packages/app/scripts/coding-scenario"
import { INVENTORY } from "../packages/contracts/src/release"
import { workspaceGrant, watchForPath, workspacesIn } from "../packages/contracts/src/workspace"
import { copyRelease, publish, rollback, verifiedRelease } from "./release"

/** Exercise the original Files UI with the optional coding plugin missing.
 * Only a new test release in scratch storage omits the plugin. */
async function withoutCoding(packaged: string, evidence: string) {
  const fixture = await openCodingFixture({ packaged })
  const { client, browser, roomId, workspaceId: id, duckId, project, loose, root } = fixture
  try {
    assert.ok(!fixture.pluginIds.includes("coding"))
    const note = "// file edited without coding tools"
    const result = await browser(
      loaded("unsigned local"), ["eval", "document.querySelector('.coding-controls') === null"],
      ["click", editor], ["press", process.platform === "darwin" ? "Meta+a" : "Control+a"],
      ["keyboard", "inserttext", note], loaded(note), button("Save"), visible("Saved"),
    )
    assert.equal(result[1]?.result, true)
    const read = (channel: string, path = loose) => request(client, "file.read", { roomId: channel, path })
    assert.equal((await read(roomId)).text, note)
    await checkWatches(client, roomId)
    await browser(["screenshot", join(evidence, "files.png")])

    const main = join(project, "main.cpp")
    const header = join(project, "record.hpp")
    const legacy = join(root, "notes.md")
    const [second] = await Promise.all([
      request(client, "room.create", { name: "Other lab", duckIds: [duckId] }),
      Bun.write(legacy, "Previous watch"),
    ])
    const folder = { id, roomId }
    await Promise.all([
      request(client, "workspace.change", { ...folder, kind: "watch", path: project, enabled: true }),
      request(client, "workspace.change", { id, roomId: second.id, kind: "link", attached: true }),
      request(client, "watch.set", { roomId, paths: [legacy] }),
    ])
    await Promise.all([
      request(client, "workspace.change", { ...folder, kind: "watch", path: header, enabled: false }),
      request(client, "workspace.change", { ...folder, kind: "watch", path: main, enabled: true, quiet: true }),
      request(client, "workspace.change", {
        ...folder, kind: "grant", grant: { duckId, access: "read", context: false, wake: false },
      }),
    ])
    const { folders } = await request(client, "workspace.list", {})
    const firstLink = workspacesIn(folders, roomId).find(item => item.id === id)!
    const secondLink = workspacesIn(folders, second.id).find(item => item.id === id)!
    assert.equal(workspaceGrant(firstLink, duckId).access, "read")
    assert.equal(workspaceGrant(secondLink, duckId).access, "none")
    assert.equal(watchForPath(firstLink.watches, main)?.quiet, true)
    assert.equal(watchForPath(firstLink.watches, header)?.enabled, false)
    assert.deepEqual(secondLink.watches, [])
    assert.equal((await read(roomId, legacy)).text, "Previous watch")
    await browser(visible("Previous watches"), ["screenshot", join(evidence, "watches.png")])
    await request(client, "workspace.change", { ...folder, kind: "link", attached: false })
    assert.equal((await client.request("file.read", { roomId, path: main })).ok, false)
    assert.ok((await read(second.id, main)).text.includes("unsigned local"))

    // Keep the old browser open and functioning across the pointer change.
    const restored = await rollback(packaged)
    await browser(loaded(note), button("Find"), ["press", "Escape"])
    const next = await fixture.restart()
    assert.ok(next.pluginIds.includes("coding"))
    await next.open()
    await browser(visible("Coding lab"))
    assert.equal((await request(next.client, "file.read", { roomId, path: loose })).text, note)
    const { folders: persisted } = await request(next.client, "workspace.list", {})
    assert.deepEqual(workspacesIn(persisted, second.id), [secondLink])
    return restored.id
  } finally {
    await fixture.close()
  }
}

async function withoutJspi(packaged: string, evidence: string) {
  const fixture = await openCodingFixture({ packaged })
  try {
    await selectField(fixture)
    const result = await fixture.browser(
      ["eval", "delete WebAssembly.promising && delete WebAssembly.Suspending"],
      ["click", editor + " .cm-line:nth-child(10)"], ["press", "F9"],
      ...action("Debug…"), visible("main.cpp:10"), button("Start debug"),
      visible("This browser lacks WebAssembly JavaScript Promise Integration"),
      ["screenshot", join(evidence, "debug-unavailable.png")],
      ...action("Run"), visible("Exit code 0"), ["screenshot", join(evidence, "run.png")],
      ["eval", `document.querySelector('[aria-label="Standard output"]')?.textContent`],
    )
    assert.equal(result[0]?.result, true)
    assert.equal(result.at(-1)?.result, "43\n")
    await checkWatches(fixture.client, fixture.roomId)
  } finally {
    await fixture.close()
  }
}

async function checkBrowser(source: string) {
  const release = await verifiedRelease(source)
  const root = await mkdtemp(join(tmpdir(), "duccs-recovery-"))
  try {
    const test = join(root, "core")
    await copyRelease(test, release)
    const omitted = new Set([join(release.dir, INVENTORY), join(release.dir, "plugins/coding")])
    const trial = await publish(test, stage =>
      cp(release.dir, stage, { recursive: true, filter: path => !omitted.has(path) }))
    assert.notEqual(trial.id, release.id)
    const evidence = await mkdtemp(join(tmpdir(), "duccs-recovery-evidence-"))
    assert.equal(await withoutCoding(test, evidence), release.id)
    await withoutJspi(test, evidence)
    console.log(JSON.stringify({ evidence, omitted: trial.id, restored: release.id, denied: "JSPI" }))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const [path, extra] = Bun.argv.slice(2)
  if (!path || extra) throw new Error("Usage: bun scripts/check-release-browser.ts <packaged-directory>")
  await checkBrowser(resolve(path))
}

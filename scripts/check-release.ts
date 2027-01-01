import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { parseArgs } from "node:util"
import { join } from "node:path"
import { verifyShared, writeShared } from "../apps/web/scripts/build-shared"
import { readPointer } from "../packages/contracts/src/release"
import { pack } from "./build-core"
import { copyRelease, publish, verifiedRelease } from "./release"
import { launchPackaged } from "../packages/app/scripts/launch"
import { verifyAssets } from "./verify-release"

/** Exercise the same validators in separate candidate stages while the prior
 * sidecar is live. Only the deliberately faulty input differs between attempts. */
export async function refuseBroken(web: string, core: string, html: string) {
  const before = [readPointer(web), readPointer(core)]
  function rejectPage(page: string, reason: RegExp) {
    return assert.rejects(publish(web, async stage => {
      writeShared(stage)
      await writeFile(join(stage, "index.html"), page)
      verifyShared(stage)
    }), reason)
  }
  await Promise.all([
    rejectPage(html.replace("./shared/react.js", "./shared/missing.js"), /Invalid shared import: react/),
    rejectPage(html + '<script id="stale" type="importmap">{}</script>', /exactly one shared import map/),
    assert.rejects(publish(core, async stage => {
      const dir = join(stage, "broken")
      await Bun.write(join(dir, "package.json"), "{}")
      await Bun.write(join(dir, "src/index.ts"), 'import "./missing-entry"')
      await pack(stage, {
        dir, view: undefined,
        manifest: { id: "broken", name: "Broken", version: "1", appVersion: "*" },
      })
    }), /missing-entry|bundle/i),
  ])
  assert.deepEqual([readPointer(web), readPointer(core)], before)
}

async function checkPair(root: string, source?: string) {
  const web = join(root, "web")
  const core = join(root, "core")
  const env = { ...process.env, DUCK_WEB_OUT: web, DUCK_CORE_OUT: core }
  async function build(...args: string[]) {
    const job = Bun.spawn([process.execPath, ...args], {
      cwd: join(import.meta.dir, ".."), env, stdout: "inherit", stderr: "inherit",
    })
    if (await job.exited) throw new Error(`Failed to build ${args[0]}`)
  }

  if (source) await copyRelease(web, await verifiedRelease(source))
  else await build("scripts/build-web.ts", "--offline")
  await build("scripts/build-core.ts")
  const paths = { dataDir: join(root, "data"), configDir: join(root, "config"), home: join(root, "home") }
  const session = await launchPackaged(core, paths)
  try {
    assert.equal(session.web.id, readPointer(web)?.current)
    const html = await Bun.file(join(session.web.dir, "index.html")).text()
    await refuseBroken(web, core, html)
    const assets = await verifyAssets(session.origin, session.web)
    console.log(JSON.stringify({ web: session.web.id, core: session.core.id, ...assets }))
    // The first stop is the updater's. Only this gate runs it on Windows.
    await session.retire()
  } finally {
    await session.stop()
  }

  const restarted = await launchPackaged(core, paths)
  try {
    assert.equal(restarted.web.id, session.web.id)
    assert.equal(restarted.core.id, session.core.id)
    await verifyAssets(restarted.origin, restarted.web)
  } finally {
    await restarted.stop()
  }
}

if (import.meta.main) {
  const root = await mkdtemp(join(tmpdir(), "ducc-check-"))
  try {
    const { values } = parseArgs({ args: Bun.argv.slice(2), options: { web: { type: "string" } } })
    await checkPair(root, values.web)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

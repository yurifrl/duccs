#!/usr/bin/env bun
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import {
  type FeedPart, INSTALLERS, type Installer, desktopFile, desktopKeys, targetOf,
} from "../packages/contracts/src/distribution"
import { INVENTORY, type RuntimeFile, inventoryOf, releaseId } from "../packages/contracts/src/release"
import { LINUX_CORE, bundleDir } from "./build-core"

/** Where Tauri leaves each kind of installer, below the bundle folder of a build. */
const BUILT: Record<Installer, string> = {
  app: "macos/*.app.tar.gz",
  dmg: "dmg/*.dmg",
  appimage: "appimage/*.AppImage",
  deb: "deb/*.deb",
  nsis: "nsis/*-setup.exe",
}

/** Where Tauri leaves the files it packed into an installer, for the kinds it lays out as a
 * folder first. The Windows installer is packed straight from the generation itself. */
const PACKED: Partial<Record<Installer, string>> = {
  app: "macos/*.app/Contents/Resources/core",
  dmg: "macos/*.app/Contents/Resources/core",
  appimage: `appimage/*.AppDir${LINUX_CORE}`,
  deb: `deb/*/data${LINUX_CORE}`,
}

async function only(pattern: string, cwd: string, onlyFiles = true): Promise<string> {
  const found = await Array.fromAsync(new Bun.Glob(pattern).scan({ cwd, onlyFiles }))
  if (found.length !== 1) throw new Error(`Expected one ${pattern} under ${cwd}, found ${found.length}`)
  return join(cwd, found[0]!)
}

/** An installer has to carry the generation that was verified, byte for byte. A packaging
 * tool that rewrites what it packs breaks that without failing: the one that builds AppImages
 * patches every program it finds under `/usr/lib`, and a program Bun compiled does not
 * survive it on arm64. The core is kept out of its way (LINUX_CORE), and what was packed is
 * counted again here, so a release stops if it is not what was built. */
async function intact(kind: Installer, bundles: string) {
  const pattern = PACKED[kind]
  if (!pattern) return
  const core = await only(pattern, bundles, false)
  const built: RuntimeFile[] = JSON.parse(await readFile(join(core, INVENTORY), "utf8"))
  const packed = await inventoryOf(core, true)
  if (releaseId(packed) === releaseId(built)) return
  const sums = new Map(built.map(file => [file.path, file.sha256]))
  const changed = packed.filter(file => sums.get(file.path) !== file.sha256).map(file => file.path)
  throw new Error(
    `The ${kind} installer does not carry the core that was built. Under ${core}, `
    + (changed.length ? `these are not the files that were built: ${changed.join(", ")}` : "files are missing"),
  )
}

/** What an installed copy checks before it replaces itself with `built`. Tauri wrote it beside
 * the installer when it made it, with the version it was made for inside what is signed, so a
 * feed cannot pass an old installer off as a newer build. */
async function signature(built: string): Promise<string> {
  try {
    return (await readFile(built + ".sig", "utf8")).trim()
  } catch {
    throw new Error(`${built} has no signature. Build it with TAURI_SIGNING_PRIVATE_KEY set.`)
  }
}

/** One build job's installers, under the names a release publishes them by, with the part of
 * the feed that lists them. A disk image is copied and listed nowhere: no copy installs it. */
if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { target: { type: "string" }, kinds: { type: "string" }, out: { type: "string" } },
  })
  if (!values.target || !values.kinds || !values.out) {
    throw new Error("Usage: release-assets.ts --target <id> --kinds <kind,kind> --out <folder>")
  }
  const target = targetOf(values.target)
  const out = resolve(values.out)
  await mkdir(out, { recursive: true })
  const part: FeedPart = {}
  for (const kind of values.kinds.split(",") as Installer[]) {
    if (INSTALLERS[kind]?.platform !== target.platform) throw new Error(`${target.id} has no ${kind} installer`)
    await intact(kind, bundleDir(target))
    const built = await only(BUILT[kind], bundleDir(target))
    const file = desktopFile(kind, target)
    await copyFile(built, join(out, file))
    const keys = desktopKeys(kind, target)
    if (!keys.length) continue
    const signed = { file, signature: await signature(built) }
    for (const key of keys) part[key] = signed
  }
  await writeFile(join(out, `feed-desktop-${target.id}.json`), JSON.stringify(part))
  console.log(`Release assets for ${target.id}: ${out}`)
}

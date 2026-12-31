import { afterEach, describe, expect, test } from "bun:test"
import { createHash, generateKeyPairSync, sign } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { CommandError } from "@duck/contracts"
import { cliKey, feedUrl, hostTarget } from "@duck/contracts/distribution"
import { INVENTORY, RELEASES, inventoryOf, releaseId } from "@duck/contracts/release"
import { VERSION_FILE } from "@duck/contracts/version"

import { CURRENT, createUpdater } from "./install"

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), "ducc-update-"))
  roots.push(root)
  return root
}

/** A key made for one test, and signatures in the form Tauri's signer writes them. */
function signer() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32)
  const id = Buffer.from("12345678")
  const wrap = (...lines: string[]) => Buffer.from(lines.join("\n") + "\n").toString("base64")
  return {
    publicKey: wrap("untrusted comment: test key", Buffer.concat([Buffer.from("Ed"), id, raw]).toString("base64")),
    sign(path: string): string {
      const ofFile = sign(null, createHash("blake2b512").update(readFileSync(path)).digest(), privateKey)
      const comment = "timestamp:1\tfile:build.tar.gz"
      const seal = sign(null, Buffer.concat([ofFile, Buffer.from(comment)]), privateKey)
      return wrap(
        "untrusted comment: test signature",
        Buffer.concat([Buffer.from("ED"), id, ofFile]).toString("base64"),
        `trusted comment: ${comment}`,
        seal.toString("base64"),
      )
    },
  }
}

/** One generation as a build makes it: its files, its version and the inventory that names it. */
async function generation(parent: string, version: string, program = "#!/bin/sh\n") {
  const stage = join(parent, "stage-" + version)
  mkdirSync(join(stage, "plugins"), { recursive: true })
  writeFileSync(join(stage, "ducc"), program)
  writeFileSync(join(stage, "plugins/note.txt"), `built as ${version}\n`)
  writeFileSync(join(stage, VERSION_FILE), version + "\n")
  const files = await inventoryOf(stage)
  writeFileSync(join(stage, INVENTORY), JSON.stringify(files))
  return { stage, id: releaseId(files) }
}

/** An install as install.sh lays it out, running `version`. */
async function installed(version: string) {
  const root = join(scratch(), "ducc")
  mkdirSync(join(root, RELEASES), { recursive: true })
  const { stage, id } = await generation(scratch(), version)
  const bundle = join(root, RELEASES, id)
  Bun.spawnSync(["cp", "-R", stage, bundle])
  symlinkSync(join(RELEASES, id), join(root, CURRENT))
  return { root, bundle, id }
}

/** A release that offers `version`: its feed and its archive, served from memory. */
async function published(version: string, keys: ReturnType<typeof signer>, change: {
  claims?: string
  channel?: "stable" | "nightly"
  tamper?: boolean
} = {}) {
  const work = scratch()
  const { stage, id } = await generation(work, version)
  mkdirSync(join(work, id))
  Bun.spawnSync(["cp", "-R", stage + "/.", join(work, id)])
  const archive = join(work, "build.tar.gz")
  Bun.spawnSync(["tar", "-czf", archive, "-C", work, id])
  const signature = keys.sign(archive)
  if (change.tamper) writeFileSync(archive, Buffer.concat([readFileSync(archive), Buffer.from("more")]))
  const url = "https://example.test/build.tar.gz"
  const feed = {
    version: change.claims ?? version,
    notes: "**Fixes**\n- a1 one\n",
    pub_date: "2026-12-31T15:30:00.000Z",
    platforms: { [cliKey(hostTarget())]: { url, signature } },
  }
  const asked: string[] = []
  return {
    id,
    asked,
    fetch: async (address: string) => {
      asked.push(address)
      if (address === feedUrl(change.channel ?? "stable")) return Response.json(feed)
      if (address === url) return new Response(Bun.file(archive))
      return new Response("not here", { status: 404 })
    },
  }
}

describe("an installed command line", () => {
  test("finds the newer build, installs it beside the one running and starts from it next", async () => {
    const keys = signer()
    const install = await installed("0.2.1")
    const release = await published("0.3.0", keys)
    const updater = createUpdater({ bundle: install.bundle, publicKey: keys.publicKey, fetch: release.fetch })

    expect(await updater.check()).toEqual({ version: "0.3.0", current: "0.2.1", notes: "**Fixes**\n- a1 one\n" })
    expect(await updater.install()).toBe("0.3.0")

    expect(readlinkSync(join(install.root, CURRENT))).toBe(join(RELEASES, release.id))
    expect(readFileSync(join(install.root, CURRENT, VERSION_FILE), "utf8")).toBe("0.3.0\n")
    // The generation this process started from is still there to read.
    expect(existsSync(join(install.bundle, "ducc"))).toBe(true)
    expect(await updater.check()).toEqual({
      version: "0.3.0", current: "0.2.1", notes: "", blocked: "It is installed and starts the next time DUCCS does.",
    })
    await expect(updater.install()).rejects.toThrow("This is the newest build.")
  })

  test("a build of main follows the nightly feed and a release the stable one", async () => {
    const keys = signer()
    const install = await installed("0.3.0-nightly.202612311530")
    const release = await published("0.3.0-nightly.202701010900", keys, { channel: "nightly" })
    const updater = createUpdater({ bundle: install.bundle, publicKey: keys.publicKey, fetch: release.fetch })
    expect((await updater.check())?.version).toBe("0.3.0-nightly.202701010900")
    expect(release.asked).toEqual([feedUrl("nightly")])
  })

  test("the newest build has nothing to offer", async () => {
    const keys = signer()
    const install = await installed("0.3.0")
    const release = await published("0.3.0", keys)
    const updater = createUpdater({ bundle: install.bundle, publicKey: keys.publicKey, fetch: release.fetch })
    expect(await updater.check()).toBeNull()
  })

  test("a build signed by another key, or changed after it was signed, is not installed", async () => {
    const install = await installed("0.2.1")
    const strangers = await published("0.3.0", signer())
    const other = createUpdater({ bundle: install.bundle, publicKey: signer().publicKey, fetch: strangers.fetch })
    await expect(other.install()).rejects.toThrow("signature does not match")

    const keys = signer()
    const changed = await published("0.3.0", keys, { tamper: true })
    const tampered = createUpdater({ bundle: install.bundle, publicKey: keys.publicKey, fetch: changed.fetch })
    await expect(tampered.install()).rejects.toThrow("signature does not match")

    expect(readlinkSync(join(install.root, CURRENT))).toBe(join(RELEASES, install.id))
    expect(Bun.spawnSync(["ls", "-A", join(install.root, RELEASES)]).stdout.toString().trim()).toBe(install.id)
  })

  test("an old build offered under a newer number is not installed", async () => {
    const keys = signer()
    const install = await installed("0.2.1")
    const release = await published("0.2.0", keys, { claims: "0.9.0" })
    const updater = createUpdater({ bundle: install.bundle, publicKey: keys.publicKey, fetch: release.fetch })
    await expect(updater.install()).rejects.toThrow("not the version the feed named")
    expect(readlinkSync(join(install.root, CURRENT))).toBe(join(RELEASES, install.id))
  })

  test("a feed that does not answer is an error the caller can show", async () => {
    const install = await installed("0.2.1")
    const updater = createUpdater({ bundle: install.bundle, fetch: async () => new Response("", { status: 503 }) })
    const failure = await updater.check().catch(error => error)
    expect(failure).toBeInstanceOf(CommandError)
    expect(failure.message).toBe("The update feed answered 503.")
  })
})

describe("a copy something else installed", () => {
  test("asks nobody and refuses to replace itself", async () => {
    const { stage } = await generation(scratch(), "0.2.1")
    const asked: string[] = []
    const updater = createUpdater({
      bundle: stage,
      fetch: async (address) => {
        asked.push(address)
        return Response.json({})
      },
    })
    expect(updater.running).toBe("0.2.1")
    expect(await updater.check()).toBeNull()
    await expect(updater.install()).rejects.toThrow("updated by whatever installed it")
    expect(asked).toEqual([])
  })
})

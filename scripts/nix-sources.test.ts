import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { nixSources, sourceCommit } from "./nix-sources"

const COMMIT = "0123456789abcdef0123456789abcdef01234567"
const FILES = [
  "DUCCS-linux-x64.deb", "DUCCS-linux-arm64.deb", "ducc-linux-x64.tar.gz", "ducc-linux-arm64.tar.gz",
]

describe("the sources of the Nix packages", () => {
  let dir: string
  let sums: string
  const digest = (text: string, encoding: "hex" | "base64") => new Bun.CryptoHasher("sha256").update(text).digest(encoding)
  /** A release's SHA256SUMS, as `sha256sum` writes it for files holding their own names. */
  const listing = (files: string[]) => files.map(file => `${digest(file, "hex")}  ${file}\n`).join("")
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "ducc-nix-"))
    sums = join(dir, "SHA256SUMS")
    await writeFile(sums, listing(FILES))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  const served = (file: string) => ({
    url: `https://github.com/yurifrl/duccs/releases/download/v1.2.3/${file}`,
    // The hash Nix computes of the file: the same bytes as the listed digest, in SRI form.
    hash: `sha256-${digest(file, "base64")}`,
  })

  test("name each system's files where the release serves them, with their hashes", async () => {
    expect(await nixSources(sums, "1.2.3", COMMIT)).toEqual({
      version: "1.2.3",
      commit: COMMIT,
      systems: {
        "x86_64-linux": { desktop: served("DUCCS-linux-x64.deb"), cli: served("ducc-linux-x64.tar.gz") },
        "aarch64-linux": { desktop: served("DUCCS-linux-arm64.deb"), cli: served("ducc-linux-arm64.tar.gz") },
      },
    })
  })

  test("are not written for a release that is missing a file", async () => {
    await writeFile(sums, listing(FILES.filter(file => file !== "ducc-linux-arm64.tar.gz")))
    await expect(nixSources(sums, "1.2.3", COMMIT)).rejects.toThrow("ducc-linux-arm64.tar.gz is not in")
  })

  test("are not written for a nightly, whose files are replaced", async () => {
    await expect(nixSources(sums, "1.2.3-nightly.202612311530", COMMIT)).rejects.toThrow("is a nightly")
  })
})

describe("the commit a release was built from", () => {
  let dir: string

  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "ducc-nix-")) })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  /** What `--source-of` prints for a version, asked of a sources file. */
  function sourceOf(version: string, file: string): string {
    const run = Bun.spawnSync(["bun", join(import.meta.dir, "nix-sources.ts"), "--source-of", version, file])
    expect(run.exitCode).toBe(0)
    return run.stdout.toString()
  }

  test("is recorded in the sources and answered for that version only", async () => {
    const sums = join(dir, "SHA256SUMS")
    await writeFile(sums, FILES.map(file => `${"a".repeat(64)}  ${file}\n`).join(""))
    const file = join(dir, "sources.json")
    await writeFile(file, JSON.stringify(await nixSources(sums, "1.2.3", COMMIT)))

    expect(sourceOf("1.2.3", file)).toBe(`${COMMIT}\n`)
    expect(sourceOf("1.2.4", file)).toBe("")
    expect(sourceOf("1.2.3", join(dir, "absent.json"))).toBe("")
    expect(sourceCommit({}, "1.2.3")).toBeUndefined()
  })
})

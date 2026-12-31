import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { nixSources } from "./nix-sources"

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
    expect(await nixSources(sums, "1.2.3")).toEqual({
      version: "1.2.3",
      systems: {
        "x86_64-linux": { desktop: served("DUCCS-linux-x64.deb"), cli: served("ducc-linux-x64.tar.gz") },
        "aarch64-linux": { desktop: served("DUCCS-linux-arm64.deb"), cli: served("ducc-linux-arm64.tar.gz") },
      },
    })
  })

  test("are not written for a release that is missing a file", async () => {
    await writeFile(sums, listing(FILES.filter(file => file !== "ducc-linux-arm64.tar.gz")))
    await expect(nixSources(sums, "1.2.3")).rejects.toThrow("ducc-linux-arm64.tar.gz is not in")
  })

  test("are not written for a nightly, whose files are replaced", async () => {
    await expect(nixSources(sums, "1.2.3-nightly.202612311530")).rejects.toThrow("is a nightly")
  })
})

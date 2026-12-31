import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { nixSources } from "./nix-sources"

const FILES = [
  "DUCC-linux-x64.deb", "DUCC-linux-arm64.deb", "ducc-linux-x64.tar.gz", "ducc-linux-arm64.tar.gz",
]

describe("the sources of the Nix packages", () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "ducc-nix-"))
    await Promise.all(FILES.map(file => writeFile(join(dir, file), file)))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  /** The hash Nix computes of a file holding `text`. */
  const sri = (text: string) => `sha256-${new Bun.CryptoHasher("sha256").update(text).digest("base64")}`
  const served = (file: string) => ({
    url: `https://github.com/yurifrl/duccs/releases/download/v1.2.3/${file}`,
    hash: sri(file),
  })

  test("name each system's files where the release serves them, with their hashes", async () => {
    expect(await nixSources(dir, "1.2.3")).toEqual({
      version: "1.2.3",
      systems: {
        "x86_64-linux": { desktop: served("DUCC-linux-x64.deb"), cli: served("ducc-linux-x64.tar.gz") },
        "aarch64-linux": { desktop: served("DUCC-linux-arm64.deb"), cli: served("ducc-linux-arm64.tar.gz") },
      },
    })
  })

  test("are not written for a release that is missing a file", async () => {
    await rm(join(dir, "ducc-linux-arm64.tar.gz"))
    expect(nixSources(dir, "1.2.3")).rejects.toThrow("ducc-linux-arm64.tar.gz is not in")
  })

  test("are not written for a nightly, whose files are replaced", async () => {
    expect(nixSources(dir, "1.2.3-nightly.202612311530")).rejects.toThrow("is a nightly")
  })
})

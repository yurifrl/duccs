import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { UpdateFeedSchema } from "../packages/contracts/src/distribution"
import { writeFeed } from "./update-feed"

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function folder(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "ducc-feed-"))
  dirs.push(dir)
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof content === "string" ? content : JSON.stringify(content))
  }
  return dir
}

const at = new Date("2026-12-31T15:30:00Z")
const mac = { file: "DUCCS-macos-arm64.app.tar.gz", signature: "sig-mac" }
const cli = { file: "ducc-linux-x64.tar.gz", signature: "sig-cli" }

describe("the update feed a release publishes", () => {
  test("a build of main lists each part's files where the rolling release serves them", async () => {
    const dir = folder({
      [mac.file]: "app", [cli.file]: "cli",
      "feed-desktop-macos-arm64.json": { "darwin-aarch64-app": mac, "darwin-aarch64": mac },
      "feed-cli-linux-x64.json": { "cli-linux-x64": cli },
    })
    const feed = await writeFeed(dir, "0.3.0-nightly.202612311530", "**Fixes**\n- a1 one\n", at)
    expect(feed).toEqual({
      version: "0.3.0-nightly.202612311530",
      notes: "**Fixes**\n- a1 one\n",
      pub_date: "2026-12-31T15:30:00.000Z",
      platforms: {
        "cli-linux-x64": { url: "https://github.com/yurifrl/duccs/releases/download/nightly/ducc-linux-x64.tar.gz", signature: "sig-cli" },
        "darwin-aarch64-app": { url: "https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-macos-arm64.app.tar.gz", signature: "sig-mac" },
        "darwin-aarch64": { url: "https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-macos-arm64.app.tar.gz", signature: "sig-mac" },
      },
    })
    expect(UpdateFeedSchema.parse(JSON.parse(readFileSync(join(dir, "latest.json"), "utf8")))).toEqual(feed)
    expect(existsSync(join(dir, "feed-desktop-macos-arm64.json"))).toBe(false)
  })

  test("a release lists its files under its own tag", async () => {
    const dir = folder({ [mac.file]: "app", "feed-desktop-macos-arm64.json": { "darwin-aarch64": mac } })
    const feed = await writeFeed(dir, "0.3.0", "", at)
    expect(feed.platforms["darwin-aarch64"]?.url).toBe(
      "https://github.com/yurifrl/duccs/releases/download/v0.3.0/DUCCS-macos-arm64.app.tar.gz",
    )
  })

  test("a missing file, a name listed twice and an empty folder each stop the release", async () => {
    await expect(writeFeed(folder({ "feed-a.json": { "darwin-aarch64": mac } }), "0.3.0", "", at))
      .rejects.toThrow(/DUCCS-macos-arm64\.app\.tar\.gz, which is not in/)
    const twice = folder({
      [mac.file]: "app", "feed-a.json": { "darwin-aarch64": mac }, "feed-b.json": { "darwin-aarch64": mac },
    })
    await expect(writeFeed(twice, "0.3.0", "", at)).rejects.toThrow(/darwin-aarch64 is listed twice.*feed-b\.json/)
    expect(existsSync(join(twice, "latest.json"))).toBe(false)
    await expect(writeFeed(folder({}), "0.3.0", "", at)).rejects.toThrow(/No build left its part/)
  })
})

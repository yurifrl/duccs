import { describe, expect, test } from "bun:test"
import {
  INSTALLERS, type Installer, TARGETS, UPDATE_PUBLIC_KEY, cliFile, cliKey, desktopFile, desktopKeys, feedUrl,
  hostTarget, tagOf, targetOf,
} from "../src/distribution"

const kinds = Object.keys(INSTALLERS) as Installer[]

describe("where the app is published", () => {
  test("a release is published under its tag and a build of main under the rolling one", () => {
    expect(tagOf("0.3.0")).toBe("v0.3.0")
    expect(tagOf("0.3.0-nightly.202612311530")).toBe("nightly")
  })

  test("each channel reads its own feed", () => {
    expect(feedUrl("stable")).toBe("https://github.com/yurifrl/duccs/releases/latest/download/latest.json")
    expect(feedUrl("nightly")).toBe("https://github.com/yurifrl/duccs/releases/download/nightly/latest.json")
  })

  test("the public key is a minisign key, as Tauri's updater expects it", () => {
    const [comment, key] = Buffer.from(UPDATE_PUBLIC_KEY, "base64").toString("utf8").trim().split("\n")
    expect(comment).toStartWith("untrusted comment: minisign public key")
    // Two bytes name the algorithm, eight the key, thirty-two are the key.
    expect(Buffer.from(key!, "base64")).toHaveLength(42)
  })

  test("this machine is one of the targets, and an unknown one is named in the refusal", () => {
    expect(TARGETS).toContain(hostTarget())
    expect(hostTarget("linux", "arm64").id).toBe("linux-arm64")
    expect(() => hostTarget("freebsd", "x64")).toThrow(/freebsd x64/)
    expect(() => targetOf("solaris")).toThrow(/macos-arm64/)
  })

  test("no two published files share a name", () => {
    const names = TARGETS.flatMap(target => [
      cliFile(target),
      ...kinds.filter(kind => INSTALLERS[kind].platform === target.platform).map(kind => desktopFile(kind, target)),
    ])
    expect(new Set(names).size).toBe(names.length)
    expect(names).toContain("DUCCS-macos-arm64.dmg")
    expect(names).toContain("DUCCS-windows-arm64-setup.exe")
    expect(names).toContain("ducc-linux-x64.tar.gz")
  })

  test("the updater finds each installer by its kind, and one per platform by the platform alone", () => {
    const [mac, linux, windows] = [targetOf("macos-arm64"), targetOf("linux-x64"), targetOf("windows-arm64")]
    expect(desktopKeys("app", mac)).toEqual(["darwin-aarch64-app", "darwin-aarch64"])
    expect(desktopKeys("dmg", mac)).toEqual([])
    expect(desktopKeys("appimage", linux)).toEqual(["linux-x86_64-appimage", "linux-x86_64"])
    expect(desktopKeys("deb", linux)).toEqual(["linux-x86_64-deb"])
    expect(desktopKeys("nsis", windows)).toEqual(["windows-aarch64-nsis", "windows-aarch64"])
    const listed = TARGETS.flatMap(target => [
      cliKey(target),
      ...kinds.filter(kind => INSTALLERS[kind].platform === target.platform).flatMap(kind => desktopKeys(kind, target)),
    ])
    expect(new Set(listed).size).toBe(listed.length)
  })
})

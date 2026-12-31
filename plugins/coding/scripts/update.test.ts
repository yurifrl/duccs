import { expect, test } from "bun:test"
import { packages } from "./toolchains"
import { proposal, requestedRelease } from "./update"

test("only an exact reviewed release or immutable upstream build enters a proposal", () => {
  expect(requestedRelease("rust", packages.rust.version).revision).toBe(packages.rust.revision)
  expect(requestedRelease("zig", "0.18.0+" + "a".repeat(40))).toEqual({
    version: "0.18.0", revision: "a".repeat(40),
  })
  expect(requestedRelease("zls", "0.17.1").version).toBe("0.17.1")
  for (const [id, version] of [["other", "0.0.0"], ["rust", "latest"], ["rust", "1.0.0"],
    ["zig", "0.18.0+main"], ["zls", "0.17.1+" + "a".repeat(40)], ["zls", "../0.17.1"]]) {
    expect(() => requestedRelease(id, version)).toThrow()
  }
})

test("missing release checksums halt a proposal before downloading binaries", async () => {
  const requests: URL[] = []
  const result = proposal("zls", "0.17.1", async url => {
    requests.push(new URL(url))
    return Buffer.from(JSON.stringify({ tag_name: "0.17.1", assets: [] }))
  })
  await expect(result).rejects.toThrow("Missing release asset checksum")
  expect(requests.length).toBe(2)
  expect(requests.every(url => url.hostname === "api.github.com")).toBe(true)
})

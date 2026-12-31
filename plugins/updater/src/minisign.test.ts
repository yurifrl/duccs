import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { signedBy } from "./minisign"

// A file signed by `tauri signer sign` with a key made only for this test.
const PAYLOAD = "a build someone signed\n"
const PUBLIC_KEY =
  "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDMxODc2NkNFNDIxMjkyMkIKUldRcmtoSkN6bWFITVl2ZXpyWjN6MXdMcW1yZGtRSzlnYzhRSVYxT1gyQTNtM2FLdnRKUUh6UlIK"
const SIGNATURE =
  "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRcmtoSkN6bWFITWZjM0RYMEdXaWk3ZlVMTW5DZGNlcmVKc2xVYWpzOFk1SnVCeFdhb0tvOURyT1cvcHpnd2crRFp6Q3VsaEdLcVpyMktCcGwxcVFmYkplV0VXTG81dkFJPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NzQ0MzM3CWZpbGU6cGF5bG9hZC50eHQKMUZrS2FmQWJJeXVOSmJieWZ1YUlmM3MvWVhRMVBja1lxKys0SkZzaXVMYTBuNURWV2VaMTlPUjlYNkE3Ykl1VnlGQkJyWEtHWitrZ3g0QkREaGdlQUE9PQo="
// The key this app's updates are really signed with, which did not sign the file above.
const ANOTHER_KEY =
  "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEYxQjE0NTlGQTQ1MTA5MkUKUldRdUNWR2tuMFd4OFZjTHE5MVVxS2pkOVRwNHlEM0crMDBwVVBhVEZmTVVkQjU5M1NrUThEa1cK"

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function file(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "ducc-sign-"))
  dirs.push(dir)
  const path = join(dir, "payload.txt")
  writeFileSync(path, content)
  return path
}

/** The signature with one line of its inner file replaced. */
function withLine(index: number, change: (line: string) => string): string {
  const inner = Buffer.from(SIGNATURE, "base64").toString("utf8").split("\n")
  inner[index] = change(inner[index]!)
  return Buffer.from(inner.join("\n")).toString("base64")
}

describe("a signature Tauri's signer wrote", () => {
  test("holds for the file it was made for", async () => {
    expect(await signedBy(PUBLIC_KEY, SIGNATURE, file(PAYLOAD))).toBe(true)
  })

  test("does not hold for a file that changed, or under another key", async () => {
    expect(await signedBy(PUBLIC_KEY, SIGNATURE, file(PAYLOAD + "and one more line\n"))).toBe(false)
    expect(await signedBy(ANOTHER_KEY, SIGNATURE, file(PAYLOAD))).toBe(false)
  })

  test("does not hold once its trusted comment is edited", async () => {
    const renamed = withLine(2, line => line.replace("payload.txt", "another.txt"))
    expect(await signedBy(PUBLIC_KEY, renamed, file(PAYLOAD))).toBe(false)
  })

  test("is refused when it is not a signature at all", async () => {
    const path = file(PAYLOAD)
    expect(await signedBy(PUBLIC_KEY, "", path)).toBe(false)
    expect(await signedBy(PUBLIC_KEY, Buffer.from("one line").toString("base64"), path)).toBe(false)
    expect(await signedBy("", SIGNATURE, path)).toBe(false)
    expect(await signedBy(PUBLIC_KEY, withLine(1, line => line.slice(4)), path)).toBe(false)
  })
})

import { expect, test } from "bun:test"
import { RELEASES } from "@duck/contracts/release"
import { createEmbeddedHost } from "./embedded"

test("the embedded host serves only its pinned release and owns no page folders", async () => {
  const id = "f".repeat(64)
  const prefix = `${RELEASES}/${id}/`
  const directory = id + "/"
  const files = [
    new File(["<head></head>"], directory + "index.html"),
    new File(["ok"], directory + "assets/test.js"),
    new File(["[]"], directory + "release.json"),
    new File(["secret"], "config.txt"),
  ]
  const host = await createEmbeddedHost({ id, files }, { hostname: "127.0.0.1", port: 0 })
  try {
    const get = (path: string) => fetch(host.origin + "/" + path)
    const page = await get("")
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
    expect(page.headers.get("referrer-policy")).toBe("no-referrer")
    expect(await page.text()).toContain(`<base href="/${prefix}" data-storage="production" data-auth="token">`)
    const script = await get(prefix + "assets/test.js")
    expect(script.headers.get("content-type")).toContain("javascript")
    expect(await script.text()).toBe("ok")
    const missing = ["config.txt", "release.json", prefix + "release.json", "releases/old/index.html", "%2e%2e%2fconfig.txt"]
    expect((await Promise.all(missing.map(get))).every(response => response.status === 404)).toBe(true)
    expect((await get("%ZZ")).status).toBe(400)
    expect(() => host.pages.publish("id", 1, {})).toThrow("local workspace")
    expect(() => host.pages.preview("id", {})).toThrow("local workspace")
  } finally {
    host.close()
  }
})

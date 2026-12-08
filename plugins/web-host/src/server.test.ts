import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterAll, describe, expect, test } from "bun:test"

import { WIRE_SOCKET_PATH } from "@duck/contracts"

import { createWebHost, type HostConnection, type HostLog } from "./server"

const quiet: HostLog = { info: () => {}, error: () => {} }

function folder(): string {
  return mkdtempSync(join(tmpdir(), "web-host-"))
}

function appBuild(root: string): string {
  const dist = join(root, "dist")
  mkdirSync(join(dist, "assets"), { recursive: true })
  writeFileSync(join(dist, "index.html"), "<h1>ducc</h1>")
  writeFileSync(join(dist, "assets", "app.js"), "export const ready = true")
  return dist
}

function plugin(root: string): { id: string; dir: string } {
  const dir = join(root, "view")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "view.js"), "export default {}")
  return { id: "demo", dir }
}

const folders: string[] = []

function hostWith(
  appDist: string,
  plugins: ReadonlyArray<{ id: string; dir: string }>,
  pubDir = join(appDist, "..", "pub"),
) {
  return createWebHost({ appDist, pubDir, pluginFolders: () => plugins, log: quiet })
}

/** Waits until `ready` holds; throws with `label` once `timeoutMs` passes. */
async function waitFor(ready: () => boolean, label: string, timeoutMs = 1000): Promise<void> {
  const started = Date.now()
  while (!ready()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe("web host", () => {
  test("serves the app at the root and its assets beside it", async () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])

    const entry = await fetch(`${host.origin}/`)
    expect(entry.status).toBe(200)
    expect(entry.headers.get("content-type")).toContain("text/html")
    expect(await entry.text()).toContain("ducc")

    const asset = await fetch(`${host.origin}/assets/app.js`)
    expect(asset.status).toBe(200)
    expect(await asset.text()).toContain("ready")

    host.close()
  })

  test("a path that climbs out of the build is never served", async () => {
    const root = folder()
    folders.push(root)
    const dist = appBuild(root)
    writeFileSync(join(root, "secret.txt"), "not yours")
    const host = hostWith(dist, [])

    const escaped = await fetch(`${host.origin}/..%2Fsecret.txt`)
    expect(escaped.status).toBe(404)

    host.close()
  })

  test("serves a plugin's prebuilt view module by id", async () => {
    const root = folder()
    folders.push(root)
    const pluginFolder = plugin(root)
    const host = hostWith(appBuild(root), [pluginFolder])

    expect(host.pages.file("demo", "view.js")).toBe(
      `${host.origin}/plugin/demo/view.js`,
    )
    const view = await fetch(host.pages.file("demo", "view.js"))
    expect(view.status).toBe(200)
    expect(await view.text()).toContain("export default")

    const unknown = await fetch(`${host.origin}/plugin/nobody/view.js`)
    expect(unknown.status).toBe(404)

    host.close()
  })

  test("serves a published page with the policy its manifest asks for", async () => {
    const root = folder()
    folders.push(root)
    const pubDir = join(root, "pub")
    const pageFolder = join(pubDir, "surf_1", "v3")
    mkdirSync(pageFolder, { recursive: true })
    writeFileSync(join(pageFolder, "index.html"), "<h1>published</h1>")
    writeFileSync(join(pageFolder, "app.js"), "export const ready = true")
    writeFileSync(
      join(pageFolder, "page.json"),
      JSON.stringify({ connectSrc: ["https://api.example.com"] }),
    )
    const host = hostWith(appBuild(root), [], pubDir)

    const url = host.pages.page("room_1", "surf_1", 3)
    const page = await fetch(url)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain("published")
    expect(page.headers.get("content-security-policy")).toContain(
      "connect-src https://api.example.com",
    )

    const asset = await fetch(`${url}/app.js`)
    expect(await asset.text()).toContain("export const ready")

    // Without a manifest a page reaches nothing but its own bytes.
    writeFileSync(join(pageFolder, "index.html"), "<h1>a page with no manifest</h1>")
    rmSync(join(pageFolder, "page.json"))
    const closed = await fetch(url)
    expect(closed.headers.get("content-security-policy")).toContain("connect-src 'none'")

    const missing = await fetch(`${host.origin}/page/room_1/surf_1/9`)
    expect(missing.status).toBe(404)

    host.close()
  })

  test("a market preview answers at the url the frame is handed (§9)", async () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])

    const frame = host.pages.preview("entry_1", {
      "index.html": "<h1>the entry</h1>",
      "page.json": JSON.stringify({ connectSrc: [] }),
    })
    if (frame.kind !== "page") throw new Error("a preview is a page")

    const preview = await fetch(frame.url)
    expect(preview.status).toBe(200)
    expect(await preview.text()).toContain("the entry")
    expect(preview.headers.get("content-security-policy")).toContain("connect-src 'none'")

    // A preview is framed the way a page is, and each one is handed a nonce of its own.
    const again = host.pages.preview("entry_1", { "index.html": "<h1>the entry</h1>" })
    if (again.kind !== "page") throw new Error("a preview is a page")
    expect(again.url).toBe(frame.url)
    expect(again.nonce).not.toBe(frame.nonce)

    const unanswered = await fetch(`${host.origin}/preview/`)
    expect(unanswered.status).toBe(404)

    host.close()
  })

  test("says so when the app is not built", async () => {
    const root = folder()
    folders.push(root)
    const empty = join(root, "missing")
    const host = hostWith(empty, [])

    expect(host.built).toBe(false)
    const page = await fetch(`${host.origin}/`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain("not built")

    host.close()
  })

  test("a socket that upgrades is handed to the attached hub frame by frame", async () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])
    const received: string[] = []
    let closed = false
    const connection: HostConnection = {
      receive: (text) => received.push(text),
      closed: () => {
        closed = true
      },
    }
    host.listen({ attach: () => connection })

    const socket = new WebSocket(`${host.origin.replace("http", "ws")}${WIRE_SOCKET_PATH}`)
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve)
      socket.addEventListener("error", reject)
    })
    socket.send("hello")
    await waitFor(() => received.length === 1, "the frame")
    expect(received).toEqual(["hello"])

    socket.close()
    await waitFor(() => closed, "the close")
    host.close()
  })

  test("an upgrade before the hub is attached is refused", async () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])

    const response = await fetch(`${host.origin}${WIRE_SOCKET_PATH}`, {
      headers: { upgrade: "websocket", connection: "upgrade" },
    })
    expect(response.status).toBe(503)

    host.close()
  })
})

afterAll(() => {
  for (const root of folders) rmSync(root, { recursive: true, force: true })
})

import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { afterAll, describe, expect, test } from "bun:test"

import { PAGES_ORIGIN_PARAM, pageHost, WIRE_SOCKET_PATH } from "@duck/contracts"
import { INVENTORY, POINTER, releaseFolder, releaseId } from "@duck/contracts/release"

import { createWebHost, type HostConnection, type HostLog } from "./server"

const quiet: HostLog = { info: () => {}, warn: () => {}, error: () => {} }

function folder(): string {
  return mkdtempSync(join(tmpdir(), "web-host-"))
}

function appBuild(root: string, generation = "ready"): string {
  const dist = join(root, "dist")
  const bodies = {
    "assets/app.js": `export const ${generation} = true`,
    "coding/clang.wasm": "wasm",
    "coding/clang.wasm.gz": "gzip",
    "coding/debug.bin": "bin",
    "coding/run.worker.js": `postMessage("${generation}")`,
    "index.html": "<head></head><h1>ducc</h1>",
    "plugin/demo/view.js": `export default "${generation}"`,
    "shared/react.js": `export default "${generation}"`,
  }
  const files = Object.entries(bodies).map(([path, body]) => ({
    path, bytes: Buffer.byteLength(body), sha256: createHash("sha256").update(body).digest("hex"),
  }))
  const current = releaseId(files)
  const dir = releaseFolder(dist, current)
  for (const [name, body] of Object.entries(bodies)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), body)
  }
  writeFileSync(join(dir, INVENTORY), JSON.stringify(files))
  writeFileSync(join(dist, POINTER), JSON.stringify({ current }))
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

/** The status one page request gets on one loopback family, with the host the page's address names. */
function onFamily(family: string, address: URL, path: string): Promise<number | undefined> {
  const { promise, resolve, reject } = Promise.withResolvers<number | undefined>()
  const sent = request(
    { host: family, port: Number(address.port), path, headers: { host: address.host } },
    (answer) => {
      answer.resume()
      resolve(answer.statusCode)
    },
  )
  sent.on("error", reject)
  sent.end()
  return promise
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
  test("only the exact app origin can receive a private sender", async () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])
    host.listen({
      attach(socket, source) {
        socket.send(JSON.stringify(source))
        return { receive() {}, closed() {} }
      },
    })
    const origins = [host.origin, host.pagesOrigin, host.origin.replace("http:", "https:"), "null", undefined]
    try {
      const got = await Promise.all(origins.map((origin) => new Promise<boolean>((resolve, reject) => {
        const ws = new WebSocket(host.origin.replace("http:", "ws:") + WIRE_SOCKET_PATH, {
          headers: origin === undefined ? {} : { origin },
        })
        ws.onmessage = ({ data }) => {
          resolve(JSON.parse(String(data)).appOrigin)
          ws.close()
        }
        ws.onerror = reject
      })))
      expect(got).toEqual([true, false, false, false, false])
    } finally {
      host.close()
    }
  })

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

  test("an open window keeps the original app, shared imports, worker and plugin after publication", async () => {
    const root = folder()
    folders.push(root)
    const dist = appBuild(root)
    const bundled = { ...plugin(root), origin: "bundled" as const }
    const host = hostWith(dist, [bundled])
    async function open() {
      const entry = await fetch(host.origin)
      expect(entry.headers.get("cache-control")).toContain("no-store")
      // No threaded profile is offered. Preserve the separate Pages and preview origins.
      expect(entry.headers.has("cross-origin-embedder-policy")).toBe(false)
      expect(entry.headers.has("cross-origin-opener-policy")).toBe(false)
      const base = /<base href="([^"]+)">/.exec(await entry.text())![1]
      return new URL(base, host.origin)
    }

    try {
      const first = await open()
      expect(first.pathname).toMatch(/^\/releases\/[0-9a-f]{64}\/$/)
      appBuild(root, "second")
      const second = await open()
      expect(first.href).not.toBe(second.href)
      await Promise.all(["assets/app.js", "shared/react.js", "plugin/demo/view.js", "coding/run.worker.js"]
        .map(async path => {
          const [before, after] = await Promise.all([fetch(new URL(path, first)), fetch(new URL(path, second))])
          expect(before.headers.get("content-type")).toContain("javascript")
          expect(await before.text()).toContain("ready")
          expect(await after.text()).toContain("second")
        }))
      const wasm = await fetch(new URL("coding/clang.wasm?v=1", first))
      expect(wasm.headers.get("content-type")).toBe("application/wasm")
      expect(await wasm.text()).toBe("wasm")
      await Promise.all(["coding/clang.wasm.gz", "coding/debug.bin"].map(async path => {
        const asset = await fetch(new URL(path, first))
        expect(asset.headers.get("content-type")).toBe("application/octet-stream")
        expect(asset.headers.has("content-encoding")).toBe(false)
      }))
      writeFileSync(join(dist, first.pathname, "extra.txt"), "not indexed")
      writeFileSync(join(bundled.dir, "source.ts"), "not a browser module")
      expect((await fetch(new URL("extra.txt", first))).status).toBe(404)
      expect((await fetch(new URL(INVENTORY, first))).status).toBe(404)
      expect((await fetch(host.pages.file("demo", "source.ts"))).status).toBe(404)
      expect((await fetch(host.pagesOrigin + first.pathname + "coding/clang.wasm")).status).toBe(404)
      expect(await (await fetch(host.pages.file("demo", "view.js"))).text()).toContain("second")
    } finally {
      host.close()
    }
  })

  test("serves the app's own documents so that no page may frame them (§6, §11)", async () => {
    const root = folder()
    folders.push(root)
    const pluginFolder = plugin(root)
    const host = hostWith(appBuild(root), [pluginFolder])

    const entry = await fetch(`${host.origin}/`)
    expect(entry.headers.get("content-security-policy")).toBe("frame-ancestors 'none'")

    // A plugin's view is a module the app imports; nothing here frames anything, so its
    // answer keeps no policy of its own.
    const view = await fetch(host.pages.file("demo", "view.js"))
    expect(view.headers.get("content-security-policy")).toBeNull()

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
      "connect-src 'self' https://api.example.com",
    )

    const assetPath = new URL(url)
    const asset = await fetch(`${assetPath.origin}${assetPath.pathname}/app.js`)
    expect(await asset.text()).toContain("export const ready")

    // Without a manifest a page reaches nothing but its own bytes.
    writeFileSync(join(pageFolder, "index.html"), "<h1>a page with no manifest</h1>")
    rmSync(join(pageFolder, "page.json"))
    const closed = await fetch(url)
    const bare = closed.headers.get("content-security-policy") ?? ""
    expect(bare).toContain("connect-src 'self'; frame-src 'none'")

    const missing = await fetch(`${host.origin}/page/room_1/surf_1/9`)
    expect(missing.status).toBe(404)

    host.close()
  })

  test("a market preview answers at an address of its own (§9)", async () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])

    const url = host.pages.preview("entry_1", {
      "index.html": "<h1>the entry</h1>",
      // A preview nobody installed reaches nothing it asks for (§9).
      "page.json": JSON.stringify({
        connectSrc: ["https://api.example.com"],
        frameSrc: ["https://example.com"],
      }),
    })

    const preview = await fetch(url)
    expect(preview.status).toBe(200)
    expect(await preview.text()).toContain("the entry")
    const policy = preview.headers.get("content-security-policy") ?? ""
    expect(policy).toContain("connect-src 'self'; frame-src 'none'")
    expect(policy).not.toContain("api.example.com")

    // A preview is served the way a page is, and every publish of one entry reuses its address.
    const again = host.pages.preview("entry_1", { "index.html": "<h1>the entry</h1>" })
    expect(again).toBe(url)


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

describe("the pages origin", () => {
  test("serves a published page on a host of its own, on both loopback families", async () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [plugin(root)])

    host.pages.publish("surf_1", 3, { "index.html": "<h1>its own port</h1>" })
    const url = host.pages.page("room_1", "surf_1", 3)
    const address = new URL(url)
    const listener = new URL(host.pagesOrigin)

    // The page's host is the page's identity, on the pages listener's port: one origin per page,
    // so two pages never share storage and no page shares the app's (§6).
    expect(address.hostname).toBe(pageHost("page", ["room_1", "surf_1"]))
    expect(address.port).toBe(listener.port)
    expect(address.origin).not.toBe(host.pagesOrigin)
    const page = await fetch(url)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain("its own port")

    // `*.localhost` resolves to either loopback address, so the listener must answer on both.
    for (const family of ["127.0.0.1", "::1"]) {
      const status = await onFamily(family, address, "/page/room_1/surf_1/3")
      expect(status).toBe(200)
    }

    // The same path on another page's host is another page's address, and answers nothing.
    const elsewhere = new URL(url)
    elsewhere.hostname = pageHost("page", ["room_2", "surf_1"])
    expect((await fetch(elsewhere)).status).toBe(404)

    // The app's port answers no page, and the pages port answers no app: no shell, no
    // plugin view, no socket, no token.
    expect((await fetch(`${host.origin}/page/room_1/surf_1/3`)).status).toBe(404)
    expect((await fetch(`${host.origin}/preview/`)).status).toBe(404)
    expect((await fetch(`${host.pagesOrigin}/`)).status).toBe(404)
    expect((await fetch(`${host.pagesOrigin}/assets/app.js`)).status).toBe(404)
    expect((await fetch(`${host.pagesOrigin}/plugin/demo/view.js`)).status).toBe(404)
    const socket = await fetch(`${host.pagesOrigin}${WIRE_SOCKET_PATH}`, {
      headers: { upgrade: "websocket", connection: "upgrade" },
    })
    expect(socket.status).toBe(404)

    host.close()
  })

  test("serves pages on the v4 loopback alone when the machine has no v6 one (§6)", async () => {
    const root = folder()
    folders.push(root)
    const warned: string[] = []
    const host = createWebHost({
      appDist: appBuild(root),
      pubDir: join(root, "pub"),
      pluginFolders: () => [],
      log: { ...quiet, warn: (_scope, message) => warned.push(message) },
      bindPages: (hostname, port, fetch) => {
        if (hostname === "::1") throw new Error("no v6 loopback on this machine")
        return Bun.serve({ hostname, port, fetch })
      },
    })

    host.pages.publish("surf_1", 1, { "index.html": "<h1>v4 alone</h1>" })
    const address = new URL(host.pages.page("room_1", "surf_1", 1))

    expect(await onFamily("127.0.0.1", address, "/page/room_1/surf_1/1")).toBe(200)
    // Nothing answers on the family the host could not bind, and the host says why once.
    await expect(onFamily("::1", address, "/page/room_1/surf_1/1")).rejects.toThrow()
    expect(warned).toEqual(["serving pages on the v4 loopback only"])

    host.close()
  })

  test("names in the page's policy the one app that may frame it and the sources it may reach", async () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])

    host.pages.publish("surf_1", 1, {
      "index.html": "<h1>x</h1>",
      "page.json": JSON.stringify({ connectSrc: ["https://api.example.com"] }),
    })

    const policy = (await fetch(host.pages.page("room_1", "surf_1", 1))).headers.get(
      "content-security-policy",
    )
    expect(policy).toContain(`frame-ancestors ${host.origin}`)
    // A page's own origin is in `connect-src` beside what it declares: its files are
    // served from the page's own host, so without it a page could not fetch itself.
    expect(policy).toContain("connect-src 'self' https://api.example.com")

    host.close()
  })

  test("refuses a page whose manifest names something that is not an origin", () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])

    expect(() =>
      host.pages.publish("surf_1", 1, {
        "index.html": "<h1>x</h1>",
        "page.json": JSON.stringify({ connectSrc: ["https://api.example.com/v1"] }),
      }),
    ).toThrow(/origin/)

    host.close()
  })

  test("hands the client the pages origin in the launch url", () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])

    const launch = new URL(host.appUrl("t0k"))
    expect(launch.origin).toBe(host.origin)
    expect(launch.searchParams.get("token")).toBe("t0k")
    expect(launch.searchParams.get(PAGES_ORIGIN_PARAM)).toBe(host.pagesOrigin)

    host.close()
  })

  test("closes both ports", async () => {
    const root = folder()
    folders.push(root)
    const host = hostWith(appBuild(root), [])
    host.pages.publish("surf_1", 1, { "index.html": "<h1>x</h1>" })
    const page = host.pages.page("room_1", "surf_1", 1)
    const app = host.origin

    host.close()

    await expect(fetch(page)).rejects.toThrow()
    await expect(fetch(`${app}/`)).rejects.toThrow()
  })
})

afterAll(() => {
  for (const root of folders) rmSync(root, { recursive: true, force: true })
})

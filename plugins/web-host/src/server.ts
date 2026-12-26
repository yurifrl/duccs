import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, sep } from "node:path"
import { RELEASES, openRelease, readPointer, runtimeType, type Release } from "@duck/contracts/release"

import {
  MAX_PAGE_BYTES,
  MAX_PAGE_FILE_BYTES,
  MAX_PAGE_FILES,
  PAGE_ENTRY,
  PAGE_MANIFEST,
  PAGES_ORIGIN_PARAM,
  PageManifestSchema,
  pageHost,
  type PageServer,
  type PluginOrigin,
  type SocketSource,
  pageUrl,
  PLUGIN_FILE_PATH,
  PREVIEW_PREFIX,
  previewUrl,
  SURFACE_PAGE_PATH,
  WIRE_SOCKET_PATH,
  WIRE_TOKEN_PARAM,
} from "@duck/contracts"

/**
 * The product's HTTP servers (§11), and there are three of them: the app's, on a
 * loopback port the OS hands out at start, serving the one build of the React
 * app, its plugin view modules and the socket beside them; and two page listeners
 * sharing a second port, one per loopback family, serving published pages and
 * market previews and nothing else.
 *
 * The split is what lets a page be framed with `allow-same-origin` at all: a page
 * runs its own scripts on an origin of its own, so it keeps its storage and its
 * forms while reaching neither the app's DOM, the app's storage, nor the app's
 * socket — and a preview of an entry nobody installed is never served from the
 * app's port.
 *
 * The client connection itself belongs to the core, so the app's server is handed
 * a hub to attach each upgraded socket to and nothing else: it decides where a
 * request resolves, never what a frame means.
 */

/** The log lines the server writes; `@duck/core`'s logger fits as is. */
export interface HostLog {
  info(scope: string, message: string, data?: Record<string, unknown>): void
  /** Something the host works without: a page listener it could not bind (§6). */
  warn(scope: string, message: string, data?: Record<string, unknown>): void
  error(scope: string, message: string, data?: Record<string, unknown>): void
}

/** One bound listener, as the host uses it: `Bun.serve`'s server fits as is (§6). */
export interface HostListener {
  readonly port?: number
  stop(force?: boolean): void
}

/**
 * Binds one pages listener on one loopback address, on the port it is given.
 * `Bun.serve` fits as is; a test hands its own to make a bind fail (§6).
 */
export type PagesBind = (
  hostname: string,
  port: number,
  fetch: (request: Request) => Response,
) => HostListener

/** What a socket must offer the client connection: Bun's `ServerWebSocket` fits as is. */
export interface HostSocket {
  send(text: string): void
  close(code?: number, reason?: string): void
}

/** One upgraded socket, as the core's client hub hands it back. */
export interface HostConnection {
  receive(text: string): void
  /** The socket went away; the hub stops pushing to it (§11). */
  closed(): void
}

/** The core's client hub, as far as the server needs it (§11). */
export interface HostMount {
  attach(socket: HostSocket, source: SocketSource): HostConnection
}

/** One plugin folder, so its prebuilt view module can be served by id (§2, §6). */
export interface PluginFolder {
  id: string
  dir: string
  origin?: PluginOrigin
}

export interface WebHostOptions {
  /** `apps/web/dist`, the one build both clients load (§11). */
  appDist: string
  /** Only a development composition may grant a second exact app origin. */
  developmentOrigin?: string
  /** Where a published page's folder is copied: `<pubDir>/<surface>/v<version>` (§6). */
  pubDir: string
  /** The loaded plugin folders, read lazily: a plugin loads after the server starts (§2). */
  pluginFolders: () => ReadonlyArray<PluginFolder>
  log: HostLog
  /** How the pages listeners are bound; `Bun.serve` unless a test hands its own (§6). */
  bindPages?: PagesBind
}

export interface WebHost {
  /** What a page request gets instead of the app when its build is missing (§11). */
  readonly built: boolean
  readonly port: number
  /** `http://127.0.0.1:<port>`, the origin the app and the socket share (§11). */
  readonly origin: string
  /**
   * The pages listener's loopback address, `http://127.0.0.1:<port>`: the port its
   * two loopback servers share. A page is not served from it — each is served on a
   * host of its own at that port (`pageHost`, §6) — so nothing but a page's own
   * address, which this base alone can be built from, names it.
   */
  readonly pagesOrigin: string
  /** The plugin files, published pages and previews a plugin hands the client (§6, §9). */
  readonly pages: PageServer
  /**
   * The URL the core prints: the app's origin with the session token already in
   * it, and the pages origin riding beside the token because the client is what
   * frames a page and a plugin's view module has no other way to hear of it (§11).
   */
  appUrl(token: string): string
  /** Hands the client hub to the server; an upgrade before this is refused (§11). */
  listen(mount: HostMount): void
  close(): void
}

const PLUGIN_PREFIX = `${PLUGIN_FILE_PATH}/`
const PAGE_PREFIX = `${SURFACE_PAGE_PATH}/`

/** A page's own bytes are inline, so scripts and styles are allowed in place (§6). */
const PAGE_CSP =
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; font-src 'self' data:; base-uri 'none'; form-action 'none'"

/** A path under `root`, or `undefined` when it climbs out of it. */
function under(root: string, pathname: string): string | undefined {
  const target = join(root, pathname)
  return target === root || target.startsWith(root + sep) ? target : undefined
}

/** Why a page folder cannot land, or `undefined` when it may (§6). */
function pageRefusal(files: Readonly<Record<string, string>>): string | undefined {
  const names = Object.keys(files)
  if (!names.includes(PAGE_ENTRY)) return `a page folder needs ${PAGE_ENTRY} at its root`
  if (names.length > MAX_PAGE_FILES) return `a page folder holds at most ${MAX_PAGE_FILES} files`
  let total = 0
  for (const [name, body] of Object.entries(files)) {
    const size = Buffer.byteLength(body)
    if (size > MAX_PAGE_FILE_BYTES) return `${name} is over ${MAX_PAGE_FILE_BYTES} bytes`
    total += size
  }
  if (total > MAX_PAGE_BYTES) return `the page is over ${MAX_PAGE_BYTES} bytes`
  return names.includes(PAGE_MANIFEST) ? manifestRefusal(files[PAGE_MANIFEST] ?? "") : undefined
}

/**
 * Why a page's own `page.json` cannot govern it, or `undefined` when it may (§6):
 * the sources it names become its policy, so each one is read here, once, before
 * the folder lands — a policy nobody validated is a policy a page wrote for itself.
 */
function manifestRefusal(body: string): string | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return `${PAGE_MANIFEST} is not JSON`
  }
  const manifest = PageManifestSchema.safeParse(parsed)
  if (manifest.success) return undefined
  const reasons = manifest.error.issues.map(
    (issue) => `${issue.path.join(".") || PAGE_MANIFEST} ${issue.message}`,
  )
  return `${PAGE_MANIFEST} is not a page manifest: ${reasons.join("; ")}`
}

/** One page folder written whole: staged, then renamed, so a request never sees half of it (§6). */
function writePageFolder(folder: string, files: Readonly<Record<string, string>>): void {
  const refusal = pageRefusal(files)
  if (refusal !== undefined) throw new Error(refusal)
  const staging = `${folder}.staging`
  rmSync(staging, { recursive: true, force: true })
  for (const [name, body] of Object.entries(files)) {
    const target = under(staging, name)
    if (target === undefined) throw new Error(`a page file climbs out of its folder: ${name}`)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, body)
  }
  rmSync(folder, { recursive: true, force: true })
  renameSync(staging, folder)
}

/** One readable file, or nothing: a directory or a missing path is not served (§11). */
function fileAt(target: string | undefined): Response | undefined {
  if (target === undefined) return undefined
  try {
    if (!statSync(target).isFile()) return undefined
  } catch {
    return undefined
  }
  return new Response(Bun.file(target, { type: runtimeType(target) }))
}

/**
 * The app's own documents, marked so that no page may frame them (§6, §11): the app
 * runs in a window at the top level and never inside a page, so a page that framed it
 * would be a page drawing the app's controls. The build's scripts and the plugin
 * modules are not documents and keep their answers as they are; this is the app's
 * only policy.
 */
function appDocument(served: Response): Response {
  if (!(served.headers.get("content-type") ?? "").startsWith("text/html")) return served
  served.headers.set("content-security-policy", "frame-ancestors 'none'")
  return served
}

const NOT_BUILT = `<!doctype html>
<meta charset="utf-8">
<title>DUCC</title>
<body style="font: 16px system-ui; max-width: 40rem; margin: 4rem auto">
<h1>The web app is not built</h1>
<p><code>apps/web/dist</code> has no verified app release. Build the app, then reload.</p>
</body>
`

/** The two loopback addresses the host listens on: the app on the first, pages on both (§6). */
const LOOPBACK_V4 = "127.0.0.1"
const LOOPBACK_V6 = "::1"

export function createWebHost(options: WebHostOptions): WebHost {
  const { appDist, log } = options
  let mount: HostMount | undefined
  /** The app's origin, read by a page's policy: the one frame a page may be drawn in (§6). */
  let origin = ""

  const releases = new Map<string, Release>()

  function selected(id?: string) {
    try {
      const key = id ?? readPointer(appDist)?.current
      if (!key) return undefined
      const release = releases.get(key) ?? openRelease(appDist, key)
      releases.set(key, release)
      return release
    } catch {
      // Neither a damaged pointer nor an invalid release may expose a loose file.
      return undefined
    }
  }

  /** Installed overrides keep their own lifecycle. A bundled plugin may only
   * expose the browser assets declared in the selected release. */
  function pluginFile(pluginId: string, path: string): Response | undefined {
    const folder = options.pluginFolders().find((candidate) => candidate.id === pluginId)
    if (!folder) return undefined
    return folder.origin === "bundled"
      ? appFile(`${PLUGIN_PREFIX}${pluginId}/${path}`)
      : fileAt(under(folder.dir, path))
  }

  /** Resolve the root on every navigation. The document's base pins subsequent
   * Vite imports, shared modules, built-in views and workers to one generation. */
  function appFile(pathname: string): Response | undefined {
    const [, prefix, id, ...rest] = pathname.split("/")
    const pinned = prefix === RELEASES
    const release = selected(pinned ? id : undefined)
    if (!release) return undefined
    const path = (pinned ? rest.join("/") : pathname.slice(1)) || PAGE_ENTRY
    const file = release.resolve(path)
    if (!file) return undefined
    if (path !== PAGE_ENTRY) return fileAt(file)
    const base = `<base href="/${RELEASES}/${release.id}/">`
    const html = readFileSync(file, "utf8").replace("<head>", "<head>" + base)
    return new Response(html, { headers: {
      "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    } })
  }

  /**
   * One published page version, resolved from its address: the folder the
   * publisher copied, its `page.json`, and the file this request names inside it
   * (§6). The policy is minted here from that manifest, so a folder that reaches
   * the network only does so because its own manifest said which origins.
   *
   * The request's host must be the page's own label: the label is the page, so an
   * address that names this path on another label is another page's address, and
   * answers nothing here.
   */
  function pageFile(rest: string, host: string): Response | undefined {
    const [roomId, surfaceId, version, ...path] = rest.split("/")
    if (roomId === undefined || surfaceId === undefined) return undefined
    if (host !== pageHost("page", [roomId, surfaceId])) return undefined
    if (version === undefined || !/^v?\d+$/.test(version)) return undefined
    const base = under(options.pubDir, surfaceId)
    if (base === undefined) return undefined
    const folder = join(base, `v${version.replace(/^v/, "")}`)
    return pageResponse(folder, path, pagePolicy(folder, origin))
  }

  /** One market entry's preview folder, framed the same way a page is (§9), on its own label. */
  function previewFile(rest: string, host: string): Response | undefined {
    const [entryId, ...path] = rest.split("/")
    if (entryId === undefined || entryId === "") return undefined
    if (host !== pageHost("preview", [entryId])) return undefined
    const folder = under(join(options.pubDir, "preview"), entryId)
    return folder === undefined ? undefined : pageResponse(folder, path, previewPolicy(origin))
  }

  /** One file of a page folder, served under the policy that folder's kind mints (§6, §9). */
  function pageResponse(
    folder: string,
    path: readonly string[],
    policy: string,
  ): Response | undefined {
    const served = fileAt(under(folder, path.filter((part) => part !== "").join("/") || PAGE_ENTRY))
    if (served === undefined) return undefined
    const headers = new Headers(served.headers)
    headers.set("content-security-policy", `${PAGE_CSP}; ${policy}`)
    return new Response(served.body, { headers })
  }

  /** The app's port: the build, the plugin modules and the socket, and no page (§11). */
  function respond(request: Request): Response {
    const pathname = decodeURIComponent(new URL(request.url).pathname)
    if (pathname.startsWith(PLUGIN_PREFIX)) {
      const slash = pathname.indexOf("/", PLUGIN_PREFIX.length)
      if (slash < 0) return new Response("no plugin file", { status: 404 })
      const served = pluginFile(pathname.slice(PLUGIN_PREFIX.length, slash), pathname.slice(slash + 1))
      return served ?? new Response("no plugin file", { status: 404 })
    }
    const served = appFile(pathname)
    if (served !== undefined) return appDocument(served)
    if (pathname === "/" || pathname === `/${PAGE_ENTRY}`) {
      return appDocument(
        new Response(NOT_BUILT, { headers: { "content-type": "text/html; charset=utf-8" } }),
      )
    }
    return new Response("not found", { status: 404 })
  }

  /** The pages' listeners: published pages and market previews, and no app of any kind (§6, §9). */
  function pagesAnswer(request: Request): Response {
    const url = new URL(request.url)
    const pathname = decodeURIComponent(url.pathname)
    if (pathname.startsWith(PAGE_PREFIX)) {
      const served = pageFile(pathname.slice(PAGE_PREFIX.length), url.hostname)
      return served ?? new Response("no published page", { status: 404 })
    }
    if (pathname.startsWith(PREVIEW_PREFIX)) {
      const served = previewFile(pathname.slice(PREVIEW_PREFIX.length), url.hostname)
      return served ?? new Response("no market preview", { status: 404 })
    }
    return new Response("not found", { status: 404 })
  }

  const connections = new WeakMap<object, HostConnection>()
  const server = Bun.serve<{ appOrigin: boolean }>({
    hostname: LOOPBACK_V4,
    port: 0,
    fetch(request, bun) {
      if (new URL(request.url).pathname === WIRE_SOCKET_PATH) {
        // The token the client echoes in its `auth` frame comes from its own page URL (§11).
        if (mount === undefined) return new Response("the core is not attached", { status: 503 })
        const from = request.headers.get("origin")
        const appOrigin = from === origin || (
          from !== null && from !== "null" && from === options.developmentOrigin
        )
        return bun.upgrade(request, { data: { appOrigin } })
          ? undefined
          : new Response("this endpoint speaks WebSocket", { status: 400 })
      }
      return respond(request)
    },
    websocket: {
      open(ws) {
        if (mount === undefined) {
          ws.close(1011, "the core is not attached")
          return
        }
        connections.set(ws, mount.attach(ws, { transport: "web", appOrigin: ws.data.appOrigin }))
      },
      message(ws, message) {
        connections.get(ws)?.receive(typeof message === "string" ? message : message.toString())
      },
      close(ws) {
        connections.get(ws)?.closed()
        connections.delete(ws)
      },
    },
  })

  const port = server.port ?? 0
  origin = `http://${LOOPBACK_V4}:${port}`

  /**
   * Two servers on one port, one per loopback family: a browser resolves
   * `<label>.localhost` to whichever it prefers, and on this machine that is the
   * v6 address first, so a v4-only listener answered no page at all (§6). The app
   * origin is set above, not here: every page's policy names it, so a listener
   * that answers before it is set would serve a policy with an empty
   * `frame-ancestors`.
   */
  const bind: PagesBind =
    options.bindPages ?? ((hostname, port, fetch) => Bun.serve({ hostname, port, fetch }))
  const pagesV4 = bind(LOOPBACK_V4, 0, pagesAnswer)
  const pagesOrigin = `http://${LOOPBACK_V4}:${pagesV4.port ?? 0}`
  const pagesV6 = bindV6(pagesV4.port ?? 0)

  /**
   * The v6 listener, or nothing when this machine has no v6 loopback (§6): the pages
   * still answer on v4, and the host says once why one family is missing instead of
   * refusing to start.
   */
  function bindV6(port: number): HostListener | undefined {
    try {
      return bind(LOOPBACK_V6, port, pagesAnswer)
    } catch (error) {
      log.warn("web-host", "serving pages on the v4 loopback only", { error: String(error) })
      return undefined
    }
  }
  log.info("web-host", selected()?.resolve(PAGE_ENTRY) ? "serving the web app" : "the web app is not built", {
    origin,
    pagesOrigin,
  })

  return {
    get built() { return !!selected()?.resolve(PAGE_ENTRY) },
    port,
    origin,
    pagesOrigin,
    pages: createPageStore(options.pubDir, () => ({ origin, pagesOrigin })),
    appUrl(token) {
      const url = new URL(origin)
      url.searchParams.set(WIRE_TOKEN_PARAM, token)
      url.searchParams.set(PAGES_ORIGIN_PARAM, pagesOrigin)
      return url.toString()
    },
    listen(next) {
      mount = next
    },
    close() {
      mount = undefined
      server.stop(true)
      pagesV4.stop(true)
      pagesV6?.stop(true)
    },
  }
}

/**
 * The policy a published page is served under, minted from the manifest frozen
 * with its version (§6): the app and nothing else may frame it
 * (`frame-ancestors`), its own files plus the origins the manifest names may be
 * reached (`connect-src`), and only the origins it names may be framed
 * (`frame-src`).
 */
function pagePolicy(folder: string, appOrigin: string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(join(folder, PAGE_MANIFEST), "utf8"))
  } catch {
    return `frame-ancestors ${appOrigin}; connect-src 'self'; frame-src 'none'`
  }
  const manifest = PageManifestSchema.safeParse(parsed)
  const connect = manifest.success ? (manifest.data.connectSrc ?? []) : []
  const frame = manifest.success ? (manifest.data.frameSrc ?? []) : []
  const reachable = sources(["'self'", ...connect])
  return `frame-ancestors ${appOrigin}; connect-src ${reachable}; frame-src ${sources(frame)}`
}

/**
 * The policy a market preview is served under (§6, §9): its own files and nothing
 * else, whatever its `page.json` asks — the person has not installed it, so it
 * reaches no other origin and frames none.
 */
function previewPolicy(appOrigin: string): string {
  return `frame-ancestors ${appOrigin}; connect-src 'self'; frame-src 'none'`
}

/** One directive's sources, or `'none'` when the folder asked for nothing (§6). */
function sources(list: readonly string[]): string {
  return list.length === 0 ? "'none'" : list.join(" ")
}

/** Publishing needs only the data directory. A browser session supplies the origins lazily. */
export function createPageStore(
  pubDir: string,
  host: () => Pick<WebHost, "origin" | "pagesOrigin"> | undefined,
): PageServer {
  return {
    file(pluginId, path) {
      return `${host()?.origin ?? ""}${PLUGIN_PREFIX}${encodeURIComponent(pluginId)}/${path}`
    },
    page(roomId, surfaceId, version) {
      return pageUrl(host()?.pagesOrigin ?? "", roomId, surfaceId, version)
    },
    publish(surfaceId, version, files) {
      const base = under(pubDir, surfaceId)
      if (base === undefined) return
      writePageFolder(join(base, `v${version}`), files)
    },
    preview(entryId, files) {
      const folder = under(join(pubDir, "preview"), entryId)
      if (folder === undefined) throw new Error(`"${entryId}" is not a market entry id`)
      writePageFolder(folder, files)
      return previewUrl(host()?.pagesOrigin ?? "", entryId)
    },

  }
}

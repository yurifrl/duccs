import { statSync } from "node:fs"
import { join, sep } from "node:path"

import { type PageServer, WIRE_SOCKET_PATH, WIRE_TOKEN_PARAM } from "@duck/contracts"

/**
 * The one HTTP server the product has (§11): it serves the built React app, the
 * plugins' prebuilt view modules, and the socket the app talks to — all from the
 * port the OS hands out at start, so a browser tab and the desktop window load
 * the same build from the same origin.
 *
 * The client connection itself belongs to the core, so the server is handed a
 * hub to attach each upgraded socket to and nothing else: it decides where a
 * request resolves, never what a frame means.
 */

/** The log lines the server writes; `@duck/core`'s logger fits as is. */
export interface HostLog {
  info(scope: string, message: string, data?: Record<string, unknown>): void
  error(scope: string, message: string, data?: Record<string, unknown>): void
}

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
  attach(socket: HostSocket): HostConnection
}

/** One plugin folder, so its prebuilt view module can be served by id (§2, §6). */
export interface PluginFolder {
  id: string
  dir: string
}

export interface WebHostOptions {
  /** `apps/web/dist`, the one build both clients load (§11). */
  appDist: string
  /** The loaded plugin folders, read lazily: a plugin loads after the server starts (§2). */
  pluginFolders: () => ReadonlyArray<PluginFolder>
  log: HostLog
  hostname?: string
}

export interface WebHost {
  /** What a page request gets instead of the app when its build is missing (§11). */
  readonly built: boolean
  readonly port: number
  /** `http://127.0.0.1:<port>`, the origin the app and the socket share (§11). */
  readonly origin: string
  /** The plugin files and published pages a plugin hands the client (§6, §9). */
  readonly pages: PageServer
  /** The URL the core prints: the origin with the session token already in it (§11). */
  appUrl(token: string): string
  /** Hands the client hub to the server; an upgrade before this is refused (§11). */
  listen(mount: HostMount): void
  close(): void
}

const APP_ENTRY = "index.html"
const PLUGIN_PREFIX = "/plugin/"
const PAGE_PREFIX = "/page/"

/** A path under `root`, or `undefined` when it climbs out of it. */
function under(root: string, pathname: string): string | undefined {
  const target = join(root, pathname)
  return target === root || target.startsWith(root + sep) ? target : undefined
}

/** One readable file, or nothing: a directory or a missing path is not served (§11). */
function fileAt(target: string | undefined): Response | undefined {
  if (target === undefined) return undefined
  try {
    if (!statSync(target).isFile()) return undefined
  } catch {
    return undefined
  }
  return new Response(Bun.file(target))
}

const NOT_BUILT = `<!doctype html>
<meta charset="utf-8">
<title>Duck Legion</title>
<body style="font: 16px system-ui; max-width: 40rem; margin: 4rem auto">
<h1>The web app is not built</h1>
<p><code>apps/web/dist</code> has no index.html. Build the app, then reload.</p>
</body>
`

export function createWebHost(options: WebHostOptions): WebHost {
  const { appDist, log } = options
  const hostname = options.hostname ?? "127.0.0.1"
  const built = statSafe(join(appDist, APP_ENTRY))
  let mount: HostMount | undefined

  /** One plugin's prebuilt view module, by id, resolved at request time (§2, §6). */
  function pluginFile(pluginId: string, path: string): Response | undefined {
    const folder = options.pluginFolders().find((candidate) => candidate.id === pluginId)
    return folder === undefined ? undefined : fileAt(under(folder.dir, path))
  }

  /** One path of the app's own build, with `/` answering the entry document (§11). */
  function appFile(pathname: string): Response | undefined {
    if (!built) return undefined
    if (pathname === "/") return fileAt(join(appDist, APP_ENTRY))
    return fileAt(under(appDist, pathname))
  }

  function respond(request: Request): Response {
    const pathname = decodeURIComponent(new URL(request.url).pathname)
    if (pathname.startsWith(PLUGIN_PREFIX)) {
      const slash = pathname.indexOf("/", PLUGIN_PREFIX.length)
      if (slash < 0) return new Response("no plugin file", { status: 404 })
      const served = pluginFile(pathname.slice(PLUGIN_PREFIX.length, slash), pathname.slice(slash + 1))
      return served ?? new Response("no plugin file", { status: 404 })
    }
    // A published page version is read from the surface store, which this stage has
    // no reader for; the address is stable so a tab can be pointed at it (§6).
    if (pathname.startsWith(PAGE_PREFIX)) {
      return new Response("published pages are not served yet", { status: 501 })
    }
    const served = appFile(pathname)
    if (served !== undefined) return served
    if (!built && (pathname === "/" || pathname === `/${APP_ENTRY}`)) {
      return new Response(NOT_BUILT, { headers: { "content-type": "text/html; charset=utf-8" } })
    }
    return new Response("not found", { status: 404 })
  }

  const connections = new WeakMap<object, HostConnection>()
  const server = Bun.serve<{ connection?: HostConnection }>({
    hostname,
    port: 0,
    fetch(request, bun) {
      if (new URL(request.url).pathname === WIRE_SOCKET_PATH) {
        // The token the client echoes in its `auth` frame comes from its own page URL (§11).
        if (mount === undefined) return new Response("the core is not attached", { status: 503 })
        return bun.upgrade(request, { data: {} })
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
        connections.set(ws, mount.attach(ws))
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
  const origin = `http://${hostname}:${port}`
  log.info("web-host", built ? "serving the web app" : "the web app is not built", { origin })

  return {
    built,
    port,
    origin,
    pages: {
      file(pluginId, path) {
        return `${origin}${PLUGIN_PREFIX}${encodeURIComponent(pluginId)}/${path}`
      },
      page(roomId, surfaceId, version) {
        return `${origin}${PAGE_PREFIX}${encodeURIComponent(roomId)}/${encodeURIComponent(surfaceId)}/${version}`
      },
    },
    appUrl(token) {
      const url = new URL(origin)
      url.searchParams.set(WIRE_TOKEN_PARAM, token)
      return url.toString()
    },
    listen(next) {
      mount = next
    },
    close() {
      mount = undefined
      server.stop(true)
    },
  }
}

/** True when `path` names a readable file; a missing folder is simply not built yet. */
function statSafe(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

import { type SocketSource, type StorageMode, WIRE_CLOSE_POLICY_VIOLATION, WIRE_SOCKET_PATH, WIRE_TOKEN_PARAM } from "@duck/contracts"
import { releaseBase } from "@duck/contracts/release"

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

/**
 * The app's own documents, marked so that no page may frame them (§6, §11): the app
 * runs in a window at the top level and never inside a page, so a page that framed it
 * would be a page drawing the app's controls. The build's scripts and the plugin
 * modules are not documents and keep their answers as they are; this is the app's
 * only policy.
 */
export function appDocument(served: Response): Response {
  if (!(served.headers.get("content-type") ?? "").startsWith("text/html")) return served
  served.headers.set("content-security-policy", "frame-ancestors 'none'")
  return served
}

export function indexDocument(source: string, id: string, mode?: StorageMode, auth?: "setup" | "google") {
  const base = releaseBase(id, mode, auth)
  const html = source.replace("<head>", "<head>" + base)
  return appDocument(new Response(html, { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    "referrer-policy": "no-referrer",
  } }))
}

type Authentication = NonNullable<Extract<SocketSource, { transport: "web" }>["authentication"]>

interface Upgrade {
  appOrigin: boolean
  authentication?: Authentication
  lifetime?: AbortSignal
}

/** Installed by the deployment. A denied upgrade never reaches the core. */
export interface WebAccess {
  mode(): "setup" | "google"
  respond(request: Request, origin: string): Promise<Response>
  authorize(request: Request, origin: string): (Authentication & { lifetime?: AbortSignal }) | undefined
  close(): void
}

export interface AppAddress {
  hostname: string
  port: number
  /** Exact external origin when the server sits behind a reverse proxy. */
  origin?: string
  access?: WebAccess
  ready?: () => Promise<boolean>
}

export function serveApp(options: AppAddress & {
  respond(request: Request): Response
  developmentOrigin?: string
}) {
  let mount: HostMount | undefined
  let origin: string
  const connections = new WeakMap<object, HostConnection>()
  const { access, ready } = options
  const server = Bun.serve<Upgrade>({
    hostname: options.hostname,
    port: options.port,
    development: false,
    fetch(request, bun) {
      const path = new URL(request.url).pathname
      if (access && path.startsWith("/auth/")) return access.respond(request, origin)
      if (ready && path === "/healthz") return new Response("ok")
      if (ready && path === "/readyz") {
        const unavailable = () => new Response("unavailable", { status: 503 })
        return mount ? ready().then(ok => ok ? new Response("ok") : unavailable(), unavailable) : unavailable()
      }
      if (path === WIRE_SOCKET_PATH) {
        if (mount === undefined) return new Response("the core is not attached", { status: 503 })
        const from = request.headers.get("origin")
        const appOrigin = from === origin || (
          from !== null && from !== "null" && from === options.developmentOrigin
        )
        const authentication = access?.authorize(request, origin)
        if (access && !authentication) return new Response("forbidden", { status: 403 })
        return bun.upgrade(request, { data: { appOrigin, authentication, lifetime: authentication?.lifetime } })
          ? undefined
          : new Response("this endpoint speaks WebSocket", { status: 400 })
      }
      return options.respond(request)
    },
    websocket: {
      open(ws) {
        if (mount === undefined) {
          ws.close(1011, "the core is not attached")
          return
        }
        const { appOrigin, authentication, lifetime } = ws.data
        const revoke = () => ws.close(WIRE_CLOSE_POLICY_VIOLATION, "session ended")
        if (lifetime?.aborted) return revoke()
        lifetime?.addEventListener("abort", revoke, { once: true })
        const connection = mount.attach(ws, { transport: "web", appOrigin, authentication })
        connections.set(ws, {
          receive(text) {
            if (!lifetime?.aborted) connection.receive(text)
          },
          closed() {
            lifetime?.removeEventListener("abort", revoke)
            connection.closed()
          },
        })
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
  origin = options.origin ?? server.url.origin
  return {
    origin,
    port,
    appUrl(token: string) {
      const url = new URL(origin)
      url.searchParams.set(WIRE_TOKEN_PARAM, token)
      return url.toString()
    },
    listen(next: HostMount) {
      mount = next
    },
    close() {
      mount = undefined
      access?.close()
      server.stop(true)
    },
  }
}

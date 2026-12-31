import { deploymentOrigin, type OperationClient, type SurfaceClient, type WireEvent } from "@duck/contracts"
import { readLaunch } from "./launch"
import { openLink, type LinkOptions, type Link } from "./socket"

export * from "./launch"
export * from "./socket"
export * from "./store"

/** An explicitly configured server gets the token only in the authenticated socket handshake. */
export function deploymentTransport(origin: string, token: string): Pick<LinkOptions, "url" | "token"> {
  const url = deploymentOrigin(origin)
  if (!url) {
    throw new Error("DUCC_URL must be an HTTPS origin or an HTTP loopback origin.")
  }
  if (!token.trim()) throw new Error("Set DUCC_TOKEN for the production workspace.")
  return { url: readLaunch(url.href).socketUrl, token }
}

/** Local clients never forward the launch credential to an arbitrary host. */
export async function connect(
  href: string | undefined,
  surface: SurfaceClient,
  onEvent: (event: WireEvent) => void = () => {},
  onDisconnect: () => void = () => {},
): Promise<Link & OperationClient> {
  if (!href || !URL.canParse(href)) throw new Error("Invalid DUCCS launch URL")
  const url = new URL(href)
  const launch = readLaunch(href)
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || launch.mock) {
    throw new Error("Expected a local DUCCS launch URL with a token")
  }
  return connectLink({ url: launch.socketUrl, token: launch.token }, surface, onEvent, onDisconnect)
}

/** The authenticated handshake is the same on a WebSocket and a local pipe. */
export async function connectLink(
  transport: Pick<LinkOptions, "url" | "token" | "socket" | "reconnect">,
  surface: SurfaceClient,
  onEvent: (event: WireEvent) => void = () => {},
  onDisconnect: () => void = () => {},
): Promise<Link & OperationClient> {
  const ready = Promise.withResolvers<void>()
  const timeout = setTimeout(() => ready.reject(new Error("Core connection timed out")), 5000)
  const link = openLink({
    surface,
    ...transport,
    onEvent,
    onReady: () => ready.resolve(),
    onState(state) {
      if (state === "refused" || state === "offline") {
        ready.reject(new Error("Core connection failed"))
        onDisconnect()
      }
    },
  })
  try {
    await ready.promise
    return link
  } catch (error) {
    link.close()
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

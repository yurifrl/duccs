import type { OperationClient, SurfaceClient, WireEvent } from "@duck/contracts"
import { readLaunch } from "./launch"
import { openLink, type LinkOptions, type Link } from "./socket"

export * from "./launch"
export * from "./socket"
export * from "./store"

/** Local clients never forward the launch credential to an arbitrary host. */
export async function connect(
  href: string | undefined,
  surface: SurfaceClient,
  onEvent: (event: WireEvent) => void = () => {},
  onDisconnect: () => void = () => {},
): Promise<Link & OperationClient> {
  if (!href || !URL.canParse(href)) throw new Error("Invalid DUCC launch URL")
  const url = new URL(href)
  const launch = readLaunch(href)
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || launch.mock) {
    throw new Error("Expected a local DUCC launch URL with a token")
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

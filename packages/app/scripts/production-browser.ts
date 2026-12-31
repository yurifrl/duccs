import { connectLink, deploymentTransport, type SocketLike } from "@duck/client"
import { webSessionReply, type WireEvent } from "@duck/contracts"

// The DOM declarations omit Bun's options overload. This fixture runs on Bun.
const BrowserSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => SocketLike

/** Exercise the same token exchange and cookie-bound socket as a real browser.
 * A bare WebSocket is a CLI connection and cannot test web-only operations. */
export async function productionBrowser(origin: string, token: string, receive?: (event: WireEvent) => void) {
  const login = await fetch(origin + "/auth/token", {
    method: "POST", redirect: "error",
    headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ token }),
  })
  const cookie = login.headers.getSetCookie().find(value => value.includes("ducc-session="))?.split(";")[0]
  if (login.status !== 204 || !cookie) throw new Error("Browser token exchange failed")
  const response = await fetch(origin + "/auth/session", { headers: { cookie }, redirect: "error" })
  const session = webSessionReply.parse(await response.json())
  if (!session.authenticated || session.method !== "token" || session.token === token) {
    throw new Error("Missing browser credential")
  }
  return connectLink({
    ...deploymentTransport(origin, session.token), reconnect: false,
    socket: url => new BrowserSocket(url, { headers: { Origin: origin, Cookie: cookie } }),
  }, "web", receive)
}

import { PAGES_ORIGIN_PARAM, WIRE_SOCKET_PATH, WIRE_TOKEN_PARAM } from "@duck/contracts"

/** What the page's own URL says about reaching the core (§11). */
export interface Launch {
  socketUrl: string
  /** The core's token, from the URL (§11): the socket's first credential. */
  token: string
  /**
   * The pages listener's address (§6): left out when the URL names none, and then
   * no page can be framed.
   */
  pagesOrigin?: string
  mock: boolean
}

/**
 * The core prints the app's URL with its token already in it (§11). A URL with
 * no token means no core is behind the page, so the client opens the mock
 * transport instead of a socket.
 */
export function readLaunch(href: string): Launch {
  const url = new URL(href)
  const token = url.searchParams.get(WIRE_TOKEN_PARAM) ?? ""
  const pages = url.searchParams.get(PAGES_ORIGIN_PARAM)
  const protocol = url.protocol === "https:" ? "wss:" : "ws:"
  return {
    socketUrl: `${protocol}//${url.host}${WIRE_SOCKET_PATH}`,
    token,
    pagesOrigin: pages ?? undefined,
    mock: token.length === 0,
  }
}

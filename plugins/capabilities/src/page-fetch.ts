import { PAGE_FETCH_TIMEOUT_MS } from "@duck/contracts"

/**
 * One page off the network, under the policy every read tool shares: redirects are followed, so a
 * source that moved a page still answers, and the read gives up at the page limit instead of
 * holding a tool call open. What a failure says stays each caller's own, because the address it
 * cites is (§5, §7).
 */
export async function fetchPage(url: string): Promise<Response> {
  return await globalThis.fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(PAGE_FETCH_TIMEOUT_MS),
  })
}

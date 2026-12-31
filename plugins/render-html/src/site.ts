import type { SurfaceSite } from "@duck/contracts"

/** A frame may claim only the HTTP(S) origin its address actually names. */
export function siteOrigin(site: SurfaceSite): string | undefined {
  const url = URL.parse(site.url)
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) return
  if (url.origin === site.allow) return url.origin
}

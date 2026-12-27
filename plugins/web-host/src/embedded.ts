import { PAGE_ENTRY, PLUGIN_FILE_PATH, type PageServer } from "@duck/contracts"
import { INVENTORY, RELEASES, runtimePath, runtimeType } from "@duck/contracts/release"
import { type AppAddress, appDocument, indexDocument, serveApp } from "./app-server"

/** The compiler embeds the immutable inventory checked at build time. */
export interface EmbeddedRelease {
  id: string
  files: readonly Blob[]
}

function unavailable(): never {
  throw new Error("Published folders and market previews require a local workspace")
}

/** Only exact assets from this build are routable. There is no fallback directory. */
export async function createEmbeddedHost(release: EmbeddedRelease, address: AppAddress) {
  // Bun retains the basename of the embedded directory. Public URLs also include /releases/.
  const directory = release.id + "/"
  const prefix = `${RELEASES}/${directory}`
  const assets = new Map<string, Blob>()
  for (const file of release.files) {
    if (!("name" in file) || typeof file.name !== "string" || !file.name.startsWith(directory)) continue
    const path = file.name.slice(directory.length)
    if (path !== INVENTORY && runtimePath(path)) assets.set(path, file)
  }
  const index = await assets.get(PAGE_ENTRY)?.text()
  if (!index) throw new Error("Missing embedded web release")

  const host = serveApp({
    ...address,
    respond(request) {
      let path: string
      try {
        path = decodeURIComponent(new URL(request.url).pathname.slice(1))
      } catch {
        return new Response("invalid path", { status: 400 })
      }
      if (path.startsWith(prefix)) path = path.slice(prefix.length)
      if (!path || path === PAGE_ENTRY) return indexDocument(index, release.id, "production", address.access?.mode())
      const asset = assets.get(path)
      if (!asset) return new Response("not found", { status: 404 })
      const headers = { "content-type": runtimeType(path) ?? (asset.type || "application/octet-stream") }
      return appDocument(new Response(asset, { headers }))
    },
  })
  const pages: PageServer = {
    file: (pluginId, path) => `${host.origin}${PLUGIN_FILE_PATH}/${encodeURIComponent(pluginId)}/${path}`,
    page: unavailable, preview: unavailable, publish: unavailable,
  }
  return { ...host, pages }
}

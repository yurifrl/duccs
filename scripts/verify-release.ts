import { createHash } from "node:crypto"
import type { StorageMode } from "../packages/contracts/src/wire"
import { forEachAsset, releaseBase, RELEASES, runtimeType, type Release } from "../packages/contracts/src/release"

export async function verifyAssets(origin: string, web: Release, mode?: StorageMode) {
  const prefix = `/${RELEASES}/${web.id}/`
  let bytes = 0
  await forEachAsset(web.files, async file => {
    const entry = file.path === "index.html"
    const response = await fetch(origin + (entry ? "/" : prefix + file.path), { redirect: "error" })
    if (!response.ok || !response.body) throw new Error(`Missing runtime file: ${file.path}`)
    const type = runtimeType(file.path)
    if (type && !response.headers.get("content-type")?.startsWith(type)) {
      throw new Error(`Wrong media type: ${file.path}`)
    }
    const digest = createHash("sha256")
    if (entry) {
      const html = await response.text()
      const base = releaseBase(web.id, mode)
      if (!html.includes(base)) throw new Error("The window selected a different release")
      digest.update(html.replace(base, ""))
    } else {
      for await (const part of response.body) digest.update(part)
    }
    if (file.sha256 !== digest.digest("hex")) throw new Error(`Unexpected bytes: ${file.path}`)
    bytes += file.bytes
  })
  return { bytes, files: web.files.length }
}

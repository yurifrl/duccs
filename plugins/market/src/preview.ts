import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { type MarketEntry, PAGE_ENTRY, type PageServer, type SurfaceFrame } from "@duck/contracts"

import { fetchTree, insideTree, walk } from "./cache"

/**
 * Publishes a featured entry's preview and answers the frame the client mounts
 * (§9). The files come from the pinned commit and the host serves them, so this
 * plugin never serves a page itself. A preview that is a single image has no
 * page to frame, and this build hands a plugin no way to publish bytes.
 */
export async function publishPreview(
  entry: MarketEntry,
  marketDir: string,
  pages: PageServer,
): Promise<SurfaceFrame | undefined> {
  const featured = entry.featured
  if (featured === undefined) return undefined
  if (featured.preview.source !== "page") {
    throw new Error(
      `${entry.id}'s preview is an image; this build publishes text pages only, so it needs a page preview`,
    )
  }

  const tree = await fetchTree(entry.source, marketDir)
  const folder = insideTree(tree.root, featured.preview.path)
  if (!existsSync(join(folder, PAGE_ENTRY))) {
    throw new Error(
      `${entry.source.git} at ${tree.commit} has no ${featured.preview.path}/${PAGE_ENTRY} to preview`,
    )
  }

  return pages.preview(entry.id, texts(folder))
}

/** One folder's files as the page map `pages.preview` takes: relative path to text (§9). */
function texts(folder: string): Record<string, string> {
  const files: Record<string, string> = {}
  for (const path of walk(folder)) files[path] = readFileSync(join(folder, path), "utf8")
  return files
}

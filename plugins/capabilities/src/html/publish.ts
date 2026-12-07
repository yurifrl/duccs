import { WORK_MOUNT, type Tool } from "@duck/contracts"
import { z } from "zod"

import { refused } from "./refused"
import { surfacePart, writeSurface } from "./surface"
import { readPageFiles, titleOf } from "./work"

export const publishParameters = z.object({
  /** A file or folder inside `/work`; the whole folder when left out. */
  path: z.string().optional(),
  /** `inline` puts the page in this message; `tab` puts it in the duck's HTML tab. */
  placement: z.enum(["inline", "tab"]).optional(),
  /** The surface's title; the page's own `<title>` when left out. */
  title: z.string().optional(),
})

/**
 * `publish` (§5, §6): the bytes a duck already built in its own folder become a
 * new version of its html surface, served by the page server and shown in the
 * message or in its HTML tab. The folder is the duck's `/work` mount and nothing
 * else, so a page never reads a path it did not earn (§7).
 */
export const publish: Tool = {
  name: "publish",
  description:
    "Publish a file or folder from your /work folder as an HTML page, shown in this message or in " +
    "your HTML tab. The folder needs an index.html; `page.json` may name the origins it reaches.",
  parameters: publishParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { path = "", placement = "inline", title } = publishParameters.parse(args)
    const folder = ctx.mounts[WORK_MOUNT]
    if (folder === undefined) {
      return {
        output:
          "publish needs the workspace capability: this duck has no /work folder. " +
          "Use write_page and pass the HTML itself instead.",
      }
    }

    try {
      const files = readPageFiles(folder, path)
      const written = await writeSurface(ctx, {
        renderer: "html",
        placement,
        title: title ?? titleOf(files),
        source: files,
        files,
      })
      return {
        output: `published ${Object.keys(files).length} file(s) as ${written.surfaceId} v${written.version}`,
        part: surfacePart(written),
      }
    } catch (error) {
      return refused(error)
    }
  },
}

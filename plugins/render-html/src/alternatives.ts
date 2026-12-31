import type { SurfaceAlternative } from "@duck/contracts"
import { validateHtml } from "./core"
import { siteOrigin } from "./site"

/** The host supplies title and version. Never interpret files or disclose a frame URL. */
export const htmlView: SurfaceAlternative = {
  renderer: "html",
  visit(source, visitor, frame) {
    if (frame) {
      const origin = siteOrigin(frame)
      if (!origin) return visitor.unavailable("site")
      return visitor.leaf("site", { type: "text", text: `External page · ${origin}` })
    }
    if (validateHtml(source).length) return visitor.unavailable("html")
    visitor.leaf("html", { type: "text", text: "Published HTML page · browser required" })
  },
}

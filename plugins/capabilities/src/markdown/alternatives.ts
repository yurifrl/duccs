import type { SurfaceAlternative } from "@duck/contracts"

/** A Markdown tab is text. Its links and embedded markup are inert. */
export const markdownView: SurfaceAlternative = {
  renderer: "markdown",
  visit(source, visitor) {
    if (typeof source !== "string") return visitor.unavailable("markdown")
    visitor.leaf("markdown", { type: "text", text: source })
  },
}

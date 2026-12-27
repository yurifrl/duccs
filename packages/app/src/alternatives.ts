import type { SurfaceAlternative } from "@duck/contracts"
import { blockAlternative, diffLine, markdownView } from "@duck/plugin-capabilities/alternatives"
import { htmlView } from "@duck/plugin-render-html/alternatives"
import { jsonRenderView } from "@duck/plugin-render-json-render/alternatives"
import { openuiView } from "@duck/plugin-render-openui/alternatives"

/** Client-safe exports only. Installed server plugins never run in the reader. */
export const alternatives = {
  alternative: blockAlternative,
  diffLine,
  surfaces: [markdownView, htmlView, jsonRenderView, openuiView] satisfies SurfaceAlternative[],
}
